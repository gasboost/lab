import { Office } from "../domain/Office";
import type { EmployeeRepository } from "./employees";
import { StaffingError, type Transaction } from "./Staffing";

export interface OfficeRepository {
  find(criteria: { id?: string }): Office[];
  save(office: Office): void;
}

export class ListOffices {
  constructor(private readonly offices: OfficeRepository) {}

  execute() {
    return this.offices.find({}).map(({ id, name, status }) => ({
      id,
      name,
      status,
    }));
  }
}

export class CreateOffice {
  constructor(
    private readonly offices: OfficeRepository,
    private readonly newId: () => string,
    private readonly transaction: Transaction,
  ) {}

  execute({ name }: { name: string }, actorId?: string) {
    return this.transaction(actorId, () => {
      const office = new Office(this.newId(), name);
      this.offices.save(office);
      return { id: office.id };
    });
  }
}

export class RenameOffice {
  constructor(
    private readonly offices: OfficeRepository,
    private readonly transaction: Transaction,
  ) {}

  execute({ id, name }: { id: string; name: string }, actorId?: string) {
    return this.transaction(actorId, () => {
      const [office] = this.offices.find({ id });
      if (!office) return false;

      office.rename(name);
      this.offices.save(office);
      return true;
    });
  }
}

export class RetireOffice {
  constructor(
    private readonly offices: OfficeRepository,
    private readonly transaction: Transaction,
    private readonly employees: EmployeeRepository,
  ) {}

  execute({ id }: { id: string }, actorId?: string) {
    return this.transaction(actorId, () => {
      const [office] = this.offices.find({ id });
      if (!office) return false;

      if (
        this.employees
          .find({})
          .some(
            (employee) =>
              employee.status === "active" && employee.officeId === id,
          )
      ) {
        throw new StaffingError(
          "OFFICE_IN_USE",
          "在籍社員が使用する拠点は廃止できません。",
        );
      }
      office.retire();
      this.offices.save(office);
      return true;
    });
  }
}
