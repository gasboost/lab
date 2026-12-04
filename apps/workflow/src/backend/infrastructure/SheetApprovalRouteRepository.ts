import { approvalRouteDefinition } from "../../shared/approvalRoute";
import type { ApprovalRouteRepository } from "../application/approvalRoutes";
import { ApprovalRoute, ApprovalRouteError } from "../domain/ApprovalRoute";
import type { DB } from "../lib/db";
import { approvalRouteTable } from "./approvalRouteTable";

export class SheetApprovalRouteRepository implements ApprovalRouteRepository {
  constructor(private readonly db: DB) {}

  find({ formId }: { formId?: string }): ApprovalRoute[] {
    const query = this.db.query(approvalRouteTable.name);
    if (formId !== undefined) query.and("formId", "=", [formId]);
    return this.db.find(query).map((record) => {
      const { formId, revision, draft, published, status } =
        approvalRouteTable.schema.parse(record);
      return new ApprovalRoute(
        formId,
        revision,
        approvalRouteDefinition.parse(JSON.parse(draft)),
        published === null
          ? null
          : approvalRouteDefinition.parse(JSON.parse(published)),
        status,
      );
    });
  }

  save(route: ApprovalRoute): void {
    const draft = JSON.stringify(route.draft);
    const published = route.published && JSON.stringify(route.published);
    if (draft.length > 50_000 || (published && published.length > 50_000))
      throw new ApprovalRouteError(
        "APPROVAL_ROUTE_TOO_LARGE",
        "承認経路の保存容量を超えています。",
      );
    this.db.table(approvalRouteTable.name).upsert([
      {
        formId: route.formId,
        revision: route.revision,
        status: route.status,
        draft,
        published,
      },
    ]);
  }

  delete(route: ApprovalRoute): void {
    this.db.table(approvalRouteTable.name).delete([route.formId]);
  }
}
