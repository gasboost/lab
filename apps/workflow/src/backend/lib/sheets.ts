import { SheetGateway, SheetTable } from "@gasboost/sheetorm";
import type { KeyedTableDefinition } from "@gasboost/table";
import { tables } from "../../shared/tables";

function resolveSpreadsheetId(): string {
  const configured = PropertiesService.getScriptProperties().getProperty(
    "GASBOOST_SPREADSHEET_ID",
  );
  const id = configured || SpreadsheetApp.getActive()?.getId();
  if (!id) throw new Error("Set GASBOOST_SPREADSHEET_ID in Script Properties.");
  return id;
}
export const spreadsheetId = resolveSpreadsheetId();

type AppSheetTable<T> =
  T extends KeyedTableDefinition<infer Name, infer Schema>
    ? SheetTable<Name, Schema>
    : never;

// Preserve each table name's schema after mapping over the heterogeneous definitions.
export const sheetTables = tables.map(
  (table) =>
    new SheetTable<typeof table.name, typeof table.schema>({
      ...table,
      dbId: spreadsheetId,
    }),
) as AppSheetTable<(typeof tables)[number]>[];

// biome-ignore lint/style/noNonNullAssertion: Sheets API is enabled in appsscript.json.
export const sheetGateway = new SheetGateway(Sheets!);
