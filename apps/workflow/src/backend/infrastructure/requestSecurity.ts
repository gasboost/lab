import {
  and,
  column,
  eq,
  exists,
  literal,
  or,
  outerColumn,
  principal,
  RowLevelSecurity,
} from "@gasboost/rls";
import { z } from "zod";
import { employeeTable } from "./employeeTable";
import { requestTable } from "./requestTable";

const principalSchema = z.object({
  kind: z.string(),
  value: z.string(),
  actor: z.string(),
});
const kind = principal(principalSchema, "kind");
const value = principal(principalSchema, "value");
const actor = principal(principalSchema, "actor");
const applicant = column(requestTable, "applicantId");
const creator = column(requestTable, "createdBy");
const isApplicant = eq(
  column(employeeTable, "userId"),
  outerColumn(requestTable, "applicantId"),
);
const withinScope = or(
  eq(kind, literal("all")),
  and(eq(kind, literal("own")), eq(applicant, actor)),
  and(
    eq(kind, literal("creator")),
    eq(column(requestTable, "proxyCreatorId"), actor),
  ),
  and(eq(kind, literal("employee")), eq(applicant, value)),
  and(
    eq(kind, literal("organization")),
    exists(
      employeeTable,
      and(isApplicant, eq(column(employeeTable, "organizationId"), value)),
    ),
  ),
  and(
    eq(kind, literal("office")),
    exists(
      employeeTable,
      and(isApplicant, eq(column(employeeTable, "officeId"), value)),
    ),
  ),
  and(
    eq(kind, literal("position")),
    exists(
      employeeTable,
      and(isApplicant, eq(column(employeeTable, "positionId"), value)),
    ),
  ),
);

export const requestSecurity = new RowLevelSecurity({
  table: requestTable,
  select: {
    using: or(
      withinScope,
      and(eq(kind, literal("reservation")), eq(creator, actor)),
    ),
  },
  insert: { check: and(withinScope, eq(creator, actor)) },
  update: { using: withinScope, check: withinScope },
  delete: { using: withinScope },
});
