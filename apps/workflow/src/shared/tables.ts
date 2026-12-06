import { createAuthorizationTables, createAuthTables } from "@gasboost/auth";
import { approvalRouteTable } from "../backend/infrastructure/approvalRouteTable.ts";
import { employeeTable } from "../backend/infrastructure/employeeTable.ts";
import { officeTable } from "../backend/infrastructure/officeTable.ts";
import { organizationTable } from "../backend/infrastructure/organizationTable.ts";
import { positionTable } from "../backend/infrastructure/positionTable.ts";

import { requestFormTable } from "../backend/infrastructure/requestFormTable.ts";
import { requestTable } from "../backend/infrastructure/requestTable.ts";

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
  organizationTable,
  employeeTable,
  requestFormTable,
  approvalRouteTable,
  requestTable,
] as const;
