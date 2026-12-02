import type { RequestFormDefinition } from "../../shared/requestForm";
import { definitionErrors } from "../../shared/requestFormRules";
import { RequestForm, RequestFormError } from "../domain/RequestForm";
import type { EmployeeRepository } from "./employees";
import type { OfficeRepository } from "./offices";
import type { OrganizationRepository } from "./organizations";
import type { PositionRepository } from "./positions";
import type { Transaction } from "./Staffing";

export interface RequestFormRepository {
  find(criteria: { id?: string }): RequestForm[];
  save(form: RequestForm): void;
  delete(form: RequestForm): void;
}

export type FormRevision = { id: string; revision: string };

export class RequestForms {
  constructor(
    readonly repository: RequestFormRepository,
    readonly newId: () => string,
    readonly transaction: Transaction,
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
        .map(({ id, draft, published, revision, status }) => ({
          id,
          name: draft.name,
          publishedName: published?.name ?? null,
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
    return this.forms.transaction(actorId, () => {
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
    return this.forms.transaction(actorId, () => {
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
    return this.forms.transaction(actorId, () => {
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
    private readonly positions: PositionRepository,
  ) {}

  save(form: RequestForm) {
    this.forms.checkName(form.draft.name, form.id);
    const fields = form.draft.fields.flatMap((field) =>
      field.type === "repeat" ? field.children : [field],
    );
    const selectedPositions = fields.flatMap(({ reference }) =>
      reference?.scope === "position" ? [reference.positionId] : [],
    );
    if (selectedPositions.length) {
      const active = new Set(
        this.positions
          .find({})
          .filter(({ status }) => status === "active")
          .map(({ id }) => id),
      );
      if (selectedPositions.some((positionId) => !active.has(positionId))) {
        throw new RequestFormError(
          "INVALID_REQUEST_FORM_DEFINITION",
          "社員参照の対象には有効な役職を指定してください。",
        );
      }
    }
    form.publish(this.forms.newId());
    this.forms.repository.save(form);
    return { id: form.id, revision: form.revision };
  }
}

export class PublishRequestForm {
  constructor(private readonly publication: RequestFormPublication) {}

  execute({ id, revision }: FormRevision, actorId: string) {
    const { forms } = this.publication;
    return forms.transaction(actorId, () => {
      const form = forms.get(id, revision);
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

  execute({ id, revision }: FormRevision, actorId: string) {
    const { forms } = this.publication;
    return forms.transaction(actorId, () => {
      const form = forms.get(id, revision);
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
    return this.forms.transaction(actorId, () => {
      const form = this.forms.get(id, revision);
      form.retire(this.forms.newId());
      this.forms.repository.save(form);
      return { id, revision: form.revision };
    });
  }
}

export class DeleteRequestForm {
  constructor(private readonly forms: RequestForms) {}

  execute({ id, revision }: FormRevision, actorId: string) {
    return this.forms.transaction(actorId, () => {
      const form = this.forms.get(id, revision);
      form.checkDeletable();
      // Unpublished forms are physically removed, so save cannot represent this operation.
      this.forms.repository.delete(form);
      return null;
    });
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
    return { options, today: this.today() };
  }
}
