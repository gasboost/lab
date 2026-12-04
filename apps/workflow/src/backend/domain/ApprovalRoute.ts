import type { ApprovalRouteDefinition } from "../../shared/approvalRoute";

export class ApprovalRouteError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

class RouteDefinitionSnapshot {
  constructor(private readonly definition: ApprovalRouteDefinition) {}

  read(): ApprovalRouteDefinition {
    const { description, steps } = this.definition;
    return {
      description,
      steps: steps.map((step) => ({
        ...step,
        approvers: step.approvers.map((approver) => ({ ...approver })),
        conditions: step.conditions.map((condition) => ({
          ...condition,
          source: { ...condition.source },
        })),
      })),
    };
  }
}

export class ApprovalRoute {
  private working: ApprovalRouteDefinition;
  private live: ApprovalRouteDefinition | null;

  constructor(
    readonly formId: string,
    private currentRevision: string,
    draft: ApprovalRouteDefinition = { description: "", steps: [] },
    published: ApprovalRouteDefinition | null = null,
    private currentStatus: "draft" | "published" | "retired" = "draft",
  ) {
    this.working = new RouteDefinitionSnapshot(draft).read();
    this.live = published && new RouteDefinitionSnapshot(published).read();
  }

  get revision() {
    return this.currentRevision;
  }
  get status() {
    return this.currentStatus;
  }
  get draft() {
    return new RouteDefinitionSnapshot(this.working).read();
  }
  get published() {
    return this.live && new RouteDefinitionSnapshot(this.live).read();
  }

  checkRevision(revision: string) {
    if (this.revision !== revision)
      throw new ApprovalRouteError(
        "STALE_APPROVAL_ROUTE",
        "承認経路が更新されました。開き直してください。",
      );
  }

  edit(definition: ApprovalRouteDefinition, revision: string) {
    this.working = new RouteDefinitionSnapshot(definition).read();
    this.currentRevision = revision;
  }

  publish(
    revision: string,
    republish: boolean,
    validate: (definition: ApprovalRouteDefinition) => string[],
  ) {
    if ((this.status === "retired") !== republish)
      throw new ApprovalRouteError(
        "INVALID_APPROVAL_ROUTE_STATUS",
        "承認経路の状態に対応する公開操作を選んでください。",
      );
    const definition = this.draft;
    const errors = validate(definition);
    if (errors.length)
      throw new ApprovalRouteError("INVALID_APPROVAL_ROUTE", errors.join("\n"));
    this.live = definition;
    this.currentStatus = "published";
    this.currentRevision = revision;
  }

  retire(revision: string) {
    if (this.status !== "published")
      throw new ApprovalRouteError(
        "INVALID_APPROVAL_ROUTE_STATUS",
        "公開済みの経路のみ廃止できます。",
      );
    this.currentStatus = "retired";
    this.currentRevision = revision;
  }

  checkDeletable() {
    if (this.live)
      throw new ApprovalRouteError(
        "APPROVAL_ROUTE_WAS_PUBLISHED",
        "公開したことのある経路は削除できません。",
      );
  }
}
