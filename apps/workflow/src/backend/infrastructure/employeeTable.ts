import { defineTable } from "@gasboost/table";
import { z } from "zod";

export const employeeTable = defineTable({
  name: "employees",
  primaryKey: "id",
  schema: z.object({
    id: z.uuid(),
    userId: z.uuid().meta({ unique: true }),
    employeeNumber: z.string().min(1).meta({ unique: true }),
    name: z.string().min(1),
    email: z.email(),
    organizationId: z.uuid(),
    officeId: z.uuid(),
    positionId: z.uuid(),
    status: z.enum(["active", "retired"]),
  }),
});
