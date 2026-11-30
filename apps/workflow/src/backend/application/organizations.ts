import { Employee, type EmployeeDetails } from "../domain/Employee";
import { Organization, type OrganizationType } from "../domain/Organization";
import type { EmployeeAccounts, EmployeeRepository } from "./employees";
import {
  type ManagerReplacement,
  type Staffing,
  StaffingError,
  type Transaction,
} from "./Staffing";

export interface OrganizationRepository {
  find(criteria: { id?: string }): Organization[];
  save(organization: Organization): void;
}

export type NewEmployee = EmployeeDetails & {
  officeId: string;
  positionId: string;
};
export type NewManager =
  | { kind: "new"; employee: NewEmployee }
  | {
      kind: "existing";
      userId: string;
      replacements: ManagerReplacement[];
    };

export class ListOrganizations {
  constructor(
    private readonly organizations: OrganizationRepository,
    private readonly employees: EmployeeRepository,
    private readonly staffing: Staffing,
    private readonly transaction: Transaction,
  ) {}

  execute(actorId: string) {
    return this.transaction(actorId, () => {
      const employees = this.employees
        .find({})
        .map(({ userId, name, organizationId, status }) => ({
          userId,
          name,
          organizationId,
          status,
        }));
      const names = new Map(
        employees.map(({ userId, name }) => [userId, name]),
      );
      const organizations = this.organizations
        .find({})
        .map(({ id, name, type, parentId, managerUserId, status }) => ({
          id,
          name,
          type,
          parentId,
          managerUserId,
          status,
          managerName: names.get(managerUserId) ?? null,
        }));
      return { organizations, employees, ...this.staffing.assignmentOptions() };
    });
  }
}

export class CreateOrganization {
  constructor(
    private readonly organizations: OrganizationRepository,
    private readonly employees: EmployeeRepository,
    private readonly staffing: Staffing,
    private readonly accounts: EmployeeAccounts,
    private readonly newId: () => string,
    private readonly transaction: Transaction,
  ) {}

  async execute(
    actorId: string,
    {
      name,
      type,
      parentId,
      manager,
    }: {
      name: string;
      type: OrganizationType;
      parentId: string | null;
      manager: NewManager;
    },
  ) {
    let managerUserId: string | null = null;
    if (manager.kind === "new") {
      managerUserId = await this.accounts.find(manager.employee.email);
      if (managerUserId === null) {
        this.staffing.validateOrganizationParent(type, parentId);
        this.staffing.validateOfficeAndPosition(manager.employee);
        this.staffing.validateEmployeeNumber(manager.employee.employeeNumber);
        this.staffing.validatePresident([
          { positionId: manager.employee.positionId, status: "active" },
        ]);
        managerUserId = await this.accounts.provision(manager.employee);
      }
    }
    return this.transaction(actorId, () => {
      this.staffing.validateOrganizationParent(type, parentId);
      const id = this.newId();
      if (manager.kind === "new") {
        if (!managerUserId)
          throw new StaffingError(
            "EMPLOYEE_ACCOUNT_NOT_VERIFIED",
            "指定した Google アカウントを確認できませんでした。",
          );
        const {
          employeeNumber,
          name: employeeName,
          email,
          officeId,
          positionId,
        } = manager.employee;
        const employee = new Employee(
          managerUserId,
          { employeeNumber, name: employeeName, email },
          { organizationId: id, officeId, positionId },
        );
        const organization = new Organization(
          id,
          name,
          type,
          parentId,
          employee.userId,
        );
        this.staffing.validateNewEmployee(employee);
        this.staffing.validateAssignment(employee, organization);
        this.staffing.validateManager(organization, employee, organization);
        this.staffing.validatePresident([employee]);
        this.employees.save(employee);
        this.organizations.save(organization);
        return { id };
      }

      const [employee] = this.employees.find({ userId: manager.userId });
      if (employee?.status !== "active") {
        throw new StaffingError(
          "INELIGIBLE_MANAGER",
          "責任者には在籍社員を指定してください。",
        );
      }
      const organization = new Organization(
        id,
        name,
        type,
        parentId,
        employee.userId,
      );
      employee.transfer({ organizationId: id });
      this.staffing.validateAssignment(employee, organization);
      this.staffing.validateManager(organization, employee, organization);
      this.staffing.reconcileManagers(
        employee,
        organization,
        manager.replacements,
      );
      this.employees.save(employee);
      this.organizations.save(organization);
      return { id };
    });
  }
}

export class RenameOrganization {
  constructor(
    private readonly organizations: OrganizationRepository,
    private readonly transaction: Transaction,
  ) {}

  execute(actorId: string, { id, name }: { id: string; name: string }) {
    return this.transaction(actorId, () => {
      const [organization] = this.organizations.find({ id });
      if (!organization)
        throw new StaffingError(
          "ORGANIZATION_NOT_FOUND",
          "組織が見つかりませんでした。",
        );
      organization.rename(name);
      this.organizations.save(organization);
      return null;
    });
  }
}

export class ChangeOrganizationManager {
  constructor(
    private readonly organizations: OrganizationRepository,
    private readonly employees: EmployeeRepository,
    private readonly staffing: Staffing,
    private readonly transaction: Transaction,
  ) {}

  execute(
    actorId: string,
    { id, managerUserId }: { id: string; managerUserId: string },
  ) {
    return this.transaction(actorId, () => {
      const [organization] = this.organizations.find({ id });
      if (organization?.status !== "active")
        throw new StaffingError(
          "INACTIVE_ORGANIZATION",
          "有効な組織を選んでください。",
        );
      const [manager] = this.employees.find({ userId: managerUserId });
      const [membership] = manager
        ? this.organizations.find({ id: manager.organizationId })
        : [];
      this.staffing.validateManager(organization, manager, membership);
      organization.changeManager(managerUserId);
      this.organizations.save(organization);
      return null;
    });
  }
}

type ManagerDeparture = {
  userId: string;
  replacements: ManagerReplacement[];
} & ({ kind: "transfer"; organizationId: string } | { kind: "retire" });

export class RetireOrganization {
  constructor(
    private readonly organizations: OrganizationRepository,
    private readonly employees: EmployeeRepository,
    private readonly staffing: Staffing,
    private readonly transaction: Transaction,
  ) {}

  execute(
    actorId: string,
    {
      id,
      managerDeparture,
    }: { id: string; managerDeparture?: ManagerDeparture },
  ) {
    return this.transaction(actorId, () => {
      const [organization] = this.organizations.find({ id });
      if (!organization)
        throw new StaffingError(
          "ORGANIZATION_NOT_FOUND",
          "組織が見つかりませんでした。",
        );
      if (organization.status === "retired" && !managerDeparture) return null;

      const activeMembers = this.employees
        .find({})
        .filter(
          ({ organizationId, status }) =>
            organizationId === id && status === "active",
        );
      const [lastMember] = activeMembers;
      const hasActiveSections = this.organizations
        .find({})
        .some(({ parentId, status }) => parentId === id && status === "active");
      if (
        hasActiveSections ||
        activeMembers.length > (managerDeparture ? 1 : 0)
      ) {
        throw new StaffingError(
          "ORGANIZATION_IN_USE",
          "在籍社員または有効な課がある組織は廃止できません。",
        );
      }

      if (managerDeparture) {
        if (
          organization.status !== "active" ||
          !lastMember ||
          lastMember.userId !== organization.managerUserId ||
          lastMember.userId !== managerDeparture.userId
        ) {
          throw new StaffingError(
            "INVALID_MANAGER_DEPARTURE",
            "最後の在籍社員が責任者の場合に、廃止と同時に異動または退職を登録できます。",
          );
        }
        const [membership] =
          managerDeparture.kind === "transfer"
            ? this.organizations.find({ id: managerDeparture.organizationId })
            : [];
        if (managerDeparture.kind === "transfer") {
          if (managerDeparture.organizationId === id) {
            throw new StaffingError(
              "INACTIVE_ASSIGNMENT",
              "廃止する組織とは別の組織を選んでください。",
            );
          }
          lastMember.transfer({
            organizationId: managerDeparture.organizationId,
          });
          this.staffing.validateAssignment(lastMember, membership);
        } else {
          lastMember.retire();
        }

        this.staffing.validatePresident([lastMember]);
        this.staffing.reconcileManagers(
          lastMember,
          membership,
          managerDeparture.replacements,
          id,
        );
        this.employees.save(lastMember);
      }
      organization.retire();
      this.organizations.save(organization);
      return null;
    });
  }
}
