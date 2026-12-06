import { SheetDB } from "@gasboost/sheetorm";
import { requestSecurity } from "../infrastructure/requestSecurity";
import { createSheetTables, sheetGateway } from "./sheets";

export function createDB() {
  return new SheetDB({
    tables: createSheetTables(),
    rowLevelSecurity: [requestSecurity],
    gateway: sheetGateway,
    cacheService: CacheService,
    utilities: Utilities,
    lockService: LockService,
  });
}

export const db = createDB();
export type DB = typeof db;
