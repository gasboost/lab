import { z } from "zod";

export const formName = z
  .string()
  .trim()
  .min(1, "フォーム名を入力してください。");
export const fieldTypes = [
  "text",
  "textarea",
  "integer",
  "number",
  "date",
  "time",
  "datetime",
  "select",
  "boolean",
  "file",
  "calculation",
  "repeat",
  "employee",
  "organization",
  "office",
  "position",
] as const;
export const fieldType = z.enum(fieldTypes);
export type FieldType = z.infer<typeof fieldType>;

export const referenceTypes = [
  "employee",
  "organization",
  "office",
  "position",
] as const;

const nonnegativeInteger = z.number().int().nonnegative();
export const fieldValue = z.union([z.string(), z.number(), z.boolean()]);
const fieldReferenceId = z.union([z.uuid(), z.literal("")]);
const comparisonOperator = z.enum(["eq", "ne", "lt", "lte", "gt", "gte"]);

const fieldSettings = z.strictObject({
  id: z.uuid(),
  label: z.string().trim().min(1, "項目名を入力してください。"),
  description: z.string(),
  required: z.boolean(),
  initial: fieldValue.optional(),
  minLength: nonnegativeInteger.optional(),
  maxLength: nonnegativeInteger.optional(),
  minNumber: z.number().optional(),
  maxNumber: z.number().optional(),
  decimalPlaces: nonnegativeInteger.optional(),
  minTemporal: z.string().optional(),
  maxTemporal: z.string().optional(),
  minDays: z.number().int().optional(),
  maxDays: z.number().int().optional(),
  reference: z
    .discriminatedUnion("scope", [
      z.strictObject({
        scope: z.enum(["all", "sameOffice", "sameOrganization", "own"]),
      }),
      z.strictObject({
        scope: z.literal("position"),
        positionId: fieldReferenceId,
      }),
    ])
    .optional(),
  formula: z
    .discriminatedUnion("operation", [
      z.strictObject({
        operation: z.literal("multiply"),
        leftId: fieldReferenceId,
        rightId: fieldReferenceId,
      }),
      z.strictObject({
        operation: z.literal("sum"),
        repeatId: fieldReferenceId,
        childId: fieldReferenceId,
      }),
    ])
    .optional(),
  options: z.array(z.string().trim().min(1)).optional(),
  formats: z.array(z.string().trim().min(1)).optional(),
  maxBytes: z.number().int().positive().optional(),
  minCount: nonnegativeInteger.optional(),
  maxCount: nonnegativeInteger.optional(),
  compare: z
    .strictObject({
      fieldId: fieldReferenceId,
      operator: comparisonOperator,
    })
    .optional(),
  requiredWhen: z
    .strictObject({
      fieldId: fieldReferenceId,
      equals: fieldValue,
    })
    .optional(),
});

export const childField = fieldSettings.extend({
  type: fieldType.exclude(["repeat"]),
});
export const formField = z.union([
  childField,
  fieldSettings.extend({
    type: z.literal("repeat"),
    children: z.array(childField),
  }),
]);
export type ChildField = z.infer<typeof childField>;
export type FormField = z.infer<typeof formField>;
export const audienceCondition = z.strictObject({
  kind: z.enum(referenceTypes),
  id: z.uuid(),
});
export const audience = z.strictObject({
  join: z.enum(["and", "or"]),
  conditions: z.array(audienceCondition),
});
export type Audience = z.infer<typeof audience>;

export const requestFormDefinition = z.strictObject({
  name: formName,
  description: z.string().optional(),
  audience: audience.optional(),
  proxy: z
    .strictObject({ enabled: z.boolean(), audience: audience.optional() })
    .optional(),
  fields: z.array(formField),
});
export type RequestFormDefinition = z.infer<typeof requestFormDefinition>;
export type FieldValue = z.infer<typeof fieldValue>;
export type RequestFormStatus = "draft" | "published" | "retired";
