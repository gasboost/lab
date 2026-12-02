import { zodResolver } from "@hookform/resolvers/zod";
import { useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { AppType } from "../../../backend/main";
import {
  type FormField,
  fieldValue,
  type RequestFormDefinition,
  referenceTypes,
} from "../../../shared/requestForm";
import {
  compareValue,
  scalarError,
  valueCategory,
} from "../../../shared/requestFormRules";
import { controlClass } from "./FieldEditor";

type PreviewContext = AppType["previewRequestForm"]["result"];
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
const previewSchema = z.object({
  values: valuesSchema,
  rows: z.record(z.string(), repeatSchema),
});
type Values = z.infer<typeof valuesSchema>;
type RepeatRows = z.infer<typeof repeatSchema>;
type RepeatField = Extract<FormField, { type: "repeat" }>;

function rowCount(rows: RepeatRows) {
  return rows.nextIndex - rows.removed.length;
}
type FileMetadata = z.infer<typeof fileMetadata>;

function optionsFor(field: FormField, context: PreviewContext) {
  if (field.type === "select") {
    return field.options?.map((option) => ({ id: option, name: option }));
  }
  if (referenceTypes.some((type) => type === field.type)) {
    return context.options[field.id] ?? [];
  }
}

function initialValues(fields: FormField[], context: PreviewContext): Values {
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
      part.coefficient * BigInt(part.count) * 10n ** BigInt(scale - part.scale),
    0n,
  );
  return Number(`${total}e${-scale}`);
}

function evaluated(
  fields: FormField[],
  values: Values,
  rows: Record<string, RepeatRows> = {},
): Values {
  const result = { ...values };
  const calculated = new Set<string>();
  const byId = new Map(fields.map((field) => [field.id, field]));
  function evaluate(id: string): Values[string] | undefined {
    const field = byId.get(id);
    if (!field?.formula || calculated.has(id)) return result[id];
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

function acceptedFormat(file: FileMetadata, format: string) {
  const normalized = format.toLowerCase();
  if (normalized.startsWith("."))
    return file.name.toLowerCase().endsWith(normalized);
  if (normalized.endsWith("/*"))
    return file.type.toLowerCase().startsWith(normalized.slice(0, -1));
  return file.type.toLowerCase() === normalized;
}

function required(field: FormField, values: Values) {
  const rule = field.requiredWhen;
  return (
    field.required || Boolean(rule && values[rule.fieldId] === rule.equals)
  );
}

function validate(
  field: FormField,
  values: Values,
  context: PreviewContext,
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

export function RequestFormPreview({
  definition,
  context,
}: {
  definition: RequestFormDefinition;
  context: PreviewContext;
}) {
  const [validated, setValidated] = useState(false);
  const [defaults] = useState(() => ({
    values: initialValues(definition.fields, context),
    rows: Object.fromEntries(
      definition.fields.flatMap((field) => {
        if (field.type !== "repeat") return [];
        return [
          [
            field.id,
            {
              nextIndex: Number(field.initial ?? 0),
              removed: [],
              edited: {},
              initialValues: initialValues(field.children, context),
            },
          ],
        ];
      }),
    ),
  }));
  const form = useForm({
    resolver: zodResolver(previewSchema),
    defaultValues: defaults,
  });
  const values = useWatch({ control: form.control, name: "values" }) ?? {};
  const rows = useWatch({ control: form.control, name: "rows" }) ?? {};
  const resolved = evaluated(definition.fields, values, rows);
  const invalid = definition.fields.some((field) => {
    if (field.type !== "repeat")
      return Boolean(validate(field, resolved, context));
    const detail = rows[field.id];
    if (!detail) return false;
    const edited = Object.values(detail.edited);
    const count = rowCount(detail);
    if (count > edited.length) edited.push(detail.initialValues);
    return (
      Boolean(validate(field, resolved, context, count)) ||
      edited.some((values) => {
        const rowValues = evaluated(field.children, values);
        return field.children.some((child) =>
          validate(child, rowValues, context),
        );
      })
    );
  });

  function update(id: string, value: Values[string] | undefined) {
    const next = { ...values };
    if (value === undefined) delete next[id];
    else next[id] = value;
    form.setValue("values", next);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>{definition.name}</h3>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="max-w-2xl space-y-5"
          onSubmit={form.handleSubmit(() => setValidated(true))}
        >
          {definition.fields.map((field) => {
            if (field.type !== "repeat") {
              return (
                <PreviewInput
                  key={field.id}
                  id={field.id}
                  field={field}
                  values={resolved}
                  context={context}
                  validated={validated}
                  onChange={(value) => update(field.id, value)}
                />
              );
            }
            const detail = rows[field.id];
            return (
              detail && (
                <RepeatPreview
                  key={field.id}
                  field={field}
                  detail={detail}
                  rootValues={resolved}
                  context={context}
                  validated={validated}
                  onChange={(updated) =>
                    form.setValue("rows", { ...rows, [field.id]: updated })
                  }
                />
              )
            );
          })}
          <Button type="submit">入力を確認</Button>
          {validated && (
            <p role="status">
              {invalid
                ? "入力内容を確認してください。"
                : "入力制約を満たしています。"}
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

const rowsPerPage = 20;

function RepeatPreview({
  field,
  detail,
  rootValues,
  context,
  validated,
  onChange,
}: {
  field: RepeatField;
  detail: RepeatRows;
  rootValues: Values;
  context: PreviewContext;
  validated: boolean;
  onChange: (rows: RepeatRows) => void;
}) {
  const [page, setPage] = useState(0);
  const count = rowCount(detail);
  const pages = Math.max(1, Math.ceil(count / rowsPerPage));
  const offset = page * rowsPerPage;
  // Keep untouched rows implicit. Deletions leave gaps in the stable row indexes.
  let rowIndex = offset;
  let removedIndex = 0;
  while ((detail.removed[removedIndex] ?? Infinity) <= rowIndex) {
    rowIndex++;
    removedIndex++;
  }
  const visible = Array.from(
    { length: Math.min(rowsPerPage, count - offset) },
    () => {
      const index = rowIndex++;
      while (detail.removed[removedIndex] === rowIndex) {
        rowIndex++;
        removedIndex++;
      }
      return index;
    },
  );

  const error = validated && validate(field, rootValues, context, count);
  return (
    <fieldset className="space-y-3 rounded-lg border p-4">
      <legend className="px-1 font-medium">
        {field.label}
        {required(field, rootValues) && "（必須）"}
      </legend>
      {field.description && (
        <p className="text-sm text-muted-foreground">{field.description}</p>
      )}
      {visible.map((index, position) => {
        const ordinal = offset + position + 1;
        const values = detail.edited[index] ?? detail.initialValues;
        const rowValues = evaluated(field.children, values);
        return (
          <fieldset
            key={index}
            className="space-y-4 rounded-lg border bg-muted/30 p-3"
          >
            <legend className="px-1 text-sm">明細 {ordinal}</legend>
            {field.children.map((child) => (
              <PreviewInput
                key={child.id}
                id={`${field.id}-${index}-${child.id}`}
                field={child}
                values={rowValues}
                context={context}
                validated={validated}
                onChange={(value) => {
                  const next = { ...values };
                  if (value === undefined) delete next[child.id];
                  else next[child.id] = value;
                  onChange({
                    ...detail,
                    edited: { ...detail.edited, [index]: next },
                  });
                }}
              />
            ))}
            <Button
              variant="outline"
              aria-label={`明細 ${ordinal}を削除`}
              onClick={() => {
                const edited = { ...detail.edited };
                delete edited[index];
                const removed = [...detail.removed, index].sort(
                  (left, right) => left - right,
                );
                setPage(
                  Math.min(
                    page,
                    Math.max(0, Math.floor((count - 2) / rowsPerPage)),
                  ),
                );
                onChange({ ...detail, removed, edited });
              }}
            >
              明細を削除
            </Button>
          </fieldset>
        );
      })}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {(pages > 1 || page > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            前のページ
          </Button>
          <span role="status" className="text-sm">
            全{count}件 · {page + 1} / {pages}ページ
          </span>
          <Button
            variant="outline"
            disabled={page + 1 >= pages}
            onClick={() => setPage(page + 1)}
          >
            次のページ
          </Button>
        </div>
      )}
      <Button
        variant="outline"
        disabled={
          count >= (field.maxCount ?? Infinity) ||
          detail.nextIndex === Number.MAX_SAFE_INTEGER
        }
        onClick={() => {
          onChange({ ...detail, nextIndex: detail.nextIndex + 1 });
          setPage(Math.floor(count / rowsPerPage));
        }}
      >
        明細を追加
      </Button>
    </fieldset>
  );
}

function PreviewInput({
  id,
  field,
  values,
  context,
  validated,
  onChange,
}: {
  id: string;
  field: FormField;
  values: Values;
  context: PreviewContext;
  validated: boolean;
  onChange: (value: Values[string] | undefined) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const value = values[field.id];
  const error = validated && validate(field, values, context);
  const needed = required(field, values);
  const label = field.label;
  const options = optionsFor(field, context);
  const unavailableInitial = context.unavailableInitials[field.id];
  const initialWarning =
    unavailableInitial === "inactive"
      ? "設定された初期値は、現在のマスタで利用できません。"
      : unavailableInitial === "outOfScope"
        ? "設定された初期値は、この申請者の選択範囲に含まれていません。"
        : undefined;
  const category = valueCategory(field.type);
  const control = {
    id: `preview-${id}`,
    "aria-required": needed,
    "aria-invalid": Boolean(error),
    "aria-describedby":
      [
        field.description ? `preview-description-${id}` : "",
        error ? `preview-error-${id}` : "",
        initialWarning ? `preview-initial-${id}` : "",
      ]
        .filter(Boolean)
        .join(" ") || undefined,
  };
  const text =
    typeof value === "string" || typeof value === "number" ? String(value) : "";
  const type =
    category === "number"
      ? "number"
      : field.type === "datetime"
        ? "datetime-local"
        : field.type === "date" || field.type === "time"
          ? field.type
          : "text";
  let input: React.ReactNode;

  if (field.type === "calculation") {
    input = (
      <output {...control} className={`${controlClass} block bg-muted`}>
        {text || "—"}
      </output>
    );
  } else if (field.type === "file") {
    input = (
      <Input
        {...control}
        ref={fileInput}
        type="file"
        accept={field.formats?.join(",")}
        multiple={field.maxCount !== 1}
        onChange={(event) =>
          onChange(
            Array.from(event.target.files ?? [], ({ name, type, size }) => ({
              name,
              type,
              size,
            })),
          )
        }
      />
    );
  } else if (field.type === "textarea") {
    input = (
      <textarea
        {...control}
        className={controlClass}
        rows={3}
        value={text}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  } else if (field.type === "boolean") {
    input = (
      <select
        {...control}
        className={controlClass}
        value={typeof value === "boolean" ? String(value) : ""}
        onChange={(event) =>
          onChange(
            event.target.value === ""
              ? undefined
              : event.target.value === "true",
          )
        }
      >
        <option value="">選択してください</option>
        <option value="true">はい</option>
        <option value="false">いいえ</option>
      </select>
    );
  } else if (options) {
    input = (
      <select
        {...control}
        className={controlClass}
        value={text}
        onChange={(event) => onChange(event.target.value || undefined)}
      >
        <option value="">選択してください</option>
        {options.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    );
  } else {
    input = (
      <Input
        {...control}
        type={type}
        step={type === "number" ? "any" : undefined}
        value={text}
        onChange={(event) => {
          const raw = event.target.value;
          onChange(
            raw === ""
              ? undefined
              : type === "number"
                ? event.target.valueAsNumber
                : raw,
          );
        }}
      />
    );
  }
  return (
    <div className="space-y-1.5">
      <div className="text-sm font-medium">
        <label htmlFor={control.id}>{label}</label>
        {needed && <span aria-hidden="true">（必須）</span>}
      </div>
      {field.description && (
        <p
          id={`preview-description-${id}`}
          className="text-sm text-muted-foreground"
        >
          {field.description}
        </p>
      )}
      {input}
      {initialWarning && (
        <p
          id={`preview-initial-${id}`}
          className="text-sm text-muted-foreground"
        >
          {initialWarning}
        </p>
      )}
      {field.type === "file" && Array.isArray(value) && value.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>選択中 {value.map(({ name }) => name).join("、")}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (fileInput.current) fileInput.current.value = "";
              onChange(undefined);
            }}
          >
            添付をクリア
          </Button>
        </div>
      )}
      {error && (
        <p
          id={`preview-error-${id}`}
          role="alert"
          className="text-sm text-destructive"
        >
          {error}
        </p>
      )}
    </div>
  );
}
