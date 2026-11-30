import {
  type AppsScriptContext,
  AppsScriptError,
  type AppsScriptMiddleware,
} from "@gasboost/app";
import { type AuthState, authorization } from "@gasboost/auth-app";
import { z } from "zod";
import { employeeManagement } from "../../shared/policy";
import { authorization as authorizationService } from "../lib/auth";
import type { DiState } from "./diMiddleware";

type StaffingState = AuthState & DiState;
type StaffingContext = AppsScriptContext<StaffingState, StaffingState>;

const idInput = z.object({ id: z.uuid() });
const userIdInput = z.object({ userId: z.uuid() });
const name = z.string().trim().min(1, "名称を入力してください。").max(100);
const employeeNumber = z.string().trim().min(1).max(50);
const assignment = z.object({
  organizationId: z.uuid(),
  officeId: z.uuid(),
  positionId: z.uuid(),
});
const employeeInput = assignment.omit({ organizationId: true }).extend({
  name,
  employeeNumber,
  email: z.string().trim().toLowerCase().pipe(z.email()),
});
const replacements = z
  .array(z.object({ organizationId: z.uuid(), managerUserId: z.uuid() }))
  .default([]);
const createOrganizationInput = z.object({
  name,
  type: z.enum(["department", "section"]),
  parentId: z.uuid().nullable(),
  manager: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("new"), employee: employeeInput }),
    z.object({
      kind: z.literal("existing"),
      userId: z.uuid(),
      replacements,
    }),
  ]),
});
const renameInput = idInput.extend({ name });
const changeManagerInput = idInput.extend({ managerUserId: z.uuid() });
const retireOrganizationInput = idInput.extend({
  managerDeparture: z
    .discriminatedUnion("kind", [
      z.object({
        kind: z.literal("transfer"),
        userId: z.uuid(),
        organizationId: z.uuid(),
        replacements,
      }),
      z.object({
        kind: z.literal("retire"),
        userId: z.uuid(),
        replacements,
      }),
    ])
    .optional(),
});
const employeeAuthorization = authorization(
  authorizationService,
  employeeManagement,
);

export const authorizeManagerDeparture: AppsScriptMiddleware<
  StaffingState,
  StaffingState
> = (context, next) => {
  if (context.invocation.type === "call") {
    const parsed = retireOrganizationInput.safeParse(context.invocation.input);
    if (parsed.success && parsed.data.managerDeparture) {
      return employeeAuthorization(context, next);
    }
  }
  return next();
};

const createEmployeeInput = employeeInput.extend({ organizationId: z.uuid() });
const updateEmployeeInput = userIdInput.extend({ name, employeeNumber });
const transferEmployeeInput = userIdInput.extend({ assignment, replacements });
const retireEmployeeInput = userIdInput.extend({ replacements });
const transferPresidentInput = z.object({
  outgoingUserId: z.uuid(),
  incomingUserId: z.uuid(),
  outgoingPositionId: z.uuid(),
});

const invalidInput = {
  code: "INVALID_STAFFING_INPUT",
  message: "入力内容を確認してください。",
};

export function listOrganizations(_input: undefined, context: StaffingContext) {
  return context.state
    .get("container")
    .resolve("listOrganizations")
    .execute(context.state.get("session").userId);
}

export function createOrganization(
  input: z.input<typeof createOrganizationInput>,
  context: StaffingContext,
) {
  const parsed = createOrganizationInput.safeParse(input);
  if (!parsed.success) throw new AppsScriptError(invalidInput);
  return context.state
    .get("container")
    .resolve("createOrganization")
    .execute(context.state.get("session").userId, parsed.data);
}

export function listEmployees(_input: undefined, context: StaffingContext) {
  return context.state
    .get("container")
    .resolve("listEmployees")
    .execute(context.state.get("session").userId);
}

export function createEmployee(
  input: z.input<typeof createEmployeeInput>,
  context: StaffingContext,
) {
  const parsed = createEmployeeInput.safeParse(input);
  if (!parsed.success) throw new AppsScriptError(invalidInput);
  return context.state
    .get("container")
    .resolve("createEmployee")
    .execute(context.state.get("session").userId, parsed.data);
}

export function renameOrganization(
  input: z.input<typeof renameInput>,
  context: StaffingContext,
) {
  const parsed = renameInput.safeParse(input);
  if (!parsed.success) throw new AppsScriptError(invalidInput);
  return context.state
    .get("container")
    .resolve("renameOrganization")
    .execute(context.state.get("session").userId, parsed.data);
}

export function changeOrganizationManager(
  input: z.input<typeof changeManagerInput>,
  context: StaffingContext,
) {
  const parsed = changeManagerInput.safeParse(input);
  if (!parsed.success) throw new AppsScriptError(invalidInput);
  return context.state
    .get("container")
    .resolve("changeOrganizationManager")
    .execute(context.state.get("session").userId, parsed.data);
}

export function retireOrganization(
  input: z.input<typeof retireOrganizationInput>,
  context: StaffingContext,
) {
  const parsed = retireOrganizationInput.safeParse(input);
  if (!parsed.success) throw new AppsScriptError(invalidInput);
  return context.state
    .get("container")
    .resolve("retireOrganization")
    .execute(context.state.get("session").userId, parsed.data);
}

export function updateEmployee(
  input: z.input<typeof updateEmployeeInput>,
  context: StaffingContext,
) {
  const parsed = updateEmployeeInput.safeParse(input);
  if (!parsed.success) throw new AppsScriptError(invalidInput);
  return context.state
    .get("container")
    .resolve("updateEmployee")
    .execute(context.state.get("session").userId, parsed.data);
}

export function transferEmployee(
  input: z.input<typeof transferEmployeeInput>,
  context: StaffingContext,
) {
  const parsed = transferEmployeeInput.safeParse(input);
  if (!parsed.success) throw new AppsScriptError(invalidInput);
  return context.state
    .get("container")
    .resolve("transferEmployee")
    .execute(context.state.get("session").userId, parsed.data);
}

export function retireEmployee(
  input: z.input<typeof retireEmployeeInput>,
  context: StaffingContext,
) {
  const parsed = retireEmployeeInput.safeParse(input);
  if (!parsed.success) throw new AppsScriptError(invalidInput);
  return context.state
    .get("container")
    .resolve("retireEmployee")
    .execute(context.state.get("session").userId, parsed.data);
}

export function transferPresidentPosition(
  input: z.input<typeof transferPresidentInput>,
  context: StaffingContext,
) {
  const parsed = transferPresidentInput.safeParse(input);
  if (!parsed.success) throw new AppsScriptError(invalidInput);
  return context.state
    .get("container")
    .resolve("transferPresidentPosition")
    .execute(context.state.get("session").userId, parsed.data);
}
