import { SheetDB } from "@gasboost/sheetorm";
import { sheetGateway, sheetTables } from "./sheets";

export function createDB() {
  return new SheetDB({
    tables: sheetTables,
    gateway: sheetGateway,
    cacheService: CacheService,
    utilities: Utilities,
    lockService: LockService,
  });
}

export const db = createDB();
export type DB = typeof db;
