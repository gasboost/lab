import { type AppsScriptContext, AppsScriptError } from "@gasboost/app";
import { z } from "zod";
import { approvalRouteDefinition } from "../../shared/approvalRoute";
import { previewSchema } from "../../shared/requestFormValues";
import type { ManagementState } from "./managementMiddleware";

type Context = AppsScriptContext<ManagementState, ManagementState>;
const formInput = z.strictObject({ formId: z.uuid() });
const revisionInput = formInput.extend({ revision: z.uuid() });
const editInput = revisionInput.extend({ definition: approvalRouteDefinition });
const duplicateInput = revisionInput.extend({ targetFormId: z.uuid() });
const selectInput = revisionInput.extend({
  version: z.enum(["draft", "published"]),
});
const simulationInput = selectInput
  .extend({
    applicantId: z.uuid().optional(),
    formRevision: z.uuid().optional(),
    inputs: previewSchema.optional(),
  })
  .refine(
    (input) =>
      !input.inputs || Boolean(input.applicantId && input.formRevision),
  );

class RouteInput {
  parse<T extends z.ZodType>(schema: T, input: z.input<T>): z.output<T> {
    const parsed = schema.safeParse(input);
    if (!parsed.success)
      throw new AppsScriptError({
        code: "INVALID_APPROVAL_ROUTE_INPUT",
        message: "承認経路の入力内容を確認してください。",
      });
    return parsed.data;
  }
}

const routeInput = new RouteInput();

export function listApprovalRoutes(_input: undefined, context: Context) {
  return context.state.get("container").resolve("listApprovalRoutes").execute();
}

export function getApprovalRoute(
  input: z.input<typeof formInput>,
  context: Context,
) {
  const parsed = routeInput.parse(formInput, input);
  return context.state
    .get("container")
    .resolve("getApprovalRoute")
    .execute(parsed.formId);
}

export function createApprovalRoute(
  input: z.input<typeof formInput>,
  context: Context,
) {
  const parsed = routeInput.parse(formInput, input);
  return context.state
    .get("container")
    .resolve("createApprovalRoute")
    .execute(parsed.formId, context.state.get("session").userId);
}

export function editApprovalRoute(
  input: z.input<typeof editInput>,
  context: Context,
) {
  const parsed = routeInput.parse(editInput, input);
  return context.state
    .get("container")
    .resolve("editApprovalRoute")
    .execute(parsed, context.state.get("session").userId);
}

export function duplicateApprovalRoute(
  input: z.input<typeof duplicateInput>,
  context: Context,
) {
  const parsed = routeInput.parse(duplicateInput, input);
  return context.state
    .get("container")
    .resolve("duplicateApprovalRoute")
    .execute(parsed, context.state.get("session").userId);
}

export function publishApprovalRoute(
  input: z.input<typeof revisionInput>,
  context: Context,
) {
  const parsed = routeInput.parse(revisionInput, input);
  return context.state
    .get("container")
    .resolve("publishApprovalRoute")
    .execute(parsed, context.state.get("session").userId);
}

export function retireApprovalRoute(
  input: z.input<typeof revisionInput>,
  context: Context,
) {
  const parsed = routeInput.parse(revisionInput, input);
  return context.state
    .get("container")
    .resolve("retireApprovalRoute")
    .execute(parsed, context.state.get("session").userId);
}

export function republishApprovalRoute(
  input: z.input<typeof revisionInput>,
  context: Context,
) {
  const parsed = routeInput.parse(revisionInput, input);
  return context.state
    .get("container")
    .resolve("republishApprovalRoute")
    .execute(parsed, context.state.get("session").userId);
}

export function deleteApprovalRoute(
  input: z.input<typeof revisionInput>,
  context: Context,
) {
  const parsed = routeInput.parse(revisionInput, input);
  return context.state
    .get("container")
    .resolve("deleteApprovalRoute")
    .execute(parsed, context.state.get("session").userId);
}

export function previewApprovalRoute(
  input: z.input<typeof selectInput>,
  context: Context,
) {
  const parsed = routeInput.parse(selectInput, input);
  return context.state
    .get("container")
    .resolve("previewApprovalRoute")
    .execute(parsed);
}

export function simulateApprovalRoute(
  input: z.input<typeof simulationInput>,
  context: Context,
) {
  const parsed = routeInput.parse(simulationInput, input);
  return context.state
    .get("container")
    .resolve("simulateApprovalRoute")
    .execute(parsed);
}
