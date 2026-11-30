export type EmployeeDetails = {
  employeeNumber: string;
  name: string;
  email: string;
};

export type EmployeeAssignment = {
  organizationId: string;
  officeId: string;
  positionId: string;
};

export class Employee {
  constructor(
    readonly id: string,
    readonly userId: string,
    private details: EmployeeDetails,
    private assignment: EmployeeAssignment,
    private currentStatus: "active" | "retired" = "active",
  ) {}

  get employeeNumber() {
    return this.details.employeeNumber;
  }
  get name() {
    return this.details.name;
  }
  get email() {
    return this.details.email;
  }
  get organizationId() {
    return this.assignment.organizationId;
  }
  get officeId() {
    return this.assignment.officeId;
  }
  get positionId() {
    return this.assignment.positionId;
  }
  get status() {
    return this.currentStatus;
  }

  update(details: Pick<EmployeeDetails, "employeeNumber" | "name">) {
    this.details = { ...this.details, ...details };
  }

  transfer(assignment: Partial<EmployeeAssignment>) {
    if (this.status !== "active")
      throw new Error("退職済みの社員は異動できません。");
    this.assignment = { ...this.assignment, ...assignment };
  }

  retire() {
    this.currentStatus = "retired";
  }
}
