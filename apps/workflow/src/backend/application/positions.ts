import { Position } from "../domain/Position";
import type { EmployeeRepository } from "./employees";
import { StaffingError, type Transaction } from "./Staffing";

export interface PositionRepository {
  find(criteria: { id?: string }): Position[];
  save(position: Position): void;
}

export class ListPositions {
  constructor(private readonly positions: PositionRepository) {}

  execute() {
    return this.positions.find({}).map(({ id, name, isPresident, status }) => ({
      id,
      name,
      isPresident,
      status,
    }));
  }
}

export class CreatePosition {
  constructor(
    private readonly positions: PositionRepository,
    private readonly newId: () => string,
    private readonly transaction: Transaction,
  ) {}

  execute(
    { name, isPresident }: { name: string; isPresident: boolean },
    actorId?: string,
  ) {
    return this.transaction(actorId, () => {
      if (
        isPresident &&
        this.positions.find({}).some((position) => position.isActivePresident)
      ) {
        return null;
      }

      const position = new Position(this.newId(), name, isPresident);
      this.positions.save(position);
      return { id: position.id };
    });
  }
}

export class RenamePosition {
  constructor(
    private readonly positions: PositionRepository,
    private readonly transaction: Transaction,
  ) {}

  execute({ id, name }: { id: string; name: string }, actorId?: string) {
    return this.transaction(actorId, () => {
      const [position] = this.positions.find({ id });
      if (!position) return false;

      position.rename(name);
      this.positions.save(position);
      return true;
    });
  }
}

export class RetirePosition {
  constructor(
    private readonly positions: PositionRepository,
    private readonly transaction: Transaction,
    private readonly employees: EmployeeRepository,
  ) {}

  execute({ id }: { id: string }, actorId?: string) {
    return this.transaction(actorId, () => {
      const [position] = this.positions.find({ id });
      if (!position) return false;

      if (
        this.employees
          .find({})
          .some(
            (employee) =>
              employee.status === "active" && employee.positionId === id,
          )
      ) {
        throw new StaffingError(
          "POSITION_IN_USE",
          "在籍社員が使用する役職は廃止できません。",
        );
      }
      position.retire();
      this.positions.save(position);
      return true;
    });
  }
}
