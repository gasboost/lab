import type { Employee, EmployeeAssignment } from "../domain/Employee";
import type { Organization, OrganizationType } from "../domain/Organization";
import type { EmployeeRepository } from "./employees";
import type { OfficeRepository } from "./offices";
import type { OrganizationRepository } from "./organizations";
import type { PositionRepository } from "./positions";

export class StaffingError extends Error {
  constructor(
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export type ManagerReplacement = {
  organizationId: string;
  managerUserId: string;
};
export type Transaction = <T>(
  actorId: string | undefined,
  operation: () => T,
) => T;

export class Staffing {
  constructor(
    private readonly organizations: OrganizationRepository,
    private readonly employees: EmployeeRepository,
    private readonly offices: OfficeRepository,
    private readonly positions: PositionRepository,
  ) {}

  assignmentOptions() {
    return {
      offices: this.offices
        .find({})
        .map(({ id, name, status }) => ({ id, name, status })),
      positions: this.positions
        .find({})
        .map(({ id, name, status, isPresident }) => ({
          id,
          name,
          status,
          isPresident,
        })),
    };
  }

  validateEmployeeNumber(employeeNumber: string, userId?: string) {
    if (
      this.employees
        .find({})
        .some(
          (existing) =>
            existing.userId !== userId &&
            existing.employeeNumber === employeeNumber,
        )
    ) {
      throw new StaffingError(
        "EMPLOYEE_NUMBER_EXISTS",
        "社員番号はすでに登録されています。",
      );
    }
  }

  validateManager(
    organization: Organization,
    manager: Employee | undefined,
    membership: Organization | undefined,
  ) {
    if (
      manager?.status !== "active" ||
      membership?.status !== "active" ||
      !organization.includes(membership)
    ) {
      throw new StaffingError(
        "INELIGIBLE_MANAGER",
        "責任者には対象組織の所属条件を満たす在籍社員を指定してください。",
      );
    }
  }

  validateOrganizationParent(type: OrganizationType, parentId: string | null) {
    const [parent] = parentId ? this.organizations.find({ id: parentId }) : [];
    if (
      type === "department"
        ? parentId !== null
        : parent?.type !== "department" || parent.status !== "active"
    ) {
      throw new StaffingError(
        "INVALID_ORGANIZATION_PARENT",
        "部には親を指定できません。課には有効な部を指定してください。",
      );
    }
  }

  validateAssignment(
    assignment: Pick<EmployeeAssignment, "officeId" | "positionId">,
    membership: Organization | undefined,
  ) {
    if (membership?.status !== "active") {
      throw new StaffingError(
        "INACTIVE_ASSIGNMENT",
        "有効な所属組織を選んでください。",
      );
    }
    this.validateOfficeAndPosition(assignment);
  }

  validateOfficeAndPosition({
    officeId,
    positionId,
  }: Pick<EmployeeAssignment, "officeId" | "positionId">) {
    const [office] = this.offices.find({ id: officeId });
    const [position] = this.positions.find({ id: positionId });
    if (office?.status !== "active" || position?.status !== "active") {
      throw new StaffingError(
        "INACTIVE_ASSIGNMENT",
        "有効な拠点・役職を選んでください。",
      );
    }
  }

  validateNewEmployee(employee: Employee) {
    if (this.employees.find({ userId: employee.userId }).length) {
      throw new StaffingError(
        "USER_ALREADY_LINKED",
        "この認証アカウントは社員に関連付け済みです。",
      );
    }
    this.validateEmployeeNumber(employee.employeeNumber, employee.userId);
  }

  reconcileManagers(
    employee: Employee,
    membership: Organization | undefined,
    replacements: ManagerReplacement[],
    retiringOrganizationId?: string,
  ) {
    const managed = this.organizations
      .find({})
      .filter(
        (organization) =>
          organization.status === "active" &&
          organization.managerUserId === employee.userId &&
          organization.id !== retiringOrganizationId,
      );
    const successorByOrganization = new Map(
      replacements.map(({ organizationId, managerUserId }) => [
        organizationId,
        managerUserId,
      ]),
    );
    if (
      successorByOrganization.size !== replacements.length ||
      replacements.some(
        ({ organizationId }) =>
          !managed.some(({ id }) => id === organizationId),
      )
    ) {
      throw new StaffingError(
        "INVALID_REPLACEMENT",
        "後任を指定できるのは、現在責任者を務めている組織です。",
      );
    }
    for (const organization of managed) {
      const successor = successorByOrganization.get(organization.id);
      if (!successor || successor === employee.userId) {
        this.validateManager(organization, employee, membership);
        continue;
      }
      const [manager] = this.employees.find({ userId: successor });
      const [managerMembership] = manager
        ? this.organizations.find({ id: manager.organizationId })
        : [];
      this.validateManager(organization, manager, managerMembership);
      organization.changeManager(successor);
      this.organizations.save(organization);
    }
  }

  validatePresident(
    changes: (Pick<Employee, "positionId" | "status"> & { userId?: string })[],
  ) {
    const presidentPositionIds = new Set(
      this.positions
        .find({})
        .filter(({ isPresident }) => isPresident)
        .map(({ id }) => id),
    );
    const employees = this.employees.find({});
    const wasPresident = (employee: Pick<Employee, "status" | "positionId">) =>
      employee.status === "active" &&
      presidentPositionIds.has(employee.positionId);
    const current = employees.filter(wasPresident).length;
    const remaining = employees.filter(
      (employee) => !changes.some(({ userId }) => userId === employee.userId),
    );
    const next = [...remaining, ...changes].filter(wasPresident).length;
    if (next > 1 || (current > 0 && next === 0)) {
      throw new StaffingError(
        "PRESIDENT_ASSIGNMENT",
        "社長相当の役職は在籍社員1名に割り当ててください。交代は同時に行ってください。",
      );
    }
  }
}
