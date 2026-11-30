import { type AppsScriptContext, AppsScriptError } from "@gasboost/app";
import type { AuthState } from "@gasboost/auth-app";
import { z } from "zod";
import { positionName } from "../../shared/position";
import type { DiState } from "./diMiddleware";

type PositionRpcState = AuthState & DiState;
type PositionRpcContext = AppsScriptContext<PositionRpcState, PositionRpcState>;

const positionId = z.object({ id: z.uuid() });
const createInput = z.object({ name: positionName, isPresident: z.boolean() });
const renameInput = positionId.extend({ name: positionName });

const invalidInput = {
  code: "INVALID_POSITION_INPUT",
  message: "役職の入力内容を確認してください。",
};
const notFound = {
  code: "POSITION_NOT_FOUND",
  message: "役職が見つかりませんでした。",
};

export function listPositions(_input: undefined, context: PositionRpcContext) {
  return context.state.get("container").resolve("listPositions").execute();
}

export function createPosition(
  input: z.input<typeof createInput>,
  context: PositionRpcContext,
) {
  const parsed = createInput.safeParse(input);
  if (!parsed.success) throw new AppsScriptError(invalidInput);

  const created = context.state
    .get("container")
    .resolve("createPosition")
    .execute(parsed.data, context.state.get("session").userId);
  if (!created) {
    throw new AppsScriptError({
      code: "ACTIVE_PRESIDENT_POSITION_EXISTS",
      message: "有効な社長相当の役職がすでに登録されています。",
    });
  }
  return created;
}

export function renamePosition(
  input: z.input<typeof renameInput>,
  context: PositionRpcContext,
) {
  const parsed = renameInput.safeParse(input);
  if (!parsed.success) throw new AppsScriptError(invalidInput);

  const renamed = context.state
    .get("container")
    .resolve("renamePosition")
    .execute(parsed.data, context.state.get("session").userId);
  if (!renamed) throw new AppsScriptError(notFound);
  return null;
}

export function retirePosition(
  input: z.input<typeof positionId>,
  context: PositionRpcContext,
) {
  const parsed = positionId.safeParse(input);
  if (!parsed.success) throw new AppsScriptError(invalidInput);

  const retired = context.state
    .get("container")
    .resolve("retirePosition")
    .execute(parsed.data, context.state.get("session").userId);
  if (!retired) throw new AppsScriptError(notFound);
  return null;
}
