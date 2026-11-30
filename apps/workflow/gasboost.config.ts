import { defineGasboostConfig } from "@gasboost/config";

export default defineGasboostConfig({
  migration: { source: "src/shared/tables.ts", out: "migrations" },
  appsScript: { type: "webapp", rootDir: "./dist" },
});
