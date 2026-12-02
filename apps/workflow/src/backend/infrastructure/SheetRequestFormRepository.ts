import { requestFormDefinition } from "../../shared/requestForm";
import type { RequestFormRepository } from "../application/requestForms";
import { RequestForm, RequestFormError } from "../domain/RequestForm";
import type { DB } from "../lib/db";
import { requestFormTable } from "./requestFormTable";

export class SheetRequestFormRepository implements RequestFormRepository {
  constructor(private readonly db: DB) {}

  find({ id }: { id?: string }): RequestForm[] {
    const query = this.db.query(requestFormTable.name);
    if (id !== undefined) query.and("id", "=", [id]);

    return this.db.find(query).map((row) => {
      const { id, revision, status, draft, published } =
        requestFormTable.schema.parse(row);
      return new RequestForm(
        id,
        requestFormDefinition.parse(JSON.parse(draft)),
        revision,
        published === null
          ? null
          : requestFormDefinition.parse(JSON.parse(published)),
        status,
      );
    });
  }

  save(form: RequestForm): void {
    const draft = JSON.stringify(form.draft);
    const published = form.published && JSON.stringify(form.published);
    // Sheets stores each definition in a single cell with a 50,000-character limit.
    if (draft.length > 50_000 || (published && published.length > 50_000)) {
      throw new RequestFormError(
        "REQUEST_FORM_TOO_LARGE",
        "フォーム定義の保存容量を超えています。項目や説明を減らしてください。",
      );
    }
    this.db.table(requestFormTable.name).upsert([
      {
        id: form.id,
        revision: form.revision,
        status: form.status,
        draft,
        published,
      },
    ]);
  }

  delete(form: RequestForm): void {
    this.db.table(requestFormTable.name).delete([form.id]);
  }
}
