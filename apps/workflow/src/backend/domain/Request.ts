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
    reason?: "applicant" | "orSatisfied" | "previouslyApproved";
    name?: string;
    assignment?: string;
  }[];
};

export type ApprovalDecision = "approve" | "reject" | "return";
export type ApprovalTarget = {
  id: string;
  submissionId: string;
  stepId: string;
  assignment: string;
};

type RequestOperationEntry = {
  id: string;
  action:
    | "submit"
    | "resubmit"
    | ApprovalDecision
    | "replaceApprover"
    | "cancel";
  actor: string;
  at: string;
  comment?: string;
  replacement?: { stepId: string; from: string; to: string };
};

export type RequestState = {
  title: string;
  fieldTypes?: Record<string, FieldType>;
  revision: string;
  updatedAt: string;
  input: RequestInputs;
  attachments: Attachment[];
  history?: RequestOperationEntry[];
  submission: {
    id?: string;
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

  get isInApproval() {
    return !this.current.cancellation && this.approval === "pending";
  }

  approvalTarget(actor: string): ApprovalTarget | null {
    const submission = this.current.submission;
    if (!submission || !this.isInApproval) return null;
    const step = submission.steps.find(({ status }) => status === "pending");
    const approver = step?.approvers.find(
      ({ id, status }) => id === actor && status === "pending",
    );
    return step && approver
      ? {
          id: this.id,
          submissionId: submission.id ?? submission.submittedAt,
          stepId: step.id,
          assignment: approver.assignment ?? approver.id,
        }
      : null;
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
      history: [
        ...(this.current.history ?? []),
        {
          id: revision,
          action: this.current.history?.some(
            ({ action }) => action === "return",
          )
            ? "resubmit"
            : "submit",
          actor,
          at,
        },
      ],
      submission: {
        id: revision,
        submittedBy: actor,
        submittedAt: at,
        snapshot: requestStateSnapshot.copy(snapshot),
        steps,
      },
    };
  }

  decide(
    action: ApprovalDecision,
    actor: string,
    target: ApprovalTarget,
    revision: string,
    at: string,
    comment?: string,
  ) {
    const submission = this.current.submission;
    const step = submission?.steps.find(({ status }) => status === "pending");
    const approver = step?.approvers.find(
      ({ id, status }) => id === actor && status === "pending",
    );
    if (
      !submission ||
      !this.isInApproval ||
      !step ||
      !approver ||
      target.id !== this.id ||
      (submission.id ?? submission.submittedAt) !== target.submissionId ||
      step.id !== target.stepId ||
      (approver.assignment ?? approver.id) !== target.assignment
    )
      throw new RequestError(
        "REQUEST_APPROVAL_CHANGED",
        "承認対象が更新されました。最新の状態を確認してください。",
      );

    if (action !== "return") {
      if (action === "reject") {
        approver.status = "rejected";
        step.status = "rejected";
        for (const peer of step.approvers)
          if (peer.status === "pending") peer.status = "waiting";
      } else {
        approver.status = "approved";
        const modes = new Map(
          submission.snapshot.evaluation.steps.map(({ id, approval }) => [
            id,
            approval,
          ]),
        );
        if (modes.get(step.id) === "or") {
          for (const peer of step.approvers) {
            if (peer.status !== "pending") continue;
            peer.status = "skipped";
            peer.reason = "orSatisfied";
          }
        }
        if (step.approvers.every(({ status }) => status !== "pending")) {
          step.status = "approved";
          const approved = new Set<string>();
          for (const next of submission.steps) {
            if (next.status === "approved") {
              for (const person of next.approvers)
                if (person.status === "approved") approved.add(person.id);
            }
            if (next.status !== "waiting") continue;
            for (const person of next.approvers) {
              if (person.status === "waiting" && approved.has(person.id)) {
                person.status = "skipped";
                person.reason = "previouslyApproved";
              }
            }
            const orSatisfied =
              modes.get(next.id) === "or" &&
              next.approvers.some(
                ({ reason }) => reason === "previouslyApproved",
              );
            if (
              orSatisfied ||
              next.approvers.every(({ status }) => status === "skipped")
            ) {
              next.status = "skipped";
              for (const person of next.approvers) {
                if (person.status !== "waiting") continue;
                person.status = "skipped";
                person.reason = "orSatisfied";
              }
              continue;
            }
            next.status = "pending";
            for (const person of next.approvers)
              if (person.status === "waiting") person.status = "pending";
            break;
          }
        }
      }
    }
    this.current = {
      ...this.current,
      submission: action === "return" ? null : submission,
      revision,
      updatedAt: at,
      history: [
        ...(this.current.history ?? []),
        { id: revision, action, actor, at, comment },
      ],
    };
  }

  replacementOptions(
    stepId: string,
    from: string,
    employees: readonly Employee[],
  ) {
    const steps = this.current.submission?.steps ?? [];
    const index = steps.findIndex(({ id }) => id === stepId);
    const step = steps[index];
    if (
      !this.isInApproval ||
      (step?.status !== "pending" && step?.status !== "waiting") ||
      !step.approvers.some(
        ({ id, status }) =>
          id === from && (status === "pending" || status === "waiting"),
      )
    )
      return [];
    const excluded = new Set([
      this.applicantId,
      ...step.approvers.map(({ id }) => id),
      ...steps
        .slice(0, index)
        .flatMap(({ approvers }) =>
          approvers
            .filter(({ status }) => status === "approved")
            .map(({ id }) => id),
        ),
    ]);
    return employees.filter(
      ({ userId, status }) => status === "active" && !excluded.has(userId),
    );
  }

  replaceApprover(
    actor: string,
    target: {
      revision: string;
      stepId: string;
      from: string;
      comment?: string;
    },
    replacement: Employee,
    revision: string,
    at: string,
  ) {
    this.checkRevision(target.revision);
    const { stepId, from, comment } = target;
    const step = this.current.submission?.steps.find(({ id }) => id === stepId);
    const approver = step?.approvers.find(({ id }) => id === from);
    if (
      !approver ||
      !this.replacementOptions(stepId, from, [replacement]).length
    )
      throw new RequestError(
        "REQUEST_REPLACEMENT_INVALID",
        "この承認者には変更できません。",
      );
    approver.id = replacement.userId;
    approver.name = replacement.name;
    approver.assignment = revision;
    this.current = {
      ...this.current,
      revision,
      updatedAt: at,
      history: [
        ...(this.current.history ?? []),
        {
          id: revision,
          action: "replaceApprover",
          actor,
          at,
          comment,
          replacement: { stepId, from, to: replacement.userId },
        },
      ],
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
      this.approval === "rejected" ||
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
      history: [
        ...(this.current.history ?? []),
        { id: revision, action: "cancel", actor, at, comment: reason },
      ],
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
