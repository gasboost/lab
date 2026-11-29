import { Position } from "../domain/Position";

export interface PositionRepository {
  find(criteria: { id?: string }): Position[];
  save(position: Position): void;
}

type Transaction = <T>(operation: () => T) => T;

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

  execute({ name, isPresident }: { name: string; isPresident: boolean }) {
    return this.transaction(() => {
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

  execute({ id, name }: { id: string; name: string }) {
    return this.transaction(() => {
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
  ) {}

  execute({ id }: { id: string }) {
    return this.transaction(() => {
      const [position] = this.positions.find({ id });
      if (!position) return false;

      position.retire();
      this.positions.save(position);
      return true;
    });
  }
}
