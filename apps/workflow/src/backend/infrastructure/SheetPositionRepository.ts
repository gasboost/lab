import type { PositionRepository } from "../application/positions";
import { Position } from "../domain/Position";
import type { DB } from "../lib/db";
import { positionTable } from "./positionTable";

export class SheetPositionRepository implements PositionRepository {
  constructor(private readonly db: DB) {}

  find({ id }: { id?: string }): Position[] {
    const query = this.db.query(positionTable.name);
    if (id !== undefined) query.and("id", "=", [id]);

    return this.db.find(query).map((record) => {
      const { id, name, isPresident, status } =
        positionTable.schema.parse(record);
      return new Position(id, name, isPresident, status);
    });
  }

  save({ id, name, isPresident, status }: Position): void {
    this.db
      .table(positionTable.name)
      .upsert([{ id, name, isPresident, status }]);
  }
}
