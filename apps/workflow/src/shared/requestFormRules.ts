import { z } from "zod";
import type {
  FieldType,
  FieldValue,
  FormField,
  RequestFormDefinition,
} from "./requestForm";

export const fieldLabels: Record<FieldType, string> = {
  text: "一行テキスト",
  textarea: "複数行テキスト",
  integer: "整数",
  number: "数値",
  date: "日付",
  time: "時刻",
  datetime: "日時",
  select: "単一選択",
  boolean: "真偽値",
  file: "ファイル添付",
  calculation: "計算",
  repeat: "繰り返し",
  employee: "社員参照",
  organization: "組織参照",
  office: "拠点参照",
  position: "役職参照",
};

type EnumField = FormField["type"];
const textFields: readonly EnumField[] = ["text", "textarea"];
const referenceFields: readonly EnumField[] = [
  "employee",
  "organization",
  "office",
  "position",
];
const numericFields: readonly EnumField[] = [
  "integer",
  "number",
  "calculation",
];

export const constraintTypes = {
  minLength: textFields,
  maxLength: textFields,
  minNumber: numericFields,
  maxNumber: numericFields,
  decimalPlaces: ["number", "calculation"] as readonly EnumField[],
  minTemporal: ["date", "time", "datetime"] as readonly EnumField[],
  maxTemporal: ["date", "time", "datetime"] as readonly EnumField[],
  minDays: ["date", "datetime"] as readonly EnumField[],
  maxDays: ["date", "datetime"] as readonly EnumField[],
  options: ["select"] as readonly EnumField[],
  formats: ["file"] as readonly EnumField[],
  maxBytes: ["file"] as readonly EnumField[],
  minCount: ["file", "repeat"] as readonly EnumField[],
  maxCount: ["file", "repeat"] as readonly EnumField[],
  reference: referenceFields,
  formula: ["calculation"] as readonly EnumField[],
  initial: [
    ...textFields,
    "integer",
    "number",
    "date",
    "time",
    "datetime",
    "select",
    "boolean",
    "repeat",
    ...referenceFields,
  ] as readonly EnumField[],
};

export const numberConstraintLabels = {
  minLength: "最小文字数",
  maxLength: "最大文字数",
  minNumber: "最小値",
  maxNumber: "最大値",
  decimalPlaces: "小数点以下の桁数",
  minDays: "最短日（当日からの日数）",
  maxDays: "最長日（当日からの日数）",
  maxBytes: "最大サイズ（バイト／件）",
  minCount: "最小件数",
  maxCount: "最大件数",
};

export const operators = {
  eq: "と等しい",
  ne: "と異なる",
  lt: "より前／小さい",
  lte: "以下",
  gt: "より後／大きい",
  gte: "以上",
};

export function valueCategory(type: EnumField) {
  if (numericFields.includes(type)) return "number";
  if (textFields.includes(type)) return "text";
  if (referenceFields.includes(type)) return type;
  if (type === "file" || type === "repeat") return null;
  return type;
}

export function compareValue(
  left: FieldValue,
  operator: keyof typeof operators,
  right: FieldValue,
) {
  switch (operator) {
    case "eq":
      return left === right;
    case "ne":
      return left !== right;
    case "lt":
      return left < right;
    case "lte":
      return left <= right;
    case "gt":
      return left > right;
    case "gte":
      return left >= right;
  }
}

const time = z.iso.time({ precision: -1 });
const date = z.iso.date();

export function temporalValue(type: FieldType, value: string) {
  if (type === "date") return date.safeParse(value).success;
  if (type === "time") return time.safeParse(value).success;
  if (type !== "datetime") return false;
  const [day, clock, extra] = value.split(/T/);
  return (
    extra === undefined &&
    date.safeParse(day).success &&
    time.safeParse(clock).success
  );
}

export function matchesValueType(field: FormField, value: FieldValue) {
  switch (valueCategory(field.type)) {
    case "number":
      return (
        typeof value === "number" &&
        (field.type !== "integer" || Number.isSafeInteger(value))
      );
    case "boolean":
      return typeof value === "boolean";
    case "text":
      return (
        typeof value === "string" &&
        (field.type !== "text" || !/[\r\n]/.test(value))
      );
    case "date":
    case "time":
    case "datetime":
      return typeof value === "string" && temporalValue(field.type, value);
    case "select":
      return (
        typeof value === "string" && field.options?.includes(value) === true
      );
    case "employee":
    case "organization":
    case "office":
    case "position":
      return z.uuid().safeParse(value).success;
    default:
      return false;
  }
}

export function scalarError(field: FormField, value: FieldValue) {
  if (!matchesValueType(field, value))
    return "項目の形式に合う値を入力してください。";
  if (typeof value === "number") {
    if (
      (field.minNumber !== undefined && value < field.minNumber) ||
      (field.maxNumber !== undefined && value > field.maxNumber)
    )
      return "数値が許容範囲外です。";
    const [mantissa, exponent] = String(value).split(/e/i);
    const decimals =
      (mantissa?.split(".")[1]?.length ?? 0) - Number(exponent ?? 0);
    if (field.decimalPlaces !== undefined && decimals > field.decimalPlaces)
      return "小数点以下の桁数を超えています。";
  }
  if (typeof value === "string") {
    const length = [...value].length;
    if (
      (field.minLength !== undefined && length < field.minLength) ||
      (field.maxLength !== undefined && length > field.maxLength)
    )
      return "文字数が許容範囲外です。";
    if (
      (field.minTemporal && value < field.minTemporal) ||
      (field.maxTemporal && value > field.maxTemporal)
    )
      return "指定された期間内の値を入力してください。";
  }
}

export function definitionErrors(definition: RequestFormDefinition) {
  const errors: string[] = [];
  const seen = new Set<string>();
  const dependencies = new Map<string, string[]>();

  function validateGroup(fields: FormField[], prefix = "") {
    const byId = new Map(fields.map((field) => [field.id, field]));
    for (const field of fields) {
      const issue = (message: string) =>
        errors.push(`${prefix}${field.label}：${message}`);
      if (seen.has(field.id)) issue("項目IDが重複しています。");
      seen.add(field.id);
      const links: string[] = [];
      dependencies.set(field.id, links);
      if (
        Object.entries(constraintTypes).some(
          ([key, types]) =>
            field[key as keyof typeof constraintTypes] !== undefined &&
            !types.includes(field.type),
        )
      ) {
        issue("項目の種類に対応していない制約があります。");
      }
      for (const [min, max] of [
        [field.minLength, field.maxLength],
        [field.minNumber, field.maxNumber],
        [field.minTemporal, field.maxTemporal],
        [field.minCount, field.maxCount],
        [field.minDays, field.maxDays],
      ]) {
        if (min !== undefined && max !== undefined && min > max)
          issue("最小値は最大値以下にしてください。");
      }
      if (field.required || field.requiredWhen) {
        if (textFields.includes(field.type) && field.maxLength === 0) {
          issue("必須項目の最大文字数は1以上にしてください。");
        }
        if (
          (field.type === "file" || field.type === "repeat") &&
          field.maxCount === 0
        ) {
          issue("必須項目の最大件数は1以上にしてください。");
        }
      }
      if (
        field.type === "integer" &&
        [field.minNumber, field.maxNumber].some(
          (n) => n !== undefined && !Number.isSafeInteger(n),
        )
      ) {
        issue("整数項目の範囲は整数にしてください。");
      }
      if (
        [field.minTemporal, field.maxTemporal].some(
          (limit) => limit !== undefined && !temporalValue(field.type, limit),
        )
      ) {
        issue("日時の範囲が項目の形式と一致しません。");
      }
      if (
        field.type === "select" &&
        (!field.options?.length ||
          new Set(field.options).size !== field.options.length)
      ) {
        issue("空欄や重複のない選択肢を指定してください。");
      }
      if (
        field.formats?.some(
          (format) =>
            !/^(\.[a-z0-9][a-z0-9._+-]*|[a-z0-9][a-z0-9.+-]*\/(?:[a-z0-9][a-z0-9.+-]*|\*))$/i.test(
              format,
            ),
        )
      ) {
        issue(
          "ファイル形式は拡張子（.pdf）またはMIMEタイプで指定してください。",
        );
      }
      if (field.initial !== undefined) {
        const initial = field.initial;
        if (
          field.type === "repeat"
            ? typeof initial !== "number" ||
              !Number.isSafeInteger(initial) ||
              initial < (field.minCount ?? 0) ||
              initial > (field.maxCount ?? Infinity)
            : scalarError(field, initial)
        ) {
          issue("初期値が項目の形式または範囲に合っていません。");
        }
      }
      if (field.compare) {
        const source = byId.get(field.compare.fieldId);
        const type = valueCategory(field.type);
        if (
          !type ||
          !source ||
          valueCategory(source.type) !== type ||
          (!["text", "number", "date", "time", "datetime"].includes(type) &&
            !["eq", "ne"].includes(field.compare.operator))
        ) {
          issue("比較対象には同じ範囲内の互換性がある項目を指定してください。");
        } else links.push(source.id);
      }
      if (field.requiredWhen) {
        const source = byId.get(field.requiredWhen.fieldId);
        if (!source || !matchesValueType(source, field.requiredWhen.equals)) {
          issue("条件付き必須の対象項目または値が無効です。");
        } else links.push(source.id);
      }
      if (field.reference && field.reference.scope !== "all") {
        const allowed =
          field.type === "employee"
            ? ["sameOffice", "sameOrganization", "position"]
            : ["own"];
        if (!allowed.includes(field.reference.scope))
          issue("この参照項目では指定された絞り込みを使用できません。");
        if (field.reference.scope === "position" && !field.reference.positionId)
          issue("対象の役職を指定してください。");
      }
      if (field.type === "calculation" && !field.formula)
        issue("計算方法を指定してください。");
      if (field.formula?.operation === "multiply") {
        for (const id of [field.formula.leftId, field.formula.rightId]) {
          const source = byId.get(id);
          if (!source || !numericFields.includes(source.type))
            issue("掛け算の対象には同じ範囲内の数値項目を指定してください。");
          else links.push(id);
        }
      }
      if (field.formula?.operation === "sum") {
        const repeat = byId.get(field.formula.repeatId);
        const childId = field.formula.childId;
        const child =
          repeat?.type === "repeat" &&
          repeat.children.find(({ id }) => id === childId);
        if (!child || !numericFields.includes(child.type))
          issue("合計の対象には明細内の数値項目を指定してください。");
        else links.push(child.id);
      }
      if (field.type === "repeat") {
        if (!field.children.length) issue("明細の項目を追加してください。");
        validateGroup(field.children, `${prefix}${field.label} / `);
      }
    }
  }

  validateGroup(definition.fields);
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function hasCycle(id: string): boolean {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    for (const dependency of dependencies.get(id) ?? []) {
      if (hasCycle(dependency)) return true;
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  }
  if ([...dependencies.keys()].some(hasCycle))
    errors.push("項目の参照が循環しています。");
  return errors;
}
