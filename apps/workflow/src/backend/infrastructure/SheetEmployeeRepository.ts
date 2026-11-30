import type { EmployeeRepository } from "../application/employees";
import { Employee } from "../domain/Employee";
import type { DB } from "../lib/db";
import { employeeTable } from "./employeeTable";

export class SheetEmployeeRepository implements EmployeeRepository {
  constructor(private readonly db: DB) {}

  find({ id, userId }: { id?: string; userId?: string }): Employee[] {
    const query = this.db.query(employeeTable.name);
    if (id !== undefined) query.and("id", "=", [id]);
    if (userId !== undefined) query.and("userId", "=", [userId]);
    return this.db.find(query).map((record) => {
      const {
        id,
        userId,
        employeeNumber,
        name,
        email,
        organizationId,
        officeId,
        positionId,
        status,
      } = employeeTable.schema.parse(record);
      return new Employee(
        id,
        userId,
        { employeeNumber, name, email },
        { organizationId, officeId, positionId },
        status,
      );
    });
  }

  save({
    id,
    userId,
    employeeNumber,
    name,
    email,
    organizationId,
    officeId,
    positionId,
    status,
  }: Employee) {
    this.db.table(employeeTable.name).upsert([
      {
        id,
        userId,
        employeeNumber,
        name,
        email,
        organizationId,
        officeId,
        positionId,
        status,
      },
    ]);
  }
}
