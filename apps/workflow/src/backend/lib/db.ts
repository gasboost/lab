import { SheetDB } from "@gasboost/sheetorm";
import { createSheetTables, sheetGateway } from "./sheets";

export function createDB() {
  return new SheetDB({
    tables: createSheetTables(),
    gateway: sheetGateway,
    cacheService: CacheService,
    utilities: Utilities,
    lockService: LockService,
  });
}

export const db = createDB();
export type DB = typeof db;
