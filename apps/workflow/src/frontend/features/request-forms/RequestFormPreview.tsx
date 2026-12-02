import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { AppType } from "../../../backend/main";
import {
  type FormField,
  fieldValue,
  type RequestFormDefinition,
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
const rowSchema = z.object({ id: z.uuid(), values: valuesSchema });
const previewSchema = z.object({
  values: valuesSchema,
  rows: z.record(z.string(), z.array(rowSchema)),
});
type Values = z.infer<typeof valuesSchema>;
type Row = z.infer<typeof rowSchema>;
type FileMetadata = z.infer<typeof fileMetadata>;

function optionsFor(field: FormField, context: PreviewContext) {
  return field.type === "select"
    ? field.options?.map((option) => ({ id: option, name: option }))
    : context.options[field.id];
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

function newRow(
  field: Extract<FormField, { type: "repeat" }>,
  context: PreviewContext,
): Row {
  return {
    id: crypto.randomUUID(),
    values: initialValues(field.children, context),
  };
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

function sum(values: number[]) {
  if (values.some((value) => !Number.isFinite(value))) return Infinity;
  const parts = values.map(decimalParts);
  const scale = parts.reduce((max, part) => Math.max(max, part.scale), 0);
  const total = parts.reduce(
    (value, part) =>
      value + part.coefficient * 10n ** BigInt(scale - part.scale),
    0n,
  );
  return Number(`${total}e${-scale}`);
}

function evaluated(
  fields: FormField[],
  values: Values,
  rows: Record<string, Row[]> = {},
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
      if (repeat?.type === "repeat") {
        const parts = (rows[repeat.id] ?? []).flatMap((row) => {
          const amount = evaluated(repeat.children, row.values)[
            formula.childId
          ];
          return typeof amount === "number" ? [amount] : [];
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

const maxInitialRows = 1_000;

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
        const count = Number(field.initial ?? 0);
        return [
          [
            field.id,
            Array.from({ length: count <= maxInitialRows ? count : 0 }, () =>
              newRow(field, context),
            ),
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
    const detail = rows[field.id] ?? [];
    return (
      Boolean(validate(field, resolved, context, detail.length)) ||
      detail.some((row) => {
        const rowValues = evaluated(field.children, row.values);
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
            const detail = rows[field.id] ?? [];
            const changeRows = (updated: Row[]) =>
              form.setValue("rows", { ...rows, [field.id]: updated });
            const error =
              validated && validate(field, resolved, context, detail.length);
            return (
              <fieldset
                key={field.id}
                className="space-y-3 rounded-lg border p-4"
              >
                <legend className="px-1 font-medium">
                  {field.label}
                  {required(field, resolved) && "（必須）"}
                </legend>
                {field.description && (
                  <p className="text-sm text-muted-foreground">
                    {field.description}
                  </p>
                )}
                {Number(field.initial ?? 0) > maxInitialRows && (
                  <Alert>
                    初期明細数が多いため、プレビューでは明細を手動で追加してください。
                  </Alert>
                )}
                {detail.map((row, index) => {
                  const rowValues = evaluated(field.children, row.values);
                  return (
                    <fieldset
                      key={row.id}
                      className="space-y-4 rounded-lg border bg-muted/30 p-3"
                    >
                      <legend className="px-1 text-sm">明細 {index + 1}</legend>
                      {field.children.map((child) => (
                        <PreviewInput
                          key={child.id}
                          id={`${row.id}-${child.id}`}
                          field={child}
                          values={rowValues}
                          context={context}
                          validated={validated}
                          onChange={(value) => {
                            const next = { ...row.values };
                            if (value === undefined) delete next[child.id];
                            else next[child.id] = value;
                            changeRows(
                              detail.map((item) =>
                                item.id === row.id
                                  ? { ...item, values: next }
                                  : item,
                              ),
                            );
                          }}
                        />
                      ))}
                      <Button
                        variant="outline"
                        aria-label={`明細 ${index + 1}を削除`}
                        onClick={() =>
                          changeRows(detail.filter(({ id }) => id !== row.id))
                        }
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
                <Button
                  variant="outline"
                  disabled={detail.length >= (field.maxCount ?? Infinity)}
                  onClick={() =>
                    changeRows([...detail, newRow(field, context)])
                  }
                >
                  明細を追加
                </Button>
              </fieldset>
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
  const value = values[field.id];
  const error = validated && validate(field, values, context);
  const needed = required(field, values);
  const label = field.label;
  const options = optionsFor(field, context);
  const category = valueCategory(field.type);
  const control = {
    id: `preview-${id}`,
    "aria-required": needed,
    "aria-invalid": Boolean(error),
    "aria-describedby":
      [
        field.description ? `preview-description-${id}` : "",
        error ? `preview-error-${id}` : "",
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
