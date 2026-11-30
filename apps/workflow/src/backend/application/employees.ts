import {
  Employee,
  type EmployeeAssignment,
  type EmployeeDetails,
} from "../domain/Employee";
import type { OrganizationRepository } from "./organizations";
import type { PositionRepository } from "./positions";
import {
  type ManagerReplacement,
  type Staffing,
  StaffingError,
  type Transaction,
} from "./Staffing";

export interface EmployeeAccounts {
  find(email: string): Promise<string | null>;
  provision(details: Pick<EmployeeDetails, "name" | "email">): Promise<string>;
}

export interface EmployeeRepository {
  find(criteria: { userId?: string }): Employee[];
  save(employee: Employee): void;
}

export class ListEmployees {
  constructor(
    private readonly employees: EmployeeRepository,
    private readonly organizations: OrganizationRepository,
    private readonly staffing: Staffing,
    private readonly transaction: Transaction,
  ) {}

  execute(actorId: string) {
    return this.transaction(actorId, () => ({
      employees: this.employees
        .find({})
        .map(
          ({
            userId,
            employeeNumber,
            name,
            email,
            organizationId,
            officeId,
            positionId,
            status,
          }) => ({
            userId,
            employeeNumber,
            name,
            email,
            organizationId,
            officeId,
            positionId,
            status,
          }),
        ),
      organizations: this.organizations
        .find({})
        .map(({ id, name, type, parentId, managerUserId, status }) => ({
          id,
          name,
          type,
          parentId,
          managerUserId,
          status,
        })),
      ...this.staffing.assignmentOptions(),
    }));
  }
}

export class CreateEmployee {
  constructor(
    private readonly employees: EmployeeRepository,
    private readonly organizations: OrganizationRepository,
    private readonly staffing: Staffing,
    private readonly accounts: EmployeeAccounts,
    private readonly transaction: Transaction,
  ) {}

  async execute(
    actorId: string,
    {
      employeeNumber,
      name,
      email,
      organizationId,
      officeId,
      positionId,
    }: EmployeeDetails & EmployeeAssignment,
  ) {
    let userId = await this.accounts.find(email);
    if (userId === null) {
      const [membership] = this.organizations.find({ id: organizationId });
      this.staffing.validateAssignment({ officeId, positionId }, membership);
      this.staffing.validateEmployeeNumber(employeeNumber);
      this.staffing.validatePresident([{ positionId, status: "active" }]);
      userId = await this.accounts.provision({ name, email });
    }
    const employee = new Employee(
      userId,
      { employeeNumber, name, email },
      { organizationId, officeId, positionId },
    );
    return this.transaction(actorId, () => {
      const [membership] = this.organizations.find({ id: organizationId });
      this.staffing.validateNewEmployee(employee);
      this.staffing.validateAssignment(employee, membership);
      this.staffing.validatePresident([employee]);
      this.employees.save(employee);
      return { userId };
    });
  }
}

export class UpdateEmployee {
  constructor(
    private readonly employees: EmployeeRepository,
    private readonly staffing: Staffing,
    private readonly transaction: Transaction,
  ) {}

  execute(
    actorId: string,
    {
      userId,
      name,
      employeeNumber,
    }: { userId: string; name: string; employeeNumber: string },
  ) {
    return this.transaction(actorId, () => {
      const [employee] = this.employees.find({ userId });
      if (!employee)
        throw new StaffingError(
          "EMPLOYEE_NOT_FOUND",
          "社員が見つかりませんでした。",
        );
      this.staffing.validateEmployeeNumber(employeeNumber, userId);
      employee.update({ name, employeeNumber });
      this.employees.save(employee);
      return null;
    });
  }
}

export class TransferEmployee {
  constructor(
    private readonly employees: EmployeeRepository,
    private readonly organizations: OrganizationRepository,
    private readonly staffing: Staffing,
    private readonly transaction: Transaction,
  ) {}

  execute(
    actorId: string,
    {
      userId,
      assignment,
      replacements,
    }: {
      userId: string;
      assignment: EmployeeAssignment;
      replacements: ManagerReplacement[];
    },
  ) {
    return this.transaction(actorId, () => {
      const [employee] = this.employees.find({ userId });
      if (employee?.status !== "active")
        throw new StaffingError(
          "INACTIVE_EMPLOYEE",
          "在籍社員を選んでください。",
        );
      const [membership] = this.organizations.find({
        id: assignment.organizationId,
      });
      employee.transfer(assignment);
      this.staffing.validateAssignment(employee, membership);
      this.staffing.validatePresident([employee]);
      this.staffing.reconcileManagers(employee, membership, replacements);
      this.employees.save(employee);
      return null;
    });
  }
}

export class RetireEmployee {
  constructor(
    private readonly employees: EmployeeRepository,
    private readonly staffing: Staffing,
    private readonly transaction: Transaction,
  ) {}

  execute(
    actorId: string,
    {
      userId,
      replacements,
    }: { userId: string; replacements: ManagerReplacement[] },
  ) {
    return this.transaction(actorId, () => {
      const [employee] = this.employees.find({ userId });
      if (!employee)
        throw new StaffingError(
          "EMPLOYEE_NOT_FOUND",
          "社員が見つかりませんでした。",
        );
      employee.retire();
      this.staffing.validatePresident([employee]);
      this.staffing.reconcileManagers(employee, undefined, replacements);
      this.employees.save(employee);
      return null;
    });
  }
}

export class TransferPresidentPosition {
  constructor(
    private readonly employees: EmployeeRepository,
    private readonly organizations: OrganizationRepository,
    private readonly staffing: Staffing,
    private readonly positions: PositionRepository,
    private readonly transaction: Transaction,
  ) {}

  execute(
    actorId: string,
    {
      outgoingUserId,
      incomingUserId,
      outgoingPositionId,
    }: {
      outgoingUserId: string;
      incomingUserId: string;
      outgoingPositionId: string;
    },
  ) {
    return this.transaction(actorId, () => {
      const [outgoing] = this.employees.find({ userId: outgoingUserId });
      const [incoming] = this.employees.find({ userId: incomingUserId });
      const [president] = outgoing
        ? this.positions.find({ id: outgoing.positionId })
        : [];
      if (
        outgoing?.status !== "active" ||
        incoming?.status !== "active" ||
        outgoingUserId === incomingUserId ||
        !president?.isActivePresident
      ) {
        throw new StaffingError(
          "PRESIDENT_ASSIGNMENT",
          "現在の社長と、後任の在籍社員を選んでください。",
        );
      }
      outgoing.transfer({ positionId: outgoingPositionId });
      incoming.transfer({ positionId: president.id });
      for (const employee of [outgoing, incoming]) {
        const [membership] = this.organizations.find({
          id: employee.organizationId,
        });
        this.staffing.validateAssignment(employee, membership);
      }
      this.staffing.validatePresident([outgoing, incoming]);
      this.employees.save(outgoing);
      this.employees.save(incoming);
      return null;
    });
  }
}
