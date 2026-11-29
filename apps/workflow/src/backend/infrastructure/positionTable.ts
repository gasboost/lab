import { defineTable } from "@gasboost/table";
import { z } from "zod";

export const positionTable = defineTable({
  name: "positions",
  primaryKey: "id",
  schema: z.object({
    id: z.uuid(),
    name: z.string().min(1),
    isPresident: z.boolean(),
    status: z.enum(["active", "retired"]),
  }),
});
