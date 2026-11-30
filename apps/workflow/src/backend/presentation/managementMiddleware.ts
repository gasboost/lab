import { AppsScriptError, type AppsScriptMiddleware } from "@gasboost/app";
import type { AuthState } from "@gasboost/auth-app";
import { StaffingError } from "../application/Staffing";
import { managementEligibility } from "../lib/auth";
import type { DiState } from "./diMiddleware";

type ManagementState = AuthState & DiState;

export const staffingErrors: AppsScriptMiddleware<
  ManagementState,
  ManagementState
> = async (_context, next) => {
  try {
    return await next();
  } catch (error) {
    if (error instanceof StaffingError) {
      throw new AppsScriptError({ code: error.code, message: error.message });
    }
    throw error;
  }
};

export const requireManagementAccess: AppsScriptMiddleware<
  ManagementState,
  ManagementState
> = async (context, next) => {
  await managementEligibility.resolve(context.state.get("session").userId);
  return next();
};
