import { defineTable } from "@gasboost/table";
import { z } from "zod";

export const requestFormTable = defineTable({
  name: "requestForms",
  primaryKey: "id",
  schema: z.object({
    id: z.uuid(),
    revision: z.uuid(),
    status: z.enum(["draft", "published", "retired"]),
    draft: z.string(),
    published: z.string().nullable(),
  }),
});
