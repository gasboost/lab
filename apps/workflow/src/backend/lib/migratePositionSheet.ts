import { positionTable } from "../infrastructure/positionTable";
import { db } from "./db";
import { sheetGateway, spreadsheetId } from "./sheets";

export const positionSchemaKey = `WORKFLOW_POSITIONS_SCHEMA_V1:${spreadsheetId}`;

// Bootstrap migrates new installations. Existing installations need only the new sheet
// before a business RPC can start a SheetORM transaction, which reads all tables.
export function migratePositionSheet() {
  const properties = PropertiesService.getScriptProperties();
  if (properties.getProperty(positionSchemaKey)) return;

  const positions = db.definition(positionTable.name);
  const release = positions.holdLock(
    CacheService.getScriptCache(),
    Utilities,
    LockService,
  );
  try {
    if (properties.getProperty(positionSchemaKey)) return;
    sheetGateway.setColumns(
      spreadsheetId,
      positions.name,
      positions.schema.keyof().options,
    );
    properties.setProperty(positionSchemaKey, "1");
  } finally {
    release();
  }
}
