import type { OrganizationRepository } from "../application/organizations";
import { Organization } from "../domain/Organization";
import type { DB } from "../lib/db";
import { organizationTable } from "./organizationTable";

export class SheetOrganizationRepository implements OrganizationRepository {
  constructor(private readonly db: DB) {}

  find({ id }: { id?: string }): Organization[] {
    const query = this.db.query(organizationTable.name);
    if (id !== undefined) query.and("id", "=", [id]);
    return this.db.find(query).map((record) => {
      const { id, name, type, parentId, managerUserId, status } =
        organizationTable.schema.parse(record);
      return new Organization(
        id,
        name,
        type,
        parentId || null,
        managerUserId,
        status,
      );
    });
  }

  save({ id, name, type, parentId, managerUserId, status }: Organization) {
    this.db
      .table(organizationTable.name)
      .upsert([
        { id, name, type, parentId: parentId ?? "", managerUserId, status },
      ]);
  }
}
