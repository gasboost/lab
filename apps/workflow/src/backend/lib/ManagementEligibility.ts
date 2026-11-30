import { AUTH_ERROR_CODES, AuthError } from "@gasboost/auth/errors";
import { bootstrapAdministratorRole } from "../../shared/policy";
import type { EmployeeRepository } from "../application/employees";

export const bootstrapAdministratorIdProperty =
  "WORKFLOW_BOOTSTRAP_ADMIN_USER_ID";

export class ManagementEligibility {
  constructor(
    private readonly employees: EmployeeRepository,
    private readonly findRoles: (userId: string) => Promise<readonly string[]>,
    private readonly findLegacyAdministratorIds: () => string[],
  ) {}

  async resolve(userId: string) {
    const [employee] = this.employees.find({ userId });
    if (employee?.status === "active") return employee.id;
    if (!employee) {
      const administratorId =
        PropertiesService.getScriptProperties().getProperty(
          bootstrapAdministratorIdProperty,
        );
      if (administratorId === null) {
        // Older installations only have Bootstrap's reserved role assignment.
        const ids = new Set(this.findLegacyAdministratorIds());
        if (ids.size === 1 && ids.has(userId)) return null;
      } else if (
        administratorId === userId &&
        (await this.findRoles(userId)).includes(bootstrapAdministratorRole)
      ) {
        return null;
      }
    }
    throw new AuthError({
      code: AUTH_ERROR_CODES.FORBIDDEN,
      message: "このアカウントでは業務アプリを利用できません。",
    });
  }
}
