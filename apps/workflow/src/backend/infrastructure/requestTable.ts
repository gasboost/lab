import { defineTable } from "@gasboost/table";
import { z } from "zod";
import type { requestPayloadCellCount } from "../../shared/requestStorage";

// A single row keeps the aggregate atomic, including snapshots larger than one Sheets cell.
export const requestPayloadColumns = [
  "payload01",
  "payload02",
  "payload03",
  "payload04",
  "payload05",
  "payload06",
  "payload07",
  "payload08",
  "payload09",
  "payload10",
  "payload11",
  "payload12",
  "payload13",
  "payload14",
  "payload15",
  "payload16",
  "payload17",
  "payload18",
  "payload19",
  "payload20",
  "payload21",
  "payload22",
  "payload23",
  "payload24",
] as const satisfies {
  length: typeof requestPayloadCellCount;
} & readonly string[];

export const requestTable = defineTable({
  name: "requests",
  primaryKey: "id",
  schema: z.object({
    id: z.uuid(),
    formId: z.uuid(),
    applicantId: z.uuid(),
    createdBy: z.uuid(),
    proxyCreatorId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
    ...(Object.fromEntries(
      requestPayloadColumns.map((name) => [name, z.string()]),
    ) as Record<(typeof requestPayloadColumns)[number], z.ZodString>),
  }),
});
