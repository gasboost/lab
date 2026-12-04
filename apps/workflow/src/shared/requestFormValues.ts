import { z } from "zod";
import { type FormField, fieldValue } from "./requestForm";

const fileMetadata = z.object({
  name: z.string(),
  type: z.string(),
  size: z.number(),
});
const valuesSchema = z.record(
  z.string(),
  z.union([fieldValue, z.array(fileMetadata)]),
);
const rowIndex = z.number().int().nonnegative();
const repeatSchema = z.object({
  nextIndex: rowIndex,
  removed: z.array(rowIndex),
  edited: z.record(z.string(), valuesSchema),
  initialValues: valuesSchema,
});
export const previewSchema = z.object({
  values: valuesSchema,
  rows: z.record(z.string(), repeatSchema),
});
export type Values = z.infer<typeof valuesSchema>;
export type RepeatRows = z.infer<typeof repeatSchema>;

export function rowCount(rows: RepeatRows) {
  return rows.nextIndex - rows.removed.length;
}
export type FileMetadata = z.infer<typeof fileMetadata>;

function decimalParts(value: number) {
  const [mantissa = "0", exponent = "0"] = String(value).split(/e/i);
  const [integer = "0", fraction = ""] = mantissa.split(".");
  return {
    coefficient: BigInt(integer + fraction),
    scale: fraction.length - Number(exponent),
  };
}

function multiply(left: number, right: number) {
  if (!Number.isFinite(left) || !Number.isFinite(right)) return Infinity;
  const a = decimalParts(left);
  const b = decimalParts(right);
  return Number(`${a.coefficient * b.coefficient}e${-a.scale - b.scale}`);
}

function sum(values: { value: number; count: number }[]) {
  if (values.some(({ value }) => !Number.isFinite(value))) return Infinity;
  const parts = values.map(({ value, count }) => ({
    ...decimalParts(value),
    count,
  }));
  const scale = parts.reduce((max, part) => Math.max(max, part.scale), 0);
  const total = parts.reduce(
    (value, part) =>
      value +
      part.coefficient *
        BigInt(part.count) *
        BigInt(10) ** BigInt(scale - part.scale),
    BigInt(0),
  );
  return Number(`${total}e${-scale}`);
}

export function evaluated(
  fields: FormField[],
  values: Values,
  rows: Record<string, RepeatRows> = {},
): Values {
  const result = { ...values };
  const calculated = new Set<string>();
  const byId = new Map(fields.map((field) => [field.id, field]));
  function evaluate(id: string): Values[string] | undefined {
    const field = byId.get(id);
    if (field?.type !== "calculation" || calculated.has(id)) return result[id];
    delete result[id];
    if (!field.formula) return;
    const { formula } = field;
    let number: number | undefined;
    if (formula.operation === "multiply") {
      const left = evaluate(formula.leftId);
      const right = evaluate(formula.rightId);
      if (typeof left === "number" && typeof right === "number")
        number = multiply(left, right);
    } else {
      const repeat = byId.get(formula.repeatId);
      const details = rows[formula.repeatId];
      if (repeat?.type === "repeat" && details) {
        const edited = Object.values(details.edited);
        const uneditedCount = rowCount(details) - edited.length;
        const entries = edited.map((values) => ({ values, count: 1 }));
        if (uneditedCount > 0)
          entries.push({ values: details.initialValues, count: uneditedCount });
        const parts = entries.flatMap(({ values, count }) => {
          const amount = evaluated(repeat.children, values)[formula.childId];
          return typeof amount === "number" ? [{ value: amount, count }] : [];
        });
        number = sum(parts);
      }
    }
    if (number !== undefined) result[id] = number;
    calculated.add(id);
    return number;
  }
  for (const field of fields) evaluate(field.id);
  return result;
}
