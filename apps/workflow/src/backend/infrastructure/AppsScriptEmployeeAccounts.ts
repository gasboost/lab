import {
  type AppsScriptAuth,
  type AppsScriptAuthRepository,
  authPattern,
} from "@gasboost/auth";
import type { EmployeeAccounts } from "../application/employees";
import { StaffingError } from "../application/Staffing";

export class AppsScriptEmployeeAccounts implements EmployeeAccounts {
  constructor(
    private readonly registerAccount: AppsScriptAuth["registration"]["appsScript"],
    private readonly repository: AppsScriptAuthRepository,
  ) {}
  async find(email: string) {
    const account = await this.repository.account.findByIdentity(
      authPattern.appsScript,
      email,
    );
    if (!account) return null;

    const user = await this.repository.user.find(account.userId);
    const verified = user?.accounts.some(
      ({ id, userId, identity }) =>
        id === account.id &&
        userId === user.id &&
        identity.providerName === authPattern.appsScript &&
        identity.accountId === email,
    );
    if (!user || !verified) {
      throw new StaffingError(
        "EMPLOYEE_ACCOUNT_NOT_VERIFIED",
        "指定した Google アカウントを確認できませんでした。",
      );
    }
    return user.id;
  }

  async provision({ name, email }: { name: string; email: string }) {
    let registrationError: unknown;
    try {
      await this.registerAccount({ name, email });
    } catch (error) {
      // A concurrent registration may already have created this identity.
      registrationError = error;
    }

    const userId = await this.find(email);
    if (userId !== null) return userId;
    throw new StaffingError(
      "EMPLOYEE_ACCOUNT_REGISTRATION_FAILED",
      "Google アカウントの登録に失敗しました。入力内容を確認して再試行してください。",
      { cause: registrationError },
    );
  }
}
