import type {
  ChildField,
  FormField,
  RequestFormDefinition,
  RequestFormStatus,
} from "../../shared/requestForm";

import { definitionErrors } from "../../shared/requestFormRules";
import { initialRequestRowsFit } from "../../shared/requestStorage";

export class RequestFormError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

class DefinitionSnapshot {
  private readonly definition: RequestFormDefinition;

  constructor({ fields, ...definition }: RequestFormDefinition) {
    this.definition = {
      ...definition,
      audience: definition.audience && {
        ...definition.audience,
        conditions: definition.audience.conditions.map((condition) => ({
          ...condition,
        })),
      },
      proxy: definition.proxy && {
        ...definition.proxy,
        audience: definition.proxy.audience && {
          ...definition.proxy.audience,
          conditions: definition.proxy.audience.conditions.map((condition) => ({
            ...condition,
          })),
        },
      },
      fields: fields.map((field) => this.copyField(field)),
    };
  }

  get name() {
    return this.definition.name;
  }

  read() {
    return new DefinitionSnapshot(this.definition).definition;
  }

  copyField(field: ChildField): ChildField;
  copyField(field: FormField): FormField;
  copyField(field: FormField): FormField {
    const copy = { ...field };
    if (copy.options) copy.options = [...copy.options];
    if (copy.formats) copy.formats = [...copy.formats];
    if (copy.compare) copy.compare = { ...copy.compare };
    if (copy.requiredWhen) copy.requiredWhen = { ...copy.requiredWhen };
    if (copy.reference) copy.reference = { ...copy.reference };
    if (copy.formula) copy.formula = { ...copy.formula };
    if (copy.type === "repeat")
      copy.children = copy.children.map((child) => this.copyField(child));
    return copy;
  }
}

export class RequestForm {
  private workingDefinition: DefinitionSnapshot;
  private liveDefinition: DefinitionSnapshot | null;

  constructor(
    readonly id: string,
    draft: RequestFormDefinition,
    private currentRevision: string,
    published: RequestFormDefinition | null = null,
    private currentStatus: RequestFormStatus = "draft",
  ) {
    this.workingDefinition = new DefinitionSnapshot(draft);
    this.liveDefinition = published && new DefinitionSnapshot(published);
  }

  get draft() {
    return this.workingDefinition.read();
  }

  get published() {
    return this.liveDefinition?.read() ?? null;
  }

  get draftName() {
    return this.workingDefinition.name;
  }

  get publishedName() {
    return this.liveDefinition?.name ?? null;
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
      (this.draftName === name || this.publishedName === name)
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
    this.workingDefinition = new DefinitionSnapshot(definition);
    this.currentRevision = revision;
  }

  duplicate(name: string, id: string, revision: string) {
    return new RequestForm(id, { ...this.draft, name }, revision);
  }

  publish(revision: string) {
    const draft = this.draft;
    if (!draft.fields.length) {
      throw new RequestFormError(
        "EMPTY_REQUEST_FORM",
        "公開には項目が1件以上必要です。",
      );
    }
    const errors = definitionErrors(draft);
    if (!initialRequestRowsFit(draft.fields))
      errors.push("申請の保存容量に収まる初期明細数を設定してください。");
    if (errors.length)
      throw new RequestFormError(
        "INVALID_REQUEST_FORM_DEFINITION",
        errors.join("\n"),
      );
    this.liveDefinition = new DefinitionSnapshot(draft);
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
    if (this.liveDefinition) {
      throw new RequestFormError(
        "REQUEST_FORM_WAS_PUBLISHED",
        "公開したことのあるフォームは削除できません。",
      );
    }
  }
}
