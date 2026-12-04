import type { EmployeeRepository } from "../application/employees";
import type {
  PublicationMaster,
  RequestFormWrites,
} from "../application/requestForms";
import { RequestFormError } from "../domain/RequestForm";
import type { DB } from "../lib/db";
import { employeeTable } from "./employeeTable";
import { officeTable } from "./officeTable";
import { organizationTable } from "./organizationTable";
import { positionTable } from "./positionTable";

const masterTables = {
  organization: organizationTable.name,
  office: officeTable.name,
  position: positionTable.name,
} satisfies Record<PublicationMaster, string>;

export class SheetRequestFormWrites implements RequestFormWrites {
  constructor(
    private readonly db: DB,
    private readonly employees: EmployeeRepository,
  ) {}

  execute<T>(
    actorId: string,
    work: () => T,
    masters: readonly PublicationMaster[] = [],
    definitions: readonly ("requestForms" | "approvalRoutes")[] = [
      "requestForms",
    ],
  ): T {
    const tables = [
      employeeTable.name,
      ...definitions,
      ...masters.map((master) => masterTables[master]),
    ].map((name) => this.db.definition(name));
    // Match SheetDB's transaction lock order. Upsert/delete borrow the lock on this instance.
    tables.sort((left, right) =>
      `${left.dbId}:${left.name}`.localeCompare(`${right.dbId}:${right.name}`),
    );
    const releases: (() => void)[] = [];
    try {
      const cache = CacheService.getScriptCache();
      for (const table of tables) {
        releases.push(table.holdLock(cache, Utilities, LockService));
      }
      // preload replaces any snapshots from the authorization/lock-planning phase.
      this.db.preload(tables.map(({ name }) => name));
      if (
        this.employees
          .find({ userId: actorId })
          .some(({ status }) => status === "retired")
      ) {
        throw new RequestFormError(
          "FORBIDDEN",
          "退職済みの社員は管理操作を行えません。",
        );
      }
      return work();
    } finally {
      this.db.clearPreload();
      for (const release of releases.reverse()) release();
    }
  }
}
