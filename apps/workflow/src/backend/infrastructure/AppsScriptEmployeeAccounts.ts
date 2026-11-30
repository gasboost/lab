import {
  type AppsScriptAuth,
  type AppsScriptAuthRepository,
  authPattern,
} from "@gasboost/auth";
import type { EmployeeAccounts } from "../application/employees";
import { StaffingError } from "../application/Staffing";

export class AppsScriptEmployeeAccounts implements EmployeeAccounts {
  constructor(
    private readonly register: AppsScriptAuth["registration"]["appsScript"],
    private readonly repository: AppsScriptAuthRepository,
  ) {}
  async resolve({ name, email }: { name: string; email: string }) {
    let account = await this.repository.account.findByIdentity(
      authPattern.appsScript,
      email,
    );
    if (!account) {
      try {
        await this.register({ name, email });
      } catch (error) {
        // A concurrent registration may already have created this identity.
        account = await this.repository.account.findByIdentity(
          authPattern.appsScript,
          email,
        );
        if (!account) {
          throw new StaffingError(
            "EMPLOYEE_ACCOUNT_REGISTRATION_FAILED",
            "Google アカウントの登録に失敗しました。入力内容を確認して再試行してください。",
            { cause: error },
          );
        }
      }
      account ??= await this.repository.account.findByIdentity(
        authPattern.appsScript,
        email,
      );
    }

    const user = account && (await this.repository.user.find(account.userId));
    const verified = user?.accounts.some(
      ({ id, userId, identity }) =>
        id === account?.id &&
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
}
