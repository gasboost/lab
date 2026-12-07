import { requestPayloadCellCodePoints } from "../../shared/requestStorage";
import type {
  RequestGrant,
  RequestRepository,
  RequestWrites,
} from "../application/requests";
import { Request, RequestError } from "../domain/Request";
import type { DB } from "../lib/db";
import { requestPayloadColumns, requestTable } from "./requestTable";

export class SheetRequestRepository implements RequestRepository {
  constructor(private readonly db: DB) {}

  find({
    id,
    grants,
  }: {
    id?: string;
    grants: readonly RequestGrant[];
  }): Request[] {
    const query = this.db.query(requestTable.name);
    if (id !== undefined) query.and("id", "=", [id]);
    const found = new Map<string, Request>();
    try {
      for (const grant of grants) {
        this.db.setPrincipal(grant);
        for (const record of this.db.find(query)) {
          if (found.has(record.id)) continue;
          const payload = requestPayloadColumns
            .map((key) => record[key].slice(1))
            .join("");
          const request = new Request(
            record.id,
            record.formId,
            record.applicantId,
            record.createdBy,
            record.createdAt,
            JSON.parse(payload),
          );
          if (
            grant.kind === "approvalCandidate" &&
            !request.approvalTarget(grant.actor)
          )
            continue;
          found.set(record.id, request);
        }
      }
    } finally {
      this.db.setPrincipal({});
    }
    return [...found.values()];
  }

  save(request: Request, grant: RequestGrant, insert = false): void {
    const payload = Array.from(JSON.stringify(request.state));
    // Prefix each cell to keep empty cells and leading formula characters literal.
    const cellLength = requestPayloadCellCodePoints;
    if (payload.length > cellLength * requestPayloadColumns.length)
      throw new RequestError(
        "REQUEST_TOO_LARGE",
        "申請の保存容量を超えています。",
      );
    const cells = Object.fromEntries(
      requestPayloadColumns.map((key, index) => [
        key,
        `:${payload.slice(index * cellLength, (index + 1) * cellLength).join("")}`,
      ]),
    );
    const record = requestTable.schema.parse({
      id: request.id,
      formId: request.formId,
      applicantId: request.applicantId,
      createdBy: request.createdBy,
      proxyCreatorId:
        request.createdBy === request.applicantId ? null : request.createdBy,
      createdAt: request.createdAt,
      ...cells,
    });
    this.db.setPrincipal(grant);
    try {
      const table = this.db.table(requestTable.name);
      if (insert) table.create([record]);
      else table.update([record]);
    } finally {
      this.db.setPrincipal({});
    }
  }

  delete(request: Request, grant: RequestGrant) {
    this.db.setPrincipal(grant);
    try {
      this.db.table(requestTable.name).delete([request.id]);
    } finally {
      this.db.setPrincipal({});
    }
  }
}

export class SheetRequestWrites implements RequestWrites {
  constructor(private readonly db: DB) {}

  async execute<T>(definitions: boolean, work: () => Promise<T>): Promise<T> {
    const tables = definitions
      ? ([
          "approvalRoutes",
          "authorizationPermission",
          "authorizationRole",
          "employees",
          "offices",
          "organizations",
          "positions",
          "requestForms",
          "requests",
        ] as const)
      : ([
          "authorizationPermission",
          "authorizationRole",
          "employees",
          "organizations",
          "requests",
        ] as const);
    const releases: (() => void)[] = [];
    try {
      const cache = CacheService.getScriptCache();
      // All table names are in SheetORM lock order and use the same spreadsheet.
      for (const name of tables)
        releases.push(
          this.db.definition(name).holdLock(cache, Utilities, LockService),
        );
      this.db.preload(tables);
      return await work();
    } finally {
      this.db.clearPreload();
      for (const release of releases.reverse()) release();
    }
  }
}
