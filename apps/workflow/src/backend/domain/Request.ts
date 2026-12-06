import type { ApprovalRouteDefinition } from "../../shared/approvalRoute";
import type {
  Audience,
  FieldType,
  RequestFormDefinition,
} from "../../shared/requestForm";
import type { Attachment, RequestInputs } from "../../shared/requestInputs";
import type { ApprovalRouteEvaluation } from "./ApprovalRouteRules";
import type { Employee } from "./Employee";

export class RequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export class RequestAudience {
  constructor(private readonly applicant: Employee) {}

  matches(audience?: Audience) {
    if (!audience?.conditions.length) return true;
    const ids = {
      employee: this.applicant.userId,
      organization: this.applicant.organizationId,
      office: this.applicant.officeId,
      position: this.applicant.positionId,
    };
    const results = audience.conditions.map(({ kind, id }) => ids[kind] === id);
    return audience.join === "and"
      ? results.every(Boolean)
      : results.some(Boolean);
  }
}

type Evaluation = ReturnType<ApprovalRouteEvaluation["evaluate"]>;
type ApprovalStatus =
  | "waiting"
  | "pending"
  | "approved"
  | "skipped"
  | "rejected";

export type SubmissionSnapshot = {
  form: RequestFormDefinition;
  route: ApprovalRouteDefinition;
  evaluation: Evaluation;
  applicant: {
    id: string;
    name: string;
    organization: { id: string; name: string };
    office: { id: string; name: string };
    position: { id: string; name: string };
  };
  referenceNames: Record<string, Record<string, string>>;
};

type ApprovalStep = {
  id: string;
  status: ApprovalStatus;
  reason?: "condition";
  approvers: {
    id: string;
    status: ApprovalStatus;
    reason?: "applicant" | "orSatisfied";
  }[];
};

export type RequestState = {
  title: string;
  fieldTypes?: Record<string, FieldType>;
  revision: string;
  updatedAt: string;
  input: RequestInputs;
  attachments: Attachment[];
  submission: {
    submittedBy: string;
    submittedAt: string;
    snapshot: SubmissionSnapshot;
    steps: ApprovalStep[];
  } | null;
  cancellation: { by: string; at: string; reason?: string } | null;
};

// Request state contains plain values, arrays, and records. Copy recursively so
// both commands and readers can keep their own values without sharing state.
const requestStateSnapshot = {
  copy<T>(value: T): T {
    if (Array.isArray(value))
      return value.map((entry) => requestStateSnapshot.copy(entry)) as T;
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        requestStateSnapshot.copy(entry),
      ]),
    ) as T;
  },
};

export class Request {
  private current: RequestState;

  constructor(
    readonly id: string,
    readonly formId: string,
    readonly applicantId: string,
    readonly createdBy: string,
    readonly createdAt: string,
    state: RequestState,
  ) {
    this.current = requestStateSnapshot.copy(state);
  }

  get state(): Readonly<RequestState> {
    return requestStateSnapshot.copy(this.current);
  }

  get status() {
    return this.current.submission ? "submitted" : "draft";
  }

  get approval() {
    const steps = this.current.submission?.steps;
    if (!steps) return null;
    if (steps.some(({ status }) => status === "rejected")) return "rejected";
    return steps.every(
      ({ status }) => status === "approved" || status === "skipped",
    )
      ? "approved"
      : steps.some(({ status }) => status === "pending")
        ? "pending"
        : "waiting";
  }

  checkRevision(revision: string) {
    if (this.current.revision !== revision)
      throw new RequestError(
        "STALE_REQUEST",
        "別の操作で申請が更新されました。開き直してください。",
      );
  }

  checkDraft(revision: string) {
    if (this.status !== "draft" || this.current.cancellation)
      throw new RequestError("REQUEST_NOT_DRAFT", "下書きのみ変更できます。");
    this.checkRevision(revision);
  }

  edit(
    expectedRevision: string,
    revision: string,
    at: string,
    form: RequestFormDefinition,
    input: RequestInputs,
    attachments: Attachment[],
  ) {
    this.checkDraft(expectedRevision);
    this.current = {
      ...this.current,
      revision,
      updatedAt: at,
      title: form.name,
      fieldTypes: Object.fromEntries(
        form.fields.flatMap((field) =>
          (field.type === "repeat" ? [field, ...field.children] : [field]).map(
            ({ id, type }) => [id, type],
          ),
        ),
      ),
      input: requestStateSnapshot.copy(input),
      attachments: requestStateSnapshot.copy(attachments),
    };
  }

  submit(
    actor: string,
    revision: string,
    at: string,
    input: RequestInputs,
    attachments: Attachment[],
    snapshot: SubmissionSnapshot,
  ) {
    if (this.status !== "draft" || this.current.cancellation)
      throw new RequestError("REQUEST_NOT_DRAFT", "下書きのみ提出できます。");
    if (snapshot.evaluation.status === "blocked")
      throw new RequestError(
        "REQUEST_APPROVER_MISSING",
        snapshot.evaluation.steps
          .filter(({ status }) => status === "unresolved")
          .map(({ name, error }) => `${name}：${error}`)
          .join("\n"),
      );
    let waiting = false;
    const steps = snapshot.evaluation.steps.map((step): ApprovalStep => {
      if (step.status === "skipped")
        return {
          id: step.id,
          status: "skipped",
          reason: "condition",
          approvers: [],
        };
      const satisfied =
        step.approval === "or"
          ? step.approvers.some(({ isApplicant }) => isApplicant)
          : step.approvers.every(({ isApplicant }) => isApplicant);
      const activeStatus = waiting ? "waiting" : "pending";
      if (!satisfied) waiting = true;
      return {
        id: step.id,
        status: satisfied ? "skipped" : activeStatus,
        approvers: step.approvers.map(({ id, isApplicant }) =>
          isApplicant
            ? { id, status: "skipped", reason: "applicant" }
            : satisfied
              ? { id, status: "skipped", reason: "orSatisfied" }
              : { id, status: activeStatus },
        ),
      };
    });
    this.edit(
      this.current.revision,
      revision,
      at,
      snapshot.form,
      input,
      attachments,
    );
    this.current = {
      ...this.current,
      submission: {
        submittedBy: actor,
        submittedAt: at,
        snapshot: requestStateSnapshot.copy(snapshot),
        steps,
      },
    };
  }

  cancel(
    actor: string,
    expectedRevision: string,
    revision: string,
    at: string,
    reason?: string,
  ) {
    this.checkRevision(expectedRevision);
    const submission = this.current.submission;
    if (
      !submission ||
      this.approval === "approved" ||
      this.current.cancellation
    )
      throw new RequestError(
        "REQUEST_NOT_CANCELLABLE",
        "承認完了前の提出済み申請のみ取り消せます。",
      );
    this.current = {
      ...this.current,
      revision,
      updatedAt: at,
      cancellation: { by: actor, at, reason },
      submission: {
        ...submission,
        steps: submission.steps.map((step) => ({
          ...step,
          status: step.status === "pending" ? "waiting" : step.status,
          approvers: step.approvers.map((approver) => ({
            ...approver,
            status: approver.status === "pending" ? "waiting" : approver.status,
          })),
        })),
      },
    };
  }
}
