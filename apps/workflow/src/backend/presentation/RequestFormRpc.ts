import { type AppsScriptContext, AppsScriptError } from "@gasboost/app";
import { z } from "zod";
import { formName, requestFormDefinition } from "../../shared/requestForm";
import type { ManagementState } from "./managementMiddleware";

type Context = AppsScriptContext<ManagementState, ManagementState>;

const idInput = z.strictObject({ id: z.uuid() });
const revisionInput = idInput.extend({ revision: z.uuid() });
const editInput = revisionInput.extend({ definition: requestFormDefinition });
const duplicateInput = revisionInput.extend({ name: formName });

class FormInput {
  parse<T extends z.ZodType>(schema: T, input: z.input<T>): z.output<T> {
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      throw new AppsScriptError({
        code: "INVALID_REQUEST_FORM_INPUT",
        message: "申請フォームの入力内容を確認してください。",
      });
    }
    return parsed.data;
  }
}

const formInput = new FormInput();

export function listRequestForms(_input: undefined, context: Context) {
  return context.state.get("container").resolve("listRequestForms").execute();
}

export function getRequestForm(
  input: z.input<typeof idInput>,
  context: Context,
) {
  const { id } = formInput.parse(idInput, input);
  return context.state.get("container").resolve("getRequestForm").execute(id);
}

export function createRequestForm(
  input: z.input<typeof requestFormDefinition>,
  context: Context,
) {
  const definition = formInput.parse(requestFormDefinition, input);
  return context.state
    .get("container")
    .resolve("createRequestForm")
    .execute(definition, context.state.get("session").userId);
}

export function editRequestForm(
  input: z.input<typeof editInput>,
  context: Context,
) {
  const edit = formInput.parse(editInput, input);
  return context.state
    .get("container")
    .resolve("editRequestForm")
    .execute(edit, context.state.get("session").userId);
}

export function duplicateRequestForm(
  input: z.input<typeof duplicateInput>,
  context: Context,
) {
  const duplicate = formInput.parse(duplicateInput, input);
  return context.state
    .get("container")
    .resolve("duplicateRequestForm")
    .execute(duplicate, context.state.get("session").userId);
}

export function publishRequestForm(
  input: z.input<typeof revisionInput>,
  context: Context,
) {
  const revision = formInput.parse(revisionInput, input);
  return context.state
    .get("container")
    .resolve("publishRequestForm")
    .execute(revision, context.state.get("session").userId);
}

export function republishRequestForm(
  input: z.input<typeof revisionInput>,
  context: Context,
) {
  const revision = formInput.parse(revisionInput, input);
  return context.state
    .get("container")
    .resolve("republishRequestForm")
    .execute(revision, context.state.get("session").userId);
}

export function retireRequestForm(
  input: z.input<typeof revisionInput>,
  context: Context,
) {
  const revision = formInput.parse(revisionInput, input);
  return context.state
    .get("container")
    .resolve("retireRequestForm")
    .execute(revision, context.state.get("session").userId);
}

export function deleteRequestForm(
  input: z.input<typeof revisionInput>,
  context: Context,
) {
  const revision = formInput.parse(revisionInput, input);
  return context.state
    .get("container")
    .resolve("deleteRequestForm")
    .execute(revision, context.state.get("session").userId);
}

export function previewRequestForm(
  input: z.input<typeof requestFormDefinition>,
  context: Context,
) {
  const definition = formInput.parse(requestFormDefinition, input);
  return context.state
    .get("container")
    .resolve("previewRequestForm")
    .execute(definition, context.state.get("session").userId);
}

export function listRequestFormAudienceOptions(
  _input: undefined,
  context: Context,
) {
  return context.state
    .get("container")
    .resolve("listRequestFormAudienceOptions")
    .execute();
}
