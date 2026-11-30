import { createAuthorizationTables, createAuthTables } from "@gasboost/auth";
import { officeTable } from "../backend/infrastructure/officeTable.ts";
import { positionTable } from "../backend/infrastructure/positionTable.ts";

export const authTables = createAuthTables();
export const authorizationTables = createAuthorizationTables();
export const tables = [
  authTables.user,
  authTables.account,
  authTables.passwordReset,
  authorizationTables.role,
  authorizationTables.permission,
  officeTable,
  positionTable,
] as const;
