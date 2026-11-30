import { defineTable } from "@gasboost/table";
import { z } from "zod";

export const organizationTable = defineTable({
  name: "organizations",
  primaryKey: "id",
  schema: z.object({
    id: z.uuid(),
    name: z.string().min(1),
    type: z.enum(["department", "section"]),
    parentId: z.union([z.uuid(), z.literal("")]),
    managerUserId: z.uuid(),
    status: z.enum(["active", "retired"]),
  }),
});
