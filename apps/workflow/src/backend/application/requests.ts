import { type RequestOperation, requestPermissions } from "../../shared/policy";
import type { RequestFormDefinition } from "../../shared/requestForm";
import {
  type Attachment,
  attachmentIds,
  prepareInputs,
  type RequestInputs,
} from "../../shared/requestInputs";
import { initialRequestRowsFit } from "../../shared/requestStorage";
import {
  ApprovalFormValues,
  ApprovalRouteEvaluation,
  ApprovalRouteForm,
} from "../domain/ApprovalRouteRules";
import type { Employee } from "../domain/Employee";
import {
  type ApprovalDecision,
  type ApprovalTarget,
  Request,
  RequestAudience,
  RequestError,
} from "../domain/Request";
import type { ApprovalRoutes } from "./approvalRoutes";
import type { OrganizationRepository } from "./organizations";
import type { PreviewRequestForm } from "./requestForms";

export type RequestGrant = { actor: string; kind: string; value?: string };
export interface RequestRepository {
  find(criteria: { id?: string; grants: readonly RequestGrant[] }): Request[];
  save(request: Request, grant: RequestGrant, insert?: boolean): void;
  delete(request: Request, grant: RequestGrant): void;
}
export interface RequestWrites {
  execute<T>(definitions: boolean, work: () => Promise<T>): Promise<T>;
}
export interface RequestFiles {
  upload(
    id: string,
    actor: string,
    formId: string,
    applicantId: string,
    input: Upload,
  ): Attachment;
  inspect(
    id: string,
    fileId: string,
    formId: string,
    applicantId: string,
    actor: string,
  ): Attachment | null;
  download(id: string, fileId: string): string;
  remove(id: string, fileId: string): void;
}
export interface RequestReservation {
  allocate(formId: string, applicantId: string, actor: string): string;
  matches(
    id: string,
    formId: string,
    applicantId: string,
    actor: string,
  ): boolean;
  consume(id: string): void;
}
export interface RequestAccessConfig {
  grants(roles: readonly string[], operation: RequestOperation): RequestGrant[];
}
type Requirement = (typeof requestPermissions)[RequestOperation];
type Authorization = {
  resolveRoles(actor: string): Promise<readonly string[]>;
  requestAuthorization: {
    can(actor: string, requirement: Requirement): Promise<boolean>;
  };
};

type Target = { id: string; revision: string };
type NewTarget = { id: string; formId: string; applicantId: string };
type DraftTarget = Target | NewTarget;
type Upload = { name: string; type: string; content: string };

export class RequestAccess {
  constructor(
    private readonly services: Authorization,
    private readonly config: RequestAccessConfig,
    private readonly organizations: OrganizationRepository,
  ) {}

  async grants(actor: string, operation: RequestOperation) {
    if (
      !(await this.services.requestAuthorization.can(
        actor,
        requestPermissions[operation],
      ))
    )
      return [];
    if (
      operation === "approvalList" ||
      operation === "approvalRead" ||
      operation === "approve" ||
      operation === "reject" ||
      operation === "return"
    )
      return [{ actor, kind: "approvalCandidate" }];
    const roles = await this.services.resolveRoles(actor);
    const grants = this.config.grants(roles, operation);
    const organizations = grants.some(({ kind }) => kind === "organizationTree")
      ? this.organizations.find({})
      : [];
    const result = grants.flatMap((grant) => {
      if (grant.kind !== "organizationTree") return [{ ...grant, actor }];
      const ids = new Set([grant.value]);
      let size = 0;
      while (ids.size !== size) {
        size = ids.size;
        for (const { id, parentId } of organizations) {
          if (parentId && ids.has(parentId)) ids.add(id);
        }
      }
      return [...ids]
        .filter(
          (value): value is string =>
            value !== undefined && value !== grant.value,
        )
        .map((value) => ({ actor, kind: "organization", value }));
    });
    const unique = new Map(
      result.map((grant) => [`${grant.kind}:${grant.value ?? ""}`, grant]),
    );
    return unique.has("all:")
      ? [unique.get("all:") as RequestGrant]
      : [...unique.values()];
  }

  match(
    grants: readonly RequestGrant[],
    applicantId: string,
    createdBy: string,
    applicant?: Employee,
  ) {
    return grants.find(({ actor, kind, value }) => {
      switch (kind) {
        case "all":
          return true;
        case "own":
          return actor === applicantId;
        case "creator":
          return actor === createdBy && actor !== applicantId;
        case "employee":
          return value === applicantId;
        case "organization":
          return applicant !== undefined && value === applicant.organizationId;
        case "office":
          return applicant !== undefined && value === applicant.officeId;
        case "position":
          return applicant !== undefined && value === applicant.positionId;
        default:
          return false;
      }
    });
  }
}

export class Requests {
  constructor(
    readonly repository: RequestRepository,
    readonly routes: ApprovalRoutes,
    readonly preview: PreviewRequestForm,
    readonly access: RequestAccess,
    readonly writes: RequestWrites,
    readonly files: RequestFiles,
    readonly reservations: RequestReservation,
    readonly newId: () => string,
    readonly now: () => string,
  ) {}

  requireActor(actor: string) {
    if (
      !this.routes.employees
        .find({ userId: actor })
        .some(({ status }) => status === "active")
    )
      throw new RequestError("FORBIDDEN", "有効な社員のみ申請を操作できます。");
  }

  async find(actor: string, operation: RequestOperation, id: string) {
    this.requireActor(actor);
    const grants = await this.access.grants(actor, operation);
    const [request] = this.repository.find({ id, grants });
    if (!request)
      throw new RequestError(
        "REQUEST_NOT_FOUND",
        "申請が見つかりませんでした。",
      );
    const applicant = this.routes.employees.find({
      userId: request.applicantId,
    })[0];
    const grant = this.access.match(
      grants,
      request.applicantId,
      request.createdBy,
      applicant,
    );
    if (!grant)
      throw new RequestError(
        "REQUEST_NOT_FOUND",
        "申請が見つかりませんでした。",
      );
    return { request, grant };
  }

  async readable(actor: string, id: string) {
    this.requireActor(actor);
    const [read, approvalRead] = await Promise.all([
      this.access.grants(actor, "read"),
      this.access.grants(actor, "approvalRead"),
    ]);
    const [request] = this.repository.find({
      id,
      grants: [...read, ...approvalRead],
    });
    if (!request)
      throw new RequestError(
        "REQUEST_NOT_FOUND",
        "申請が見つかりませんでした。",
      );
    return request;
  }

  decide(
    action: ApprovalDecision,
    target: ApprovalTarget & { comment?: string },
    actor: string,
  ) {
    return this.writes.execute(false, async () => {
      this.requireActor(actor);
      const grants = await this.access.grants(actor, action);
      const [request] = this.repository.find({ id: target.id, grants });
      if (!request)
        throw new RequestError(
          "REQUEST_NOT_PENDING",
          "承認対象を確認できません。最新の状態を確認してください。",
        );
      const revision = this.newId();
      request.decide(
        action,
        actor,
        target,
        revision,
        this.now(),
        target.comment,
      );
      this.repository.save(request, {
        actor,
        kind: "approvalWrite",
        value: request.id,
      });
      return { id: request.id, revision };
    });
  }

  published(formId: string) {
    const [form] = this.routes.forms.repository.find({ id: formId });
    const [route] = this.routes.repository.find({ formId });
    if (form?.status !== "published" || route?.status !== "published")
      return null;
    const definition = form.published;
    const approval = route.published;
    return definition && approval ? { definition, approval } : null;
  }

  accepts(form: RequestFormDefinition, applicant: Employee, proxy: boolean) {
    const audience = new RequestAudience(applicant);
    return (
      applicant.status === "active" &&
      audience.matches(form.audience) &&
      (!proxy ||
        (form.proxy?.enabled === true && audience.matches(form.proxy.audience)))
    );
  }

  definition(formId: string, applicantId: string) {
    const published = this.published(formId);
    const applicant = this.routes.employees.find({ userId: applicantId })[0];
    if (
      !published ||
      !applicant ||
      !this.accepts(published.definition, applicant, false)
    )
      throw new RequestError(
        "REQUEST_FORM_UNAVAILABLE",
        "この申請者に利用可能な公開フォームがありません。",
      );
    return { ...published, applicant };
  }

  async authorizeNew(actor: string, formId: string, applicantId: string) {
    this.requireActor(actor);
    const published = this.definition(formId, applicantId);
    const grants = await this.access.grants(actor, "create");
    const grant = this.access.match(
      grants,
      applicantId,
      actor,
      published.applicant,
    );
    const proxy =
      actor === applicantId ||
      (this.accepts(published.definition, published.applicant, true) &&
        this.access.match(
          await this.access.grants(actor, "proxy"),
          applicantId,
          actor,
          published.applicant,
        ));
    if (!grant || !proxy)
      throw new RequestError(
        "FORBIDDEN",
        "この申請者の下書きを作成する権限がありません。",
      );
    return { ...published, grant };
  }

  async draft(
    actor: string,
    target: DraftTarget,
    operation: "edit" | "submit",
  ) {
    if ("revision" in target) {
      const { request, grant } = await this.find(actor, operation, target.id);
      request.checkDraft(target.revision);
      return {
        request,
        grant,
        insert: false,
        ...this.definition(request.formId, request.applicantId),
      };
    }
    if (
      !this.reservations.matches(
        target.id,
        target.formId,
        target.applicantId,
        actor,
      )
    )
      throw new RequestError(
        "REQUEST_DRAFT_EXPIRED",
        "申請の作成を開き直してください。",
      );
    const existing = this.repository.find({
      id: target.id,
      grants: [{ actor, kind: "reservation" }],
    });
    if (existing.length)
      throw new RequestError(
        "STALE_REQUEST",
        "この申請は既に保存されています。開き直してください。",
      );
    const published = await this.authorizeNew(
      actor,
      target.formId,
      target.applicantId,
    );
    const at = this.now();
    if (
      operation === "submit" &&
      !this.access.match(
        await this.access.grants(actor, "submit"),
        target.applicantId,
        actor,
        published.applicant,
      )
    )
      throw new RequestError(
        "FORBIDDEN",
        "この申請者の申請を提出する権限がありません。",
      );
    return {
      ...published,
      insert: true,
      request: new Request(
        target.id,
        target.formId,
        target.applicantId,
        actor,
        at,
        {
          title: published.definition.name,
          updatedAt: at,
          revision: this.newId(),
          input: { values: {}, rows: {} },
          attachments: [],
          submission: null,
          cancellation: null,
        },
      ),
    };
  }

  prepare(
    request: Request,
    definition: RequestFormDefinition,
    input: RequestInputs,
    actor: string,
    submitting: boolean,
    carry: boolean = false,
  ) {
    const context = this.preview.execute(definition, request.applicantId);
    const state = request.state;
    const files = new Map(state.attachments.map((file) => [file.id, file]));
    const carried = carry
      ? prepareInputs(
          definition.fields,
          input,
          (id) => files.get(id),
          context,
          "carry",
          state.fieldTypes,
        ).input
      : input;
    const prepared = prepareInputs(
      definition.fields,
      carried,
      (id) => {
        const saved = files.get(id);
        if (saved) return saved;
        const file = this.files.inspect(
          request.id,
          id,
          request.formId,
          request.applicantId,
          actor,
        );
        if (file) files.set(id, file);
        return file ?? undefined;
      },
      context,
      submitting ? "submit" : "draft",
    );
    if (prepared.errors.length)
      throw new RequestError(
        "INVALID_REQUEST_VALUES",
        prepared.errors.join("\n"),
      );
    const attachments = attachmentIds(prepared.input).flatMap((id) => {
      const file = files.get(id);
      return file ? [file] : [];
    });
    return { ...prepared, context, attachments };
  }

  cleanup(
    requestId: string,
    previous: readonly Attachment[],
    kept: readonly Attachment[],
  ) {
    const retained = new Set(kept.map(({ id }) => id));
    let failed = false;
    for (const { id } of previous) {
      if (retained.has(id)) continue;
      try {
        this.files.remove(requestId, id);
      } catch (error) {
        console.error("Request attachment cleanup failed", error);
        failed = true;
      }
    }
    return failed;
  }
}

export class RequestSummary {
  constructor(private readonly requests: Requests) {}

  async read(actor: string, operation: "list" | "approvalList") {
    this.requests.requireActor(actor);
    const [list, read, approvalRead] = await Promise.all([
      this.requests.access.grants(actor, operation),
      this.requests.access.grants(actor, "read"),
      this.requests.access.grants(actor, "approvalRead"),
    ]);
    const applicants = new Map(
      this.requests.routes.employees
        .find({})
        .map((person) => [person.userId, person]),
    );
    return this.requests.repository
      .find({ grants: list })
      .map((request) => {
        const state = request.state;
        return {
          id: request.id,
          title: state.title,
          applicantId: request.applicantId,
          applicantName:
            state.submission?.snapshot.applicant.name ??
            applicants.get(request.applicantId)?.name ??
            request.applicantId,
          canRead: Boolean(
            (approvalRead.length && request.approvalTarget(actor)) ||
              this.requests.access.match(
                read,
                request.applicantId,
                request.createdBy,
                applicants.get(request.applicantId),
              ),
          ),
          updatedAt: state.updatedAt,
          status: request.status,
          approval: request.approval,
          cancelled: state.cancellation !== null,
        };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}

export class ListRequests {
  constructor(private readonly requests: Requests) {}

  execute(actor: string) {
    return new RequestSummary(this.requests).read(actor, "list");
  }
}

export class ListPendingApprovals {
  constructor(private readonly requests: Requests) {}

  execute(actor: string) {
    return new RequestSummary(this.requests).read(actor, "approvalList");
  }
}

export class ListAvailableRequestForms {
  constructor(private readonly requests: Requests) {}

  async execute(actor: string) {
    this.requests.requireActor(actor);
    const create = await this.requests.access.grants(actor, "create");
    if (!create.length) return [];
    const proxy = await this.requests.access.grants(actor, "proxy");
    const directory = this.requests.routes.employees.find({});
    const candidates = directory.filter(
      (person) =>
        person.status === "active" &&
        this.requests.access.match(create, person.userId, actor, person) &&
        (person.userId === actor ||
          this.requests.access.match(proxy, person.userId, actor, person)),
    );
    const routes = new Set(
      this.requests.routes.repository
        .find({})
        .filter((route) => route.status === "published" && route.published)
        .map(({ formId }) => formId),
    );
    return this.requests.routes.forms.repository.find({}).flatMap((form) => {
      const definition = form.published;
      if (form.status !== "published" || !definition || !routes.has(form.id))
        return [];
      const applicants = candidates
        .filter((person) =>
          this.requests.accepts(definition, person, person.userId !== actor),
        )
        .map(({ userId, name }) => ({
          id: userId,
          name,
          self: userId === actor,
        }));
      return applicants.length
        ? [
            {
              id: form.id,
              name: definition.name,
              description: definition.description,
              applicants,
            },
          ]
        : [];
    });
  }
}

export class PrepareRequest {
  constructor(private readonly requests: Requests) {}

  async execute(formId: string, applicantId: string, actor: string) {
    const { definition, applicant } = await this.requests.authorizeNew(
      actor,
      formId,
      applicantId,
    );
    if (!initialRequestRowsFit(definition.fields))
      throw new RequestError(
        "REQUEST_INITIAL_ROWS_TOO_LARGE",
        "初期明細数が申請の保存容量を超えています。フォーム管理者に確認してください。",
      );
    const context = this.requests.preview.execute(definition, applicantId);
    const id = this.requests.reservations.allocate(formId, applicantId, actor);
    const canSubmit = Boolean(
      this.requests.access.match(
        await this.requests.access.grants(actor, "submit"),
        applicantId,
        actor,
        applicant,
      ),
    );
    return {
      target: { id, formId, applicantId },
      definition,
      context,
      applicantName: applicant.name,
      canSubmit,
    };
  }
}

export class GetRequest {
  constructor(private readonly requests: Requests) {}

  async execute(id: string, actor: string) {
    const request = await this.requests.readable(actor, id);
    const applicant = this.requests.routes.employees.find({
      userId: request.applicantId,
    })[0];
    const { fieldTypes, history, ...state } = request.state;
    const approvalTarget = request.approvalTarget(actor);
    const decisions = approvalTarget
      ? await Promise.all(
          (["approve", "reject", "return"] as const).map(async (action) =>
            (await this.requests.access.grants(actor, action)).length
              ? action
              : null,
          ),
        )
      : [];
    const canReplace =
      request.isInApproval &&
      this.requests.access.match(
        await this.requests.access.grants(actor, "replaceApprover"),
        request.applicantId,
        request.createdBy,
        applicant,
      );
    const directory =
      canReplace || history?.length
        ? this.requests.routes.employees.find({})
        : [];
    const names = new Map(directory.map(({ userId, name }) => [userId, name]));
    const replacements = canReplace
      ? (state.submission?.steps.flatMap((step) =>
          step.approvers.flatMap(({ id, name }) => {
            const candidates = request.replacementOptions(
              step.id,
              id,
              directory,
            );
            return candidates.length
              ? [
                  {
                    stepId: step.id,
                    from: id,
                    fromName: name ?? names.get(id) ?? id,
                    candidates: candidates.map(({ userId, name }) => ({
                      id: userId,
                      name,
                    })),
                  },
                ]
              : [];
          }),
        ) ?? [])
      : [];
    const published =
      request.status === "draft"
        ? this.requests.published(request.formId)
        : null;
    const definition = published?.definition;
    const available =
      definition &&
      applicant &&
      this.requests.accepts(definition, applicant, false);
    const actions = await Promise.all(
      (["edit", "delete", "submit", "cancel"] as const).map(async (operation) =>
        Boolean(
          this.requests.access.match(
            await this.requests.access.grants(actor, operation),
            request.applicantId,
            request.createdBy,
            applicant,
          ),
        ),
      ),
    );
    const context = available
      ? this.requests.preview.execute(definition, request.applicantId)
      : null;
    const files = new Map(state.attachments.map((file) => [file.id, file]));
    const carried =
      definition && context
        ? prepareInputs(
            definition.fields,
            state.input,
            (id) => files.get(id),
            context,
            "carry",
            fieldTypes,
          ).input
        : state.input;
    return {
      id,
      formId: request.formId,
      applicantId: request.applicantId,
      applicantName:
        state.submission?.snapshot.applicant.name ??
        applicant?.name ??
        request.applicantId,
      createdBy: request.createdBy,
      createdAt: request.createdAt,
      status: request.status,
      approval: request.approval,
      ...state,
      history: (history ?? []).map((entry) => ({
        ...entry,
        actorName: names.get(entry.actor) ?? entry.actor,
        replacement: entry.replacement && {
          ...entry.replacement,
          fromName: names.get(entry.replacement.from) ?? entry.replacement.from,
          toName: names.get(entry.replacement.to) ?? entry.replacement.to,
        },
      })),
      approvalTarget,
      decisions: decisions.filter((action) => action !== null),
      replacements,
      input: carried,
      definition: state.submission?.snapshot.form ?? definition ?? null,
      context,
      canEdit: request.status === "draft" && Boolean(available) && actions[0],
      canDelete: request.status === "draft" && actions[1],
      canSubmit: request.status === "draft" && Boolean(available) && actions[2],
      canCancel:
        request.status === "submitted" &&
        request.approval !== "approved" &&
        request.approval !== "rejected" &&
        !state.cancellation &&
        actions[3],
    };
  }
}

export class SaveRequestDraft {
  constructor(private readonly requests: Requests) {}

  execute(target: DraftTarget, input: RequestInputs, actor: string) {
    return this.requests.writes.execute(true, async () => {
      const { request, grant, definition, insert } = await this.requests.draft(
        actor,
        target,
        "edit",
      );
      const prepared = this.requests.prepare(
        request,
        definition,
        input,
        actor,
        false,
      );
      const previous = request.state.attachments;
      request.edit(
        request.state.revision,
        this.requests.newId(),
        this.requests.now(),
        definition,
        prepared.input,
        prepared.attachments,
      );
      this.requests.repository.save(request, grant, insert);
      if (insert) this.requests.reservations.consume(request.id);
      return {
        id: request.id,
        revision: request.state.revision,
        cleanupFailed: this.requests.cleanup(
          request.id,
          previous,
          prepared.attachments,
        ),
      };
    });
  }
}

export class SubmitRequest {
  constructor(private readonly requests: Requests) {}

  execute(
    target: DraftTarget,
    input: RequestInputs | undefined,
    actor: string,
  ) {
    return this.requests.writes.execute(true, async () => {
      const { request, grant, definition, applicant, approval, insert } =
        await this.requests.draft(actor, target, "submit");
      if (insert && input === undefined)
        throw new RequestError(
          "INVALID_REQUEST_VALUES",
          "提出する入力値を指定してください。",
        );
      if (
        input !== undefined &&
        !insert &&
        !this.requests.access.match(
          await this.requests.access.grants(actor, "edit"),
          request.applicantId,
          request.createdBy,
          applicant,
        )
      ) {
        throw new RequestError(
          "FORBIDDEN",
          "入力を変更する権限がありません。保存済みの値で提出してください。",
        );
      }
      const prepared = this.requests.prepare(
        request,
        definition,
        input ?? request.state.input,
        actor,
        true,
        input === undefined,
      );
      const errors = new ApprovalRouteForm(definition).errors(approval);
      if (errors.length)
        throw new RequestError("INVALID_APPROVAL_ROUTE", errors.join("\n"));
      const directory = this.requests.routes.directory();
      const organization = directory.activeOrganizations.get(
        applicant.organizationId,
      );
      const office = directory.activeOffices.get(applicant.officeId);
      const position = directory.activePositions.get(applicant.positionId);
      if (!organization || !office || !position)
        throw new RequestError(
          "REQUEST_APPLICANT_MASTER_MISSING",
          "申請者の所属組織・拠点・役職を確認してください。",
        );
      const { comparable } = new ApprovalFormValues(
        definition.fields,
        prepared.context.options,
      ).resolve(prepared.values, prepared.details);
      const evaluation = new ApprovalRouteEvaluation(directory).evaluate(
        approval,
        applicant,
        comparable,
      );
      const previous = request.state.attachments;
      request.submit(
        actor,
        this.requests.newId(),
        this.requests.now(),
        prepared.input,
        prepared.attachments,
        {
          form: definition,
          route: approval,
          evaluation,
          applicant: {
            id: applicant.userId,
            name: applicant.name,
            organization: { id: organization.id, name: organization.name },
            office: { id: office.id, name: office.name },
            position: { id: position.id, name: position.name },
          },
          referenceNames: prepared.names,
        },
      );
      this.requests.repository.save(request, grant, insert);
      if (insert) this.requests.reservations.consume(request.id);
      return {
        id: request.id,
        revision: request.state.revision,
        cleanupFailed: this.requests.cleanup(
          request.id,
          previous,
          prepared.attachments,
        ),
      };
    });
  }
}

export class DeleteRequestDraft {
  constructor(private readonly requests: Requests) {}

  execute({ id, revision }: Target, actor: string) {
    return this.requests.writes.execute(false, async () => {
      const { request, grant } = await this.requests.find(actor, "delete", id);
      request.checkDraft(revision);
      this.requests.repository.delete(request, grant);
      return {
        cleanupFailed: this.requests.cleanup(id, request.state.attachments, []),
      };
    });
  }
}

export class CancelRequest {
  constructor(private readonly requests: Requests) {}

  execute(
    { id, revision, reason }: Target & { reason?: string },
    actor: string,
  ) {
    return this.requests.writes.execute(false, async () => {
      const { request, grant } = await this.requests.find(actor, "cancel", id);
      request.cancel(
        actor,
        revision,
        this.requests.newId(),
        this.requests.now(),
        reason,
      );
      // Cancellation participates in optimistic concurrency just like draft edits.
      this.requests.repository.save(request, grant);
      return { id, revision: request.state.revision };
    });
  }
}

export class UploadRequestFile {
  constructor(private readonly requests: Requests) {}

  execute(target: DraftTarget, input: Upload, actor: string) {
    return this.requests.writes.execute(true, async () => {
      const { request } = await this.requests.draft(actor, target, "edit");
      return this.requests.files.upload(
        request.id,
        actor,
        request.formId,
        request.applicantId,
        input,
      );
    });
  }
}

export class DiscardRequestFile {
  constructor(private readonly requests: Requests) {}

  execute(target: DraftTarget, fileId: string, actor: string) {
    return this.requests.writes.execute(true, async () => {
      const { request } = await this.requests.draft(actor, target, "edit");
      if (
        !request.state.attachments.some(({ id }) => id === fileId) &&
        this.requests.files.inspect(
          request.id,
          fileId,
          request.formId,
          request.applicantId,
          actor,
        )
      )
        this.requests.files.remove(request.id, fileId);
      return null;
    });
  }
}

export class DownloadRequestFile {
  constructor(private readonly requests: Requests) {}

  async execute(id: string, fileId: string, actor: string) {
    const request = await this.requests.readable(actor, id);
    const file = request.state.attachments.find(({ id }) => id === fileId);
    if (!file)
      throw new RequestError(
        "REQUEST_FILE_NOT_FOUND",
        "添付ファイルが見つかりません。",
      );
    return {
      name: file.name,
      content: this.requests.files.download(id, fileId),
    };
  }
}

export class ApproveRequest {
  constructor(private readonly requests: Requests) {}

  execute(input: ApprovalTarget & { comment?: string }, actor: string) {
    return this.requests.decide("approve", input, actor);
  }
}

export class RejectRequest {
  constructor(private readonly requests: Requests) {}

  execute(input: ApprovalTarget & { comment: string }, actor: string) {
    return this.requests.decide("reject", input, actor);
  }
}

export class ReturnRequest {
  constructor(private readonly requests: Requests) {}

  execute(input: ApprovalTarget & { comment: string }, actor: string) {
    return this.requests.decide("return", input, actor);
  }
}

export class ReplaceRequestApprover {
  constructor(private readonly requests: Requests) {}

  execute(
    target: Target & {
      stepId: string;
      from: string;
      to: string;
      comment?: string;
    },
    actor: string,
  ) {
    return this.requests.writes.execute(false, async () => {
      const { request } = await this.requests.find(
        actor,
        "replaceApprover",
        target.id,
      );
      const [replacement] = this.requests.routes.employees.find({
        userId: target.to,
      });
      if (!replacement)
        throw new RequestError(
          "REQUEST_REPLACEMENT_INVALID",
          "この承認者には変更できません。",
        );
      const revision = this.requests.newId();
      request.replaceApprover(
        actor,
        target,
        replacement,
        revision,
        this.requests.now(),
      );
      // find checked the applicant scope under the same locks. Use the bound
      // row grant so SheetORM's write-time RLS does not switch the active sheet
      // while evaluating an employee lookup.
      this.requests.repository.save(request, {
        actor,
        kind: "approvalWrite",
        value: request.id,
      });
      return { id: request.id, revision };
    });
  }
}
