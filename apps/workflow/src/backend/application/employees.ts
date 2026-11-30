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
  resolve(details: EmployeeDetails): Promise<string>;
}

export interface EmployeeRepository {
  find(criteria: { id?: string; userId?: string }): Employee[];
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
            id,
            employeeNumber,
            name,
            email,
            organizationId,
            officeId,
            positionId,
            status,
          }) => ({
            id,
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
        .map(({ id, name, type, parentId, managerId, status }) => ({
          id,
          name,
          type,
          parentId,
          managerId,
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
    private readonly newId: () => string,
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
    const userId = await this.accounts.resolve({ employeeNumber, name, email });
    return this.transaction(actorId, () => {
      const employee = new Employee(
        this.newId(),
        userId,
        { employeeNumber, name, email },
        { organizationId, officeId, positionId },
      );
      const [membership] = this.organizations.find({ id: organizationId });
      this.staffing.validateNewEmployee(employee);
      this.staffing.validateAssignment(employee, membership);
      this.staffing.validatePresident([employee]);
      this.employees.save(employee);
      return { id: employee.id };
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
      id,
      name,
      employeeNumber,
    }: { id: string; name: string; employeeNumber: string },
  ) {
    return this.transaction(actorId, () => {
      const [employee] = this.employees.find({ id });
      if (!employee)
        throw new StaffingError(
          "EMPLOYEE_NOT_FOUND",
          "社員が見つかりませんでした。",
        );
      this.staffing.validateEmployeeNumber(employeeNumber, id);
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
      id,
      assignment,
      replacements,
    }: {
      id: string;
      assignment: EmployeeAssignment;
      replacements: ManagerReplacement[];
    },
  ) {
    return this.transaction(actorId, () => {
      const [employee] = this.employees.find({ id });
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
    { id, replacements }: { id: string; replacements: ManagerReplacement[] },
  ) {
    return this.transaction(actorId, () => {
      const [employee] = this.employees.find({ id });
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
      outgoingId,
      incomingId,
      outgoingPositionId,
    }: { outgoingId: string; incomingId: string; outgoingPositionId: string },
  ) {
    return this.transaction(actorId, () => {
      const [outgoing] = this.employees.find({ id: outgoingId });
      const [incoming] = this.employees.find({ id: incomingId });
      const [president] = outgoing
        ? this.positions.find({ id: outgoing.positionId })
        : [];
      if (
        outgoing?.status !== "active" ||
        incoming?.status !== "active" ||
        outgoingId === incomingId ||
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
