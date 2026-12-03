import { SheetGateway, SheetTable } from "@gasboost/sheetorm";
import type { KeyedTableDefinition } from "@gasboost/table";
import type { ZodObject } from "zod";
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

// Definitions already validate their own keys. Widen the constructor input for the map
// so it does not require every table to share the same primary key.
export const createSheetTables = () =>
  tables.map(
    (table) =>
      new SheetTable<string, ZodObject>({
        ...table,
        dbId: spreadsheetId,
      }),
  ) as AppSheetTable<(typeof tables)[number]>[];

// biome-ignore lint/style/noNonNullAssertion: Sheets API is enabled in appsscript.json.
export const sheetGateway = new SheetGateway(Sheets!);
