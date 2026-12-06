import type { ApprovalRouteDefinition } from "../../shared/approvalRoute";
import type { RepeatRows, Values } from "../../shared/requestFormValues";
import { ApprovalRoute, ApprovalRouteError } from "../domain/ApprovalRoute";
import {
  ApprovalDirectory,
  ApprovalFormValues,
  ApprovalRouteEvaluation,
  ApprovalRouteForm,
} from "../domain/ApprovalRouteRules";
import type { EmployeeRepository } from "./employees";
import type { OfficeRepository } from "./offices";
import type { OrganizationRepository } from "./organizations";
import type { PositionRepository } from "./positions";
import type {
  PreviewRequestForm,
  PublicationMaster,
  RequestForms,
} from "./requestForms";

export interface ApprovalRouteRepository {
  find(criteria: { formId?: string }): ApprovalRoute[];
  save(route: ApprovalRoute): void;
  delete(route: ApprovalRoute): void;
}

export type RouteRevision = { formId: string; revision: string };
export type RouteSelection = RouteRevision & { version: "draft" | "published" };
export type Simulation = RouteSelection & {
  applicantId?: string;
  formRevision?: string;
  inputs?: { values: Values; rows: Record<string, RepeatRows> };
};

const routeTable = ["approvalRoutes"] as const;
const routeAndForm = ["approvalRoutes", "requestForms"] as const;
const allMasters = ["organization", "office", "position"] as const;

export class ApprovalRoutes {
  constructor(
    readonly repository: ApprovalRouteRepository,
    readonly forms: RequestForms,
    readonly employees: EmployeeRepository,
    private readonly organizations: OrganizationRepository,
    private readonly offices: OfficeRepository,
    private readonly positions: PositionRepository,
  ) {}

  get(formId: string, revision?: string) {
    const [route] = this.repository.find({ formId });
    if (!route)
      throw new ApprovalRouteError(
        "APPROVAL_ROUTE_NOT_FOUND",
        "承認経路が見つかりませんでした。",
      );
    if (revision !== undefined) route.checkRevision(revision);
    return route;
  }

  select(input: RouteSelection) {
    const route = this.get(input.formId, input.revision);
    const form = this.forms.get(input.formId);
    const definition =
      input.version === "published" ? route.published : route.draft;
    if (!definition)
      throw new ApprovalRouteError(
        "APPROVAL_ROUTE_NOT_PUBLISHED",
        "公開定義がありません。",
      );
    return {
      definition,
      form:
        input.version === "published"
          ? (form.published ?? form.draft)
          : form.draft,
      formRevision: form.revision,
    };
  }

  checkAvailable(formId: string) {
    this.forms.get(formId);
    if (this.repository.find({ formId }).length)
      throw new ApprovalRouteError(
        "APPROVAL_ROUTE_EXISTS",
        "このフォームにはすでに承認経路があります。",
      );
  }

  directory(masters: readonly PublicationMaster[] = allMasters) {
    return new ApprovalDirectory(
      this.employees.find({}),
      masters.includes("organization") ? this.organizations.find({}) : [],
      masters.includes("office") ? this.offices.find({}) : [],
      masters.includes("position") ? this.positions.find({}) : [],
    );
  }
}

export class RouteDirectoryOptions {
  constructor(private readonly directory: ApprovalDirectory) {}

  read() {
    return {
      employee: [...this.directory.activeEmployees].map(([id, { name }]) => ({
        id,
        name,
      })),
      organization: [...this.directory.activeOrganizations].map(
        ([id, { name }]) => ({ id, name }),
      ),
      office: [...this.directory.activeOffices].map(([id, { name }]) => ({
        id,
        name,
      })),
      position: [...this.directory.activePositions].map(([id, { name }]) => ({
        id,
        name,
      })),
    };
  }
}

export class ListRequestFormAudienceOptions {
  constructor(private readonly routes: ApprovalRoutes) {}

  execute() {
    return new RouteDirectoryOptions(this.routes.directory()).read();
  }
}

export class ListApprovalRoutes {
  constructor(private readonly routes: ApprovalRoutes) {}

  execute() {
    const routes = new Map(
      this.routes.repository.find({}).map((route) => [route.formId, route]),
    );
    return this.routes.forms.repository.find({}).map((form) => {
      const route = routes.get(form.id);
      return {
        formId: form.id,
        name: form.publishedName ?? form.draftName,
        formStatus: form.status,
        route: route
          ? { revision: route.revision, status: route.status }
          : null,
      };
    });
  }
}

export class GetApprovalRoute {
  constructor(private readonly routes: ApprovalRoutes) {}

  execute(formId: string) {
    const { revision, status, draft, published } = this.routes.get(formId);
    const form = this.routes.forms.get(formId);
    const directory = this.routes.directory();
    return {
      formId,
      revision,
      status,
      draft,
      published,
      form: form.draft,
      publishedForm: form.published ?? form.draft,
      options: new RouteDirectoryOptions(directory).read(),
      draftWarnings: [
        ...new ApprovalRouteForm(form.draft).errors(draft),
        ...directory.warnings(draft),
      ],
      publishedWarnings: published
        ? [
            ...new ApprovalRouteForm(form.published ?? form.draft).errors(
              published,
            ),
            ...directory.warnings(published),
          ]
        : [],
    };
  }
}

export class CreateApprovalRoute {
  constructor(private readonly routes: ApprovalRoutes) {}

  execute(formId: string, actorId: string) {
    return this.routes.forms.writes.execute(
      actorId,
      () => {
        this.routes.checkAvailable(formId);
        const route = new ApprovalRoute(formId, this.routes.forms.newId());
        this.routes.repository.save(route);
        return { formId, revision: route.revision };
      },
      [],
      routeAndForm,
    );
  }
}

export class EditApprovalRoute {
  constructor(private readonly routes: ApprovalRoutes) {}

  execute(
    input: RouteRevision & { definition: ApprovalRouteDefinition },
    actorId: string,
  ) {
    return this.routes.forms.writes.execute(
      actorId,
      () => {
        const route = this.routes.get(input.formId, input.revision);
        route.edit(input.definition, this.routes.forms.newId());
        this.routes.repository.save(route);
        return { formId: route.formId, revision: route.revision };
      },
      [],
      routeTable,
    );
  }
}

export class DuplicateApprovalRoute {
  constructor(private readonly routes: ApprovalRoutes) {}

  execute(input: RouteRevision & { targetFormId: string }, actorId: string) {
    return this.routes.forms.writes.execute(
      actorId,
      () => {
        const source = this.routes.get(input.formId, input.revision);
        this.routes.checkAvailable(input.targetFormId);
        const origin = this.routes.forms.get(source.formId);
        const target = this.routes.forms.get(input.targetFormId);
        const definition = new ApprovalRouteForm(origin.draft).duplicate(
          source.draft,
          target.draft,
        );
        const route = new ApprovalRoute(
          target.id,
          this.routes.forms.newId(),
          definition,
        );
        this.routes.repository.save(route);
        return { formId: route.formId, revision: route.revision };
      },
      [],
      routeAndForm,
    );
  }
}

export class ApprovalRoutePublication {
  constructor(private readonly routes: ApprovalRoutes) {}

  publish(input: RouteRevision, actorId: string, republish: boolean) {
    // Read before acquiring locks only to select the required master tables.
    const planned = this.routes.get(input.formId, input.revision);
    const steps = planned.draft.steps;
    const masters = allMasters.filter((type) =>
      steps.some(
        (step) =>
          step.approvers.some(
            ({ kind }) =>
              kind === type ||
              (kind === "organizationPosition" && type !== "office"),
          ) || step.conditions.some(({ source }) => source.type === type),
      ),
    );
    return this.routes.forms.writes.execute(
      actorId,
      () => {
        const route = this.routes.get(input.formId, input.revision);
        const form = this.routes.forms.get(input.formId);
        const compatibility = new ApprovalRouteForm(
          form.published ?? form.draft,
        );
        const directory = this.routes.directory(masters);
        route.publish(this.routes.forms.newId(), republish, (draft) => [
          ...compatibility.errors(draft),
          ...directory.warnings(draft),
        ]);
        this.routes.repository.save(route);
        return { formId: route.formId, revision: route.revision };
      },
      masters,
      routeAndForm,
    );
  }
}

export class PublishApprovalRoute {
  constructor(private readonly publication: ApprovalRoutePublication) {}
  execute(input: RouteRevision, actorId: string) {
    return this.publication.publish(input, actorId, false);
  }
}

export class RepublishApprovalRoute {
  constructor(private readonly publication: ApprovalRoutePublication) {}
  execute(input: RouteRevision, actorId: string) {
    return this.publication.publish(input, actorId, true);
  }
}

export class RetireApprovalRoute {
  constructor(private readonly routes: ApprovalRoutes) {}

  execute(input: RouteRevision, actorId: string) {
    return this.routes.forms.writes.execute(
      actorId,
      () => {
        const route = this.routes.get(input.formId, input.revision);
        route.retire(this.routes.forms.newId());
        this.routes.repository.save(route);
        return { formId: route.formId, revision: route.revision };
      },
      [],
      routeTable,
    );
  }
}

export class DeleteApprovalRoute {
  constructor(private readonly routes: ApprovalRoutes) {}

  execute(input: RouteRevision, actorId: string) {
    return this.routes.forms.writes.execute(
      actorId,
      () => {
        const route = this.routes.get(input.formId, input.revision);
        route.checkDeletable();
        this.routes.repository.delete(route);
        return null;
      },
      [],
      routeTable,
    );
  }
}

export class PreviewApprovalRoute {
  constructor(private readonly routes: ApprovalRoutes) {}

  execute(input: RouteSelection) {
    const { form, definition } = this.routes.select(input);
    const directory = this.routes.directory();
    const warnings = [
      ...new ApprovalRouteForm(form).errors(definition),
      ...directory.warnings(definition),
    ];
    const options = new RouteDirectoryOptions(directory).read();
    return { form, definition, options, warnings };
  }
}

export class SimulateApprovalRoute {
  constructor(
    private readonly routes: ApprovalRoutes,
    private readonly previewForm: PreviewRequestForm,
  ) {}

  execute(input: Simulation) {
    const { definition, form, formRevision } = this.routes.select(input);
    const directory = this.routes.directory();
    const applicants = new RouteDirectoryOptions(directory).read().employee;
    const warnings = directory.warnings(definition);
    if (!input.applicantId)
      return {
        form,
        formRevision,
        applicants,
        context: null,
        warnings,
        evaluation: null,
      };
    const applicant = directory.activeEmployees.get(input.applicantId);
    if (!applicant)
      throw new ApprovalRouteError(
        "INVALID_APPLICANT",
        "有効な社員を申請者に指定してください。",
      );
    const errors = new ApprovalRouteForm(form).errors(definition);
    if (errors.length)
      throw new ApprovalRouteError("INVALID_APPROVAL_ROUTE", errors.join("\n"));
    if (input.inputs && input.formRevision !== formRevision)
      throw new ApprovalRouteError(
        "STALE_REQUEST_FORM",
        "申請フォームが更新されました。シミュレーションを開き直してください。",
      );
    const context = this.previewForm.execute(form, applicant.userId);
    if (!input.inputs)
      return {
        form,
        formRevision,
        applicants,
        context,
        warnings,
        evaluation: null,
      };
    const { comparable, calculations } = new ApprovalFormValues(
      form.fields,
      context.options,
    ).resolve(input.inputs.values, input.inputs.rows);
    const result = new ApprovalRouteEvaluation(directory).evaluate(
      definition,
      applicant,
      comparable,
    );
    return {
      form,
      formRevision,
      applicants,
      context,
      warnings,
      evaluation: { ...result, calculations },
    };
  }
}
