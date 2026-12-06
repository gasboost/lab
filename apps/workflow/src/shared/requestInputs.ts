import { z } from "zod";
import {
  type FieldType,
  type FormField,
  fieldValue,
  referenceTypes,
} from "./requestForm";
import { matchesValueType, valueCategory } from "./requestFormRules";
import { evaluated, type RepeatRows, type Values } from "./requestFormValues";
import { type InputContext, validateField } from "./requestValidation";

const fileIds = z.array(z.string().min(1));
const scalarInputs = z.record(z.uuid(), z.union([fieldValue, fileIds]));
export const requestInputs = z.strictObject({
  values: scalarInputs,
  rows: z.record(
    z.uuid(),
    z.array(z.strictObject({ id: z.uuid(), values: scalarInputs })),
  ),
});
export type RequestInputs = z.infer<typeof requestInputs>;
export const attachment = z.strictObject({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  size: z.number().nonnegative(),
  uploadedAt: z.string(),
  uploadedBy: z.uuid(),
});
export type Attachment = z.infer<typeof attachment>;

export function attachmentIds(input: RequestInputs) {
  return [
    ...Object.values(input.values),
    ...Object.values(input.rows).flatMap((rows) =>
      rows.flatMap(({ values }) => Object.values(values)),
    ),
  ].flatMap((value) => (Array.isArray(value) ? value : []));
}

export function prepareInputs(
  fields: FormField[],
  input: RequestInputs,
  findAttachment: (id: string) => Attachment | undefined,
  context: InputContext,
  mode: "carry" | "draft" | "submit",
  previousTypes?: Readonly<Record<string, FieldType>>,
) {
  const errors: string[] = [];
  const used = new Set<string>();
  const submitting = mode === "submit";
  const strict = mode !== "carry";
  const collect = (
    group: FormField[],
    values: RequestInputs["values"],
    prefix: string,
  ) => {
    const kept: RequestInputs["values"] = {};
    if (strict) {
      const known = new Set(group.map(({ id }) => id));
      for (const id of Object.keys(values)) {
        if (!known.has(id))
          errors.push(`${prefix}未定義の入力項目です（${id}）。`);
      }
    }
    const usable: Values = {};
    for (const field of group) {
      const value = values[field.id];
      const previous = previousTypes?.[field.id];
      if (
        previous &&
        previous !== field.type &&
        valueCategory(previous) !== valueCategory(field.type)
      )
        continue;
      if (
        value === undefined ||
        field.type === "calculation" ||
        field.type === "repeat"
      )
        continue;
      if (field.type === "file" && Array.isArray(value)) {
        const files = value.flatMap((id) => {
          const file = findAttachment(id);
          if (file && !used.has(id)) {
            used.add(id);
            return [file];
          }
          if (strict)
            errors.push(
              `${prefix}${field.label}：添付ファイルを確認してください。`,
            );
          return [];
        });
        kept[field.id] = files.map(({ id }) => id);
        usable[field.id] = files;
      } else if (
        !Array.isArray(value) &&
        ((field.type === "select" &&
          mode === "draft" &&
          typeof value === "string") ||
          matchesValueType(field, value)) &&
        (mode !== "carry" ||
          !referenceTypes.some((type) => type === field.type) ||
          context.options[field.id]?.some(({ id }) => id === value))
      ) {
        kept[field.id] = value;
        usable[field.id] = value;
      } else if (strict) {
        errors.push(
          `${prefix}${field.label}：入力値の形式を確認してください。`,
        );
      }
    }
    return { kept, usable };
  };
  if (strict) {
    const known = new Set(fields.map(({ id }) => id));
    for (const id of Object.keys(input.rows)) {
      if (!known.has(id)) errors.push(`未定義の繰り返し項目です（${id}）。`);
    }
    for (const field of fields) {
      if (
        (field.type === "repeat" && input.values[field.id] !== undefined) ||
        (field.type !== "repeat" && input.rows[field.id] !== undefined)
      ) {
        errors.push(`${field.label}：明細の構造を確認してください。`);
      }
    }
  }
  const root = collect(fields, input.values, "");
  const rows: RequestInputs["rows"] = {};
  const details: Record<string, RepeatRows> = {};
  const names: Record<string, Record<string, string>> = {};
  const validate = (
    group: FormField[],
    values: Values,
    stored: RequestInputs["values"],
    prefix: string,
  ) => {
    if (!submitting) return;
    for (const field of group) {
      const error = validateField(
        field,
        values,
        context,
        details[field.id]?.nextIndex,
      );
      if (error) errors.push(`${prefix}${field.label}：${error}`);
      const value = values[field.id];
      if (
        field.type === "calculation" &&
        typeof value === "number" &&
        Number.isFinite(value)
      )
        stored[field.id] = value;
      if (
        typeof value === "string" &&
        referenceTypes.some((type) => type === field.type)
      ) {
        const name = context.options[field.id]?.find(
          ({ id }) => id === value,
        )?.name;
        if (name !== undefined) {
          names[field.id] ??= {};
          names[field.id][value] = name;
        }
      }
    }
  };
  const rowIds = new Set<string>();
  for (const field of fields) {
    if (
      field.type !== "repeat" ||
      (previousTypes?.[field.id] && previousTypes[field.id] !== "repeat")
    )
      continue;
    const entered = input.rows[field.id] ?? [];
    const edited: Record<string, Values> = {};
    let rowIndex = 0;
    rows[field.id] = entered.flatMap(({ id, values }, index) => {
      if (rowIds.has(id)) {
        if (strict) errors.push(`${field.label}：明細IDが重複しています。`);
        return [];
      }
      rowIds.add(id);
      const prefix = `${field.label} / ${index + 1}行目 / `;
      const child = collect(field.children, values, prefix);
      edited[rowIndex++] = child.usable;
      validate(
        field.children,
        evaluated(field.children, child.usable),
        child.kept,
        prefix,
      );
      return [{ id, values: child.kept }];
    });
    details[field.id] = {
      nextIndex: rows[field.id].length,
      edited,
      removed: [],
      initialValues: {},
    };
  }
  const resolved = evaluated(fields, root.usable, details);
  validate(fields, resolved, root.kept, "");
  return {
    input: { values: root.kept, rows },
    errors,
    values: root.usable,
    resolved,
    details,
    names,
  };
}
