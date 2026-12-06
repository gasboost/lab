import { AppsScriptError, type AppsScriptMiddleware } from "@gasboost/app";
import type { AuthState } from "@gasboost/auth-app";
import { StaffingError } from "../application/Staffing";
import { ApprovalRouteError } from "../domain/ApprovalRoute";
import { RequestError } from "../domain/Request";
import { RequestFormError } from "../domain/RequestForm";
import type { DiState } from "./diMiddleware";

export type ManagementState = AuthState & DiState;

export const managementErrors: AppsScriptMiddleware<
  ManagementState,
  ManagementState
> = async (_context, next) => {
  try {
    return await next();
  } catch (error) {
    if (
      error instanceof StaffingError ||
      error instanceof RequestFormError ||
      error instanceof ApprovalRouteError ||
      error instanceof RequestError
    ) {
      throw new AppsScriptError({ code: error.code, message: error.message });
    }
    throw error;
  }
};

export const requireManagementAccess: AppsScriptMiddleware<
  ManagementState,
  ManagementState
> = async (context, next) => {
  const { managementEligibility } = context.state
    .get("container")
    .resolve("authorizationServices");
  await managementEligibility.resolve(context.state.get("session").userId);
  return next();
};
