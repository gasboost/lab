import {
  type RequestFormDefinition,
  referenceTypes,
} from "../../shared/requestForm";
import { definitionErrors } from "../../shared/requestFormRules";
import { ApprovalRouteForm } from "../domain/ApprovalRouteRules";
import { RequestForm, RequestFormError } from "../domain/RequestForm";
import type { ApprovalRouteRepository } from "./approvalRoutes";
import type { EmployeeRepository } from "./employees";
import type { OfficeRepository } from "./offices";
import type { OrganizationRepository } from "./organizations";
import type { PositionRepository } from "./positions";

export interface RequestFormRepository {
  find(criteria: { id?: string }): RequestForm[];
  save(form: RequestForm): void;
  delete(form: RequestForm): void;
}

export type FormRevision = { id: string; revision: string };

export type PublicationMaster = Exclude<
  (typeof referenceTypes)[number],
  "employee"
>;

export interface RequestFormWrites {
  execute<T>(
    actorId: string,
    work: () => T,
    masters?: readonly PublicationMaster[],
    definitions?: readonly ("requestForms" | "approvalRoutes")[],
  ): T;
}

export class RequestForms {
  constructor(
    readonly repository: RequestFormRepository,
    readonly newId: () => string,
    readonly writes: RequestFormWrites,
  ) {}

  get(id: string, revision?: string) {
    const [form] = this.repository.find({ id });
    if (!form) {
      throw new RequestFormError(
        "REQUEST_FORM_NOT_FOUND",
        "申請フォームが見つかりませんでした。",
      );
    }
    if (revision !== undefined) form.checkRevision(revision);
    return form;
  }

  checkName(name: string, id?: string) {
    if (
      this.repository
        .find({})
        .some((form) => form.id !== id && form.occupiesName(name))
    ) {
      throw new RequestFormError(
        "REQUEST_FORM_NAME_EXISTS",
        "同名のフォームが登録されています。フォーム名を変更してください。",
      );
    }
  }
}

export class ListRequestForms {
  constructor(
    private readonly forms: RequestForms,
    private readonly positions: PositionRepository,
  ) {}

  execute() {
    return {
      forms: this.forms.repository
        .find({})
        .map(({ id, draftName, publishedName, revision, status }) => ({
          id,
          name: draftName,
          publishedName,
          revision,
          status,
        })),
      positions: this.positions
        .find({})
        .filter(({ status }) => status === "active")
        .map(({ id, name }) => ({ id, name })),
    };
  }
}

export class GetRequestForm {
  constructor(private readonly forms: RequestForms) {}

  execute(id: string) {
    const { draft, published, revision, status } = this.forms.get(id);
    return { id, draft, published, revision, status };
  }
}

export class CreateRequestForm {
  constructor(private readonly forms: RequestForms) {}

  execute(definition: RequestFormDefinition, actorId: string) {
    return this.forms.writes.execute(actorId, () => {
      this.forms.checkName(definition.name);
      const form = new RequestForm(
        this.forms.newId(),
        definition,
        this.forms.newId(),
      );
      this.forms.repository.save(form);
      return { id: form.id, revision: form.revision };
    });
  }
}

export class EditRequestForm {
  constructor(private readonly forms: RequestForms) {}

  execute(
    {
      id,
      revision,
      definition,
    }: FormRevision & { definition: RequestFormDefinition },
    actorId: string,
  ) {
    return this.forms.writes.execute(actorId, () => {
      const form = this.forms.get(id, revision);
      if (form.status !== "retired") this.forms.checkName(definition.name, id);
      form.edit(definition, this.forms.newId());
      this.forms.repository.save(form);
      return { id, revision: form.revision };
    });
  }
}

export class DuplicateRequestForm {
  constructor(private readonly forms: RequestForms) {}

  execute(
    { id, revision, name }: FormRevision & { name: string },
    actorId: string,
  ) {
    return this.forms.writes.execute(actorId, () => {
      const source = this.forms.get(id, revision);
      this.forms.checkName(name);
      const form = source.duplicate(
        name,
        this.forms.newId(),
        this.forms.newId(),
      );
      this.forms.repository.save(form);
      return { id: form.id, revision: form.revision };
    });
  }
}

export class RequestFormPublication {
  constructor(
    readonly forms: RequestForms,
    private readonly employees: EmployeeRepository,
    private readonly organizations: OrganizationRepository,
    private readonly offices: OfficeRepository,
    private readonly positions: PositionRepository,
    private readonly routes: ApprovalRouteRepository,
  ) {}

  withForm(
    { id, revision }: FormRevision,
    actorId: string,
    publish: (form: RequestForm) => { id: string; revision: string },
  ) {
    // This snapshot only selects the locks. Verify the revision against fresh data once locked.
    const [planned] = this.forms.repository.find({ id });
    const fields = (planned?.draft.fields ?? []).flatMap((field) =>
      field.type === "repeat" ? field.children : [field],
    );
    const masters = referenceTypes.filter(
      (type): type is PublicationMaster =>
        type !== "employee" &&
        fields.some(
          (field) =>
            (field.type === type && typeof field.initial === "string") ||
            (type === "position" && field.reference?.scope === "position"),
        ),
    );
    return this.forms.writes.execute(
      actorId,
      () => {
        const form = this.forms.get(id, revision);
        form.checkRevision(planned?.revision ?? "");
        return publish(form);
      },
      masters,
      ["requestForms", "approvalRoutes"],
    );
  }

  save(form: RequestForm) {
    this.forms.checkName(form.draftName, form.id);
    const fields = form.draft.fields.flatMap((field) =>
      field.type === "repeat" ? field.children : [field],
    );
    const selectedPositions = fields.flatMap(({ reference }) =>
      reference?.scope === "position" ? [reference.positionId] : [],
    );
    const activeEntries = {
      employee: () =>
        this.employees
          .find({})
          .flatMap(({ userId, status }) =>
            status === "active" ? [userId] : [],
          ),
      organization: () =>
        this.organizations
          .find({})
          .flatMap(({ id, status }) => (status === "active" ? [id] : [])),
      office: () =>
        this.offices
          .find({})
          .flatMap(({ id, status }) => (status === "active" ? [id] : [])),
      position: () =>
        this.positions
          .find({})
          .flatMap(({ id, status }) => (status === "active" ? [id] : [])),
    };
    for (const type of referenceTypes) {
      const defaults = fields.filter(
        (field) => field.type === type && typeof field.initial === "string",
      );
      const scopes = type === "position" ? selectedPositions : [];
      if (!defaults.length && !scopes.length) continue;

      const active = new Set(activeEntries[type]());
      if (scopes.some((positionId) => !active.has(positionId))) {
        throw new RequestFormError(
          "INVALID_REQUEST_FORM_DEFINITION",
          "社員参照の対象には有効な役職を指定してください。",
        );
      }
      const invalidDefault = defaults.find(
        ({ initial }) => typeof initial === "string" && !active.has(initial),
      );
      if (invalidDefault) {
        throw new RequestFormError(
          "INVALID_REQUEST_FORM_DEFINITION",
          `${invalidDefault.label}：初期値には有効なマスタを指定してください。`,
        );
      }
    }
    const [route] = this.routes.find({ formId: form.id });
    const published = route?.status === "published" ? route.published : null;
    if (published) {
      const errors = new ApprovalRouteForm(form.draft).errors(published);
      if (errors.length)
        throw new RequestFormError(
          "INCOMPATIBLE_APPROVAL_ROUTE",
          errors.join("\n"),
        );
    }
    form.publish(this.forms.newId());
    this.forms.repository.save(form);
    return { id: form.id, revision: form.revision };
  }
}

export class PublishRequestForm {
  constructor(private readonly publication: RequestFormPublication) {}

  execute(input: FormRevision, actorId: string) {
    return this.publication.withForm(input, actorId, (form) => {
      if (form.status === "retired") {
        throw new RequestFormError(
          "REQUEST_FORM_IS_RETIRED",
          "廃止済みフォームには再公開を使用してください。",
        );
      }
      return this.publication.save(form);
    });
  }
}

export class RepublishRequestForm {
  constructor(private readonly publication: RequestFormPublication) {}

  execute(input: FormRevision, actorId: string) {
    return this.publication.withForm(input, actorId, (form) => {
      if (form.status !== "retired") {
        throw new RequestFormError(
          "REQUEST_FORM_NOT_RETIRED",
          "廃止済みフォームのみ再公開できます。",
        );
      }
      return this.publication.save(form);
    });
  }
}

export class RetireRequestForm {
  constructor(private readonly forms: RequestForms) {}

  execute({ id, revision }: FormRevision, actorId: string) {
    return this.forms.writes.execute(actorId, () => {
      const form = this.forms.get(id, revision);
      form.retire(this.forms.newId());
      this.forms.repository.save(form);
      return { id, revision: form.revision };
    });
  }
}

export class DeleteRequestForm {
  constructor(
    private readonly forms: RequestForms,
    private readonly routes: ApprovalRouteRepository,
  ) {}

  execute({ id, revision }: FormRevision, actorId: string) {
    return this.forms.writes.execute(
      actorId,
      () => {
        const form = this.forms.get(id, revision);
        form.checkDeletable();
        if (this.routes.find({ formId: id }).length)
          throw new RequestFormError(
            "FORM_HAS_APPROVAL_ROUTE",
            "関連する承認経路を先に削除してください。",
          );
        // Unpublished forms are physically removed, so save cannot represent this operation.
        this.forms.repository.delete(form);
        return null;
      },
      [],
      ["requestForms", "approvalRoutes"],
    );
  }
}

export class PreviewRequestForm {
  constructor(
    private readonly employees: EmployeeRepository,
    private readonly organizations: OrganizationRepository,
    private readonly offices: OfficeRepository,
    private readonly positions: PositionRepository,
    private readonly today: () => string,
  ) {}

  execute(definition: RequestFormDefinition, actorId: string) {
    const errors = definitionErrors(definition);
    if (errors.length) {
      throw new RequestFormError(
        "INVALID_REQUEST_FORM_DEFINITION",
        errors.join("\n"),
      );
    }

    const fields = definition.fields.flatMap((field) =>
      field.type === "repeat" ? field.children : [field],
    );
    const types = new Set(fields.map(({ type }) => type));
    const employees = types.has("employee") ? this.employees.find({}) : [];
    const own = types.has("employee")
      ? employees.find(({ userId }) => userId === actorId)
      : types.has("organization") ||
          types.has("office") ||
          types.has("position")
        ? this.employees.find({ userId: actorId })[0]
        : undefined;
    const organizations = types.has("organization")
      ? this.organizations.find({})
      : [];
    const offices = types.has("office") ? this.offices.find({}) : [];
    const positions = types.has("position") ? this.positions.find({}) : [];
    const options: Record<string, { id: string; name: string }[]> = {};

    for (const field of fields) {
      const scope = field.reference?.scope ?? "all";
      switch (field.type) {
        case "employee":
          options[field.id] = employees
            .filter((employee) => {
              if (employee.status !== "active") return false;
              switch (field.reference?.scope) {
                case "sameOffice":
                  return employee.officeId === own?.officeId;
                case "sameOrganization":
                  return employee.organizationId === own?.organizationId;
                case "position":
                  return employee.positionId === field.reference.positionId;
                default:
                  return true;
              }
            })
            .map(({ userId, name }) => ({ id: userId, name }));
          break;
        case "organization":
          options[field.id] = organizations
            .filter(
              ({ id, status }) =>
                status === "active" &&
                (scope === "all" || own?.organizationId === id),
            )
            .map(({ id, name }) => ({ id, name }));
          break;
        case "office":
          options[field.id] = offices
            .filter(
              ({ id, status }) =>
                status === "active" &&
                (scope === "all" || own?.officeId === id),
            )
            .map(({ id, name }) => ({ id, name }));
          break;
        case "position":
          options[field.id] = positions
            .filter(
              ({ id, status }) =>
                status === "active" &&
                (scope === "all" || own?.positionId === id),
            )
            .map(({ id, name }) => ({ id, name }));
          break;
      }
    }
    const isActive = {
      employee: (id: string) =>
        employees.some(
          ({ userId, status }) => userId === id && status === "active",
        ),
      organization: (value: string) =>
        organizations.some(
          ({ id, status }) => id === value && status === "active",
        ),
      office: (value: string) =>
        offices.some(({ id, status }) => id === value && status === "active"),
      position: (value: string) =>
        positions.some(({ id, status }) => id === value && status === "active"),
    };
    const unavailableInitials: Record<string, "inactive" | "outOfScope"> = {};
    for (const field of fields) {
      const type = referenceTypes.find((type) => type === field.type);
      const initial = field.initial;
      if (
        type &&
        typeof initial === "string" &&
        !options[field.id]?.some(({ id }) => id === initial)
      ) {
        unavailableInitials[field.id] = isActive[type](initial)
          ? "outOfScope"
          : "inactive";
      }
    }
    return { options, unavailableInitials, today: this.today() };
  }
}
