import { type FormField, referenceTypes } from "./requestForm";
import { compareValue, scalarError } from "./requestFormRules";
import type { FileMetadata, Values } from "./requestFormValues";

export type InputContext = {
  options: Record<string, { id: string; name: string }[]>;
  today: string;
};

export function optionsFor(field: FormField, context: InputContext) {
  if (field.type === "select") {
    return field.options?.map((option) => ({ id: option, name: option }));
  }
  if (referenceTypes.some((type) => type === field.type)) {
    return context.options[field.id] ?? [];
  }
}

export function initialValues(
  fields: FormField[],
  context: InputContext,
): Values {
  return Object.fromEntries(
    fields.flatMap((field) => {
      const initial = field.initial;
      const choices = optionsFor(field, context);
      return field.type === "repeat" ||
        initial === undefined ||
        (choices && !choices.some(({ id }) => id === initial))
        ? []
        : [[field.id, initial]];
    }),
  );
}

function acceptedFormat(file: FileMetadata, format: string) {
  const normalized = format.toLowerCase();
  if (normalized.startsWith("."))
    return file.name.toLowerCase().endsWith(normalized);
  if (normalized.endsWith("/*"))
    return file.type.toLowerCase().startsWith(normalized.slice(0, -1));
  return file.type.toLowerCase() === normalized;
}

export function required(field: FormField, values: Values) {
  const rule = field.requiredWhen;
  return (
    field.required || Boolean(rule && values[rule.fieldId] === rule.equals)
  );
}

export function validateField(
  field: FormField,
  values: Values,
  context: InputContext,
  count?: number,
) {
  const value = values[field.id];
  const needed = required(field, values);
  if (field.type === "repeat" || field.type === "file") {
    const files = Array.isArray(value) ? value : [];
    const length = count ?? files.length;
    if (length < Math.max(needed ? 1 : 0, field.minCount ?? 0))
      return "件数が最小件数に達していません。";
    if (length > (field.maxCount ?? Infinity))
      return "最大件数を超えています。";
    if (
      files.some(
        (file) =>
          field.formats?.length &&
          !field.formats.some((format) => acceptedFormat(file, format)),
      )
    )
      return "許可されていないファイル形式です。";
    if (
      field.maxBytes !== undefined &&
      files.some(({ size }) => size > (field.maxBytes ?? Infinity))
    )
      return "添付ファイルのサイズ上限を超えています。";
    return;
  }
  if (value === undefined || value === "")
    return needed ? "必須項目です。" : undefined;
  if (
    Array.isArray(value) ||
    (typeof value === "number" && !Number.isFinite(value))
  )
    return "数値が範囲外です。";
  const typeError = scalarError(field, value);
  if (typeError) return typeError;
  const options = optionsFor(field, context);
  if (options && !options.some(({ id }) => id === value))
    return "選択できる値を指定してください。";
  if (
    typeof value === "string" &&
    (field.minDays !== undefined || field.maxDays !== undefined)
  ) {
    const day =
      (Date.parse(value.slice(0, 10)) - Date.parse(context.today)) / 86_400_000;
    if (day < (field.minDays ?? -Infinity) || day > (field.maxDays ?? Infinity))
      return "当日を基準とした許容期間外です。";
  }
  if (field.compare) {
    const other = values[field.compare.fieldId];
    if (
      other !== undefined &&
      other !== "" &&
      !Array.isArray(other) &&
      !compareValue(value, field.compare.operator, other)
    )
      return "項目間の比較条件を満たしていません。";
  }
}
