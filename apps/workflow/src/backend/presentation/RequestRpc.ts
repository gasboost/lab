import {
  type AppsScriptContext,
  AppsScriptError,
  type AppsScriptMiddleware,
} from "@gasboost/app";
import { authorization } from "@gasboost/auth-app";
import { z } from "zod";
import { requestPermissions } from "../../shared/policy";
import { requestInputs } from "../../shared/requestInputs";
import type { ManagementState } from "./managementMiddleware";

type Context = AppsScriptContext<ManagementState, ManagementState>;
const lookup = z.strictObject({ id: z.uuid() });
const revision = lookup.extend({ revision: z.uuid() });
const applicantForm = z.strictObject({
  formId: z.uuid(),
  applicantId: z.uuid(),
});
const draft = z.union([revision, applicantForm.extend({ id: z.uuid() })]);
const draftInput = z.strictObject({ target: draft, input: requestInputs });
const submitInput = draftInput.extend({ input: requestInputs.optional() });
const cancel = revision.extend({ reason: z.string().trim().optional() });
const upload = z.strictObject({
  target: draft,
  file: z.strictObject({
    name: z.string().min(1),
    type: z.string(),
    content: z.base64().or(z.literal("")),
  }),
});
const discard = z.strictObject({ target: draft, fileId: z.string().min(1) });
const approval = lookup.extend({
  submissionId: z.uuid().or(z.iso.datetime()),
  stepId: z.uuid(),
  assignment: z.uuid(),
  comment: z.string().trim().optional(),
});
const mandatoryComment = approval.extend({ comment: z.string().trim().min(1) });
const replacement = revision.extend({
  stepId: z.uuid(),
  from: z.uuid(),
  to: z.uuid(),
  comment: z.string().trim().optional(),
});
const download = lookup.extend({ fileId: z.string().min(1) });

class RequestInput {
  parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
    const result = schema.safeParse(value);
    if (!result.success)
      throw new AppsScriptError({
        code: "INVALID_REQUEST_INPUT",
        message: "申請の入力内容を確認してください。",
      });
    return result.data;
  }
}

const parse = new RequestInput();

export const authorizeDraftTarget: AppsScriptMiddleware<ManagementState> = (
  context,
  next,
) => {
  const invocation = context.invocation;
  const payload = parse.parse(
    z.object({ target: draft }),
    invocation.type === "call" ? invocation.input : undefined,
  );
  const requirement =
    "revision" in payload.target
      ? requestPermissions.edit
      : requestPermissions.create;
  const services = context.state
    .get("container")
    .resolve("authorizationServices");
  return authorization(services.requestAuthorization, requirement)(
    context,
    next,
  );
};

export const authorizeRequestDetail: AppsScriptMiddleware<
  ManagementState
> = async (context, next) => {
  const services = context.state
    .get("container")
    .resolve("authorizationServices");
  const auth = services.requestAuthorization;
  const actor = context.state.get("session").userId;
  const requirement = (await auth.can(actor, requestPermissions.approvalRead))
    ? requestPermissions.approvalRead
    : requestPermissions.read;
  return authorization(auth, requirement)(context, next);
};

export function listPendingApprovals(_input: undefined, context: Context) {
  return context.state
    .get("container")
    .resolve("listPendingApprovals")
    .execute(context.state.get("session").userId);
}

export function approveRequest(
  input: z.input<typeof approval>,
  context: Context,
) {
  return context.state
    .get("container")
    .resolve("approveRequest")
    .execute(parse.parse(approval, input), context.state.get("session").userId);
}

export function rejectRequest(
  input: z.input<typeof mandatoryComment>,
  context: Context,
) {
  return context.state
    .get("container")
    .resolve("rejectRequest")
    .execute(
      parse.parse(mandatoryComment, input),
      context.state.get("session").userId,
    );
}

export function returnRequest(
  input: z.input<typeof mandatoryComment>,
  context: Context,
) {
  return context.state
    .get("container")
    .resolve("returnRequest")
    .execute(
      parse.parse(mandatoryComment, input),
      context.state.get("session").userId,
    );
}

export function replaceRequestApprover(
  input: z.input<typeof replacement>,
  context: Context,
) {
  return context.state
    .get("container")
    .resolve("replaceRequestApprover")
    .execute(
      parse.parse(replacement, input),
      context.state.get("session").userId,
    );
}

export function listRequests(_input: undefined, context: Context) {
  return context.state
    .get("container")
    .resolve("listRequests")
    .execute(context.state.get("session").userId);
}

export function listAvailableRequestForms(_input: undefined, context: Context) {
  return context.state
    .get("container")
    .resolve("listAvailableRequestForms")
    .execute(context.state.get("session").userId);
}

export function prepareRequest(
  input: z.input<typeof applicantForm>,
  context: Context,
) {
  const { formId, applicantId } = parse.parse(applicantForm, input);
  return context.state
    .get("container")
    .resolve("prepareRequest")
    .execute(formId, applicantId, context.state.get("session").userId);
}

export function getRequest(input: z.input<typeof lookup>, context: Context) {
  return context.state
    .get("container")
    .resolve("getRequest")
    .execute(
      parse.parse(lookup, input).id,
      context.state.get("session").userId,
    );
}

export function saveRequestDraft(
  input: z.input<typeof draftInput>,
  context: Context,
) {
  const data = parse.parse(draftInput, input);
  return context.state
    .get("container")
    .resolve("saveRequestDraft")
    .execute(data.target, data.input, context.state.get("session").userId);
}

export function submitRequest(
  input: z.input<typeof submitInput>,
  context: Context,
) {
  const data = parse.parse(submitInput, input);
  return context.state
    .get("container")
    .resolve("submitRequest")
    .execute(data.target, data.input, context.state.get("session").userId);
}

export function deleteRequestDraft(
  input: z.input<typeof revision>,
  context: Context,
) {
  return context.state
    .get("container")
    .resolve("deleteRequestDraft")
    .execute(parse.parse(revision, input), context.state.get("session").userId);
}

export function cancelRequest(input: z.input<typeof cancel>, context: Context) {
  return context.state
    .get("container")
    .resolve("cancelRequest")
    .execute(parse.parse(cancel, input), context.state.get("session").userId);
}

export function uploadRequestFile(
  input: z.input<typeof upload>,
  context: Context,
) {
  const data = parse.parse(upload, input);
  return context.state
    .get("container")
    .resolve("uploadRequestFile")
    .execute(data.target, data.file, context.state.get("session").userId);
}

export function discardRequestFile(
  input: z.input<typeof discard>,
  context: Context,
) {
  const data = parse.parse(discard, input);
  return context.state
    .get("container")
    .resolve("discardRequestFile")
    .execute(data.target, data.fileId, context.state.get("session").userId);
}

export function downloadRequestFile(
  input: z.input<typeof download>,
  context: Context,
) {
  const { id, fileId } = parse.parse(download, input);
  return context.state
    .get("container")
    .resolve("downloadRequestFile")
    .execute(id, fileId, context.state.get("session").userId);
}
