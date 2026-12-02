import type {
  RequestFormDefinition,
  RequestFormStatus,
} from "../../shared/requestForm";

import { definitionErrors } from "../../shared/requestFormRules";

export class RequestFormError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export class RequestForm {
  constructor(
    readonly id: string,
    private workingDefinition: RequestFormDefinition,
    private currentRevision: string,
    private liveDefinition: RequestFormDefinition | null = null,
    private currentStatus: RequestFormStatus = "draft",
  ) {}

  get draft() {
    return this.workingDefinition;
  }

  get published() {
    return this.liveDefinition;
  }

  get status() {
    return this.currentStatus;
  }

  get revision() {
    return this.currentRevision;
  }

  occupiesName(name: string) {
    return (
      this.status !== "retired" &&
      (this.draft.name === name || this.published?.name === name)
    );
  }

  checkRevision(expectedRevision: string) {
    if (this.revision !== expectedRevision) {
      throw new RequestFormError(
        "STALE_REQUEST_FORM",
        "別の操作でフォームが更新されました。一覧から開き直してください。",
      );
    }
  }

  edit(definition: RequestFormDefinition, revision: string) {
    this.workingDefinition = definition;
    this.currentRevision = revision;
  }

  duplicate(name: string, id: string, revision: string) {
    return new RequestForm(id, { ...this.draft, name }, revision);
  }

  publish(revision: string) {
    if (!this.draft.fields.length) {
      throw new RequestFormError(
        "EMPTY_REQUEST_FORM",
        "公開には項目が1件以上必要です。",
      );
    }
    const errors = definitionErrors(this.draft);
    if (errors.length)
      throw new RequestFormError(
        "INVALID_REQUEST_FORM_DEFINITION",
        errors.join("\n"),
      );
    this.liveDefinition = this.draft;
    this.currentStatus = "published";
    this.currentRevision = revision;
  }

  retire(revision: string) {
    if (this.status !== "published") {
      throw new RequestFormError(
        "REQUEST_FORM_NOT_PUBLISHED",
        "公開済みフォームのみ廃止できます。",
      );
    }
    this.currentStatus = "retired";
    this.currentRevision = revision;
  }

  checkDeletable() {
    if (this.published) {
      throw new RequestFormError(
        "REQUEST_FORM_WAS_PUBLISHED",
        "公開したことのあるフォームは削除できません。",
      );
    }
  }
}
