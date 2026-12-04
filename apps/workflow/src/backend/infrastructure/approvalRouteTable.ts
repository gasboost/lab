import { defineTable } from "@gasboost/table";
import { z } from "zod";

export const approvalRouteTable = defineTable({
  name: "approvalRoutes",
  primaryKey: "formId",
  schema: z.object({
    formId: z.uuid(),
    revision: z.uuid(),
    status: z.enum(["draft", "published", "retired"]),
    draft: z.string(),
    published: z.string().nullable(),
  }),
});
