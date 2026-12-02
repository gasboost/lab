import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useId } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { client } from "@/lib/auth-rpc";
import { policy, requestFormPermissions } from "../../../shared/policy";
import {
  type FieldType,
  type FieldValue,
  type FormField,
  fieldTypes,
  referenceTypes,
} from "../../../shared/requestForm";
import {
  constraintTypes,
  fieldLabels,
  numberConstraintLabels,
  operators,
  valueCategory,
} from "../../../shared/requestFormRules";

type Choice = { id: string; name: string };
export const controlClass =
  "min-h-9 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-sm shadow-xs";

const scopes = {
  all: "全件",
  sameOffice: "申請者と同じ拠点",
  sameOrganization: "申請者と同じ所属組織",
  position: "指定役職の社員",
  own: "申請者自身の所属・拠点・役職",
};
const formulaLabels = { multiply: "掛け算", sum: "明細の合計" };
const temporalTypes = {
  date: "date",
  time: "time",
  datetime: "datetime-local",
} as const;
const named = (fields: FormField[]) =>
  fields.map(({ id, label }) => ({ id, name: label }));

function LabeledChoice({
  label,
  value,
  choices,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  choices: readonly Choice[];
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="grid gap-1 text-sm">
      {label}
      <select
        className={controlClass}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {value && !choices.some(({ id }) => id === value) && (
          <option value={value}>現在の選択肢（候補にありません）</option>
        )}
        {choices.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

function ValueControl({
  field,
  label,
  value,
  onChange,
  choices,
}: {
  field: FormField;
  label: string;
  value: FieldValue | undefined;
  onChange: (value: FieldValue | undefined) => void;
  choices?: readonly Choice[];
}) {
  const id = useId();
  const category = valueCategory(field.type);
  if (category === "boolean") {
    return (
      <LabeledChoice
        label={label}
        value={String(value ?? "")}
        placeholder="指定なし"
        choices={[
          { id: "true", name: "はい" },
          { id: "false", name: "いいえ" },
        ]}
        onChange={(value) =>
          onChange(value === "" ? undefined : value === "true")
        }
      />
    );
  }
  const options =
    field.type === "select"
      ? (field.options?.map((option) => ({ id: option, name: option })) ?? [])
      : choices;
  if (options) {
    return (
      <LabeledChoice
        label={label}
        value={String(value ?? "")}
        placeholder="指定なし"
        choices={options}
        onChange={(value) => onChange(value || undefined)}
      />
    );
  }
  const number = category === "number" || field.type === "repeat";
  const inputType = number
    ? "number"
    : (temporalTypes[field.type as keyof typeof temporalTypes] ?? "text");
  return (
    <label className="grid gap-1 text-sm" htmlFor={id}>
      {label}
      <Input
        id={id}
        type={inputType}
        step={number ? "any" : undefined}
        value={String(value ?? "")}
        onChange={(event) => {
          const raw = event.target.value;
          onChange(
            raw === "" ? undefined : number ? event.target.valueAsNumber : raw,
          );
        }}
      />
    </label>
  );
}

function MasterValueControl({
  field,
  ...props
}: Omit<Parameters<typeof ValueControl>[0], "choices">) {
  const { user } = useAuth();
  const reference = referenceTypes.some((type) => type === field.type);
  const options = useQuery({
    queryKey: ["request-form-master-options", user?.id, field.type],
    enabled:
      reference &&
      Boolean(
        user &&
          policy.can(user.data.permissions, requestFormPermissions.preview),
      ),
    queryFn: async () => {
      const { id, type } = field;
      if (type === "repeat") return [];
      const result = await client.previewRequestForm({
        name: "参照候補",
        fields: [
          {
            id,
            type,
            label: fieldLabels[type],
            description: "",
            required: false,
          },
        ],
      });
      return result.options[id] ?? [];
    },
  });
  return <ValueControl field={field} {...props} choices={options.data} />;
}

export function FieldEditor({
  fields,
  positions,
  onChange,
  nested = false,
}: {
  fields: FormField[];
  positions: Choice[];
  onChange: (fields: FormField[]) => void;
  nested?: boolean;
}) {
  function move(index: number, offset: number) {
    const order = [...fields];
    const first = order[index];
    const second = order[index + offset];
    if (!first || !second) return;
    order[index + offset] = first;
    order[index] = second;
    onChange(order);
  }
  return (
    <div className="space-y-3">
      {fields.map((field, index) => (
        <div key={field.id} className="space-y-3 rounded-lg border p-3 sm:p-4">
          <div className="flex flex-wrap justify-between gap-2">
            <span className="font-medium">
              {index + 1}. {field.label}
            </span>
            <div className="flex gap-1">
              <Button
                size="sm"
                variant="ghost"
                disabled={index === 0}
                aria-label={`${field.label}を上へ`}
                onClick={() => move(index, -1)}
              >
                上へ
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={index === fields.length - 1}
                aria-label={`${field.label}を下へ`}
                onClick={() => move(index, 1)}
              >
                下へ
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`${field.label}を削除`}
                onClick={() =>
                  onChange(fields.filter((item) => item.id !== field.id))
                }
              >
                削除
              </Button>
            </div>
          </div>
          <FieldSettings
            field={field}
            group={fields}
            positions={positions}
            nested={nested}
            onChange={(updated) => {
              onChange(
                fields.map((item) => (item.id === field.id ? updated : item)),
              );
            }}
          />
        </div>
      ))}
      <Button
        variant="outline"
        onClick={() =>
          onChange([
            ...fields,
            {
              id: crypto.randomUUID(),
              type: "text",
              label: `項目 ${fields.length + 1}`,
              description: "",
              required: false,
            },
          ])
        }
      >
        {nested ? "明細項目を追加" : "項目を追加"}
      </Button>
    </div>
  );
}

function FieldSettings({
  field,
  group,
  positions,
  nested,
  onChange,
}: {
  field: FormField;
  group: FormField[];
  positions: Choice[];
  nested: boolean;
  onChange: (field: FormField) => void;
}) {
  const siblings = group.filter(({ id }) => id !== field.id);
  const compatible = siblings.filter(
    ({ type }) =>
      valueCategory(type) !== null &&
      valueCategory(type) === valueCategory(field.type),
  );
  const conditional = siblings.filter(
    ({ type }) => valueCategory(type) !== null,
  );
  const condition = field.requiredWhen;
  const conditionSource = conditional.find(
    ({ id }) => id === condition?.fieldId,
  );
  const comparison = field.compare;
  const formula = field.formula;
  const repeats = siblings.filter((item) => item.type === "repeat");
  const numeric = (item: FormField) => valueCategory(item.type) === "number";
  const operandChoices = named(siblings.filter(numeric));
  const temporal = temporalTypes[field.type as keyof typeof temporalTypes];
  const reference = referenceTypes.some((type) => type === field.type);
  const numericConstraints = Object.entries(numberConstraintLabels) as [
    keyof typeof numberConstraintLabels,
    string,
  ][];

  let formulaFields: ReactNode;
  if (formula?.operation === "multiply") {
    formulaFields = (
      <>
        <LabeledChoice
          label="掛ける項目 1"
          value={formula.leftId}
          choices={operandChoices}
          placeholder="選択してください"
          onChange={(leftId) =>
            onChange({ ...field, formula: { ...formula, leftId } })
          }
        />
        <LabeledChoice
          label="掛ける項目 2"
          value={formula.rightId}
          choices={operandChoices}
          placeholder="選択してください"
          onChange={(rightId) =>
            onChange({ ...field, formula: { ...formula, rightId } })
          }
        />
      </>
    );
  }
  if (formula?.operation === "sum") {
    const repeat = repeats.find(({ id }) => id === formula.repeatId);
    formulaFields = (
      <>
        <LabeledChoice
          label="集計対象の明細"
          value={formula.repeatId}
          choices={named(repeats)}
          placeholder="選択してください"
          onChange={(repeatId) =>
            onChange({
              ...field,
              formula: { ...formula, repeatId, childId: "" },
            })
          }
        />
        <LabeledChoice
          label="合計する項目"
          value={formula.childId}
          choices={named(repeat?.children.filter(numeric) ?? [])}
          placeholder="選択してください"
          onChange={(childId) =>
            onChange({ ...field, formula: { ...formula, childId } })
          }
        />
      </>
    );
  }

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label
          className="grid gap-1 text-sm"
          htmlFor={`field-${field.id}-label`}
        >
          項目名
          <Input
            id={`field-${field.id}-label`}
            value={field.label}
            onChange={(event) =>
              onChange({ ...field, label: event.target.value })
            }
          />
        </label>
        <LabeledChoice
          label="項目の種類"
          value={field.type}
          choices={fieldTypes
            .filter((type) => !nested || type !== "repeat")
            .map((id) => ({ id, name: fieldLabels[id] }))}
          onChange={(value) => {
            const { id, label, description, required } = field;
            const type = value as FieldType;
            const settings = { id, label, description, required };
            onChange(
              type === "repeat"
                ? { ...settings, type, children: [] }
                : { ...settings, type },
            );
          }}
        />
      </div>
      <label
        className="grid gap-1 text-sm"
        htmlFor={`field-${field.id}-description`}
      >
        説明
        <Input
          id={`field-${field.id}-description`}
          value={field.description}
          onChange={(event) =>
            onChange({ ...field, description: event.target.value })
          }
        />
      </label>
      <label className="flex w-fit items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={field.required}
          onChange={(event) =>
            onChange({ ...field, required: event.target.checked })
          }
        />{" "}
        必須
      </label>
      {field.type === "select" && (
        <label className="grid gap-1 text-sm">
          選択肢（1行に1件）
          <textarea
            className={controlClass}
            rows={3}
            value={field.options?.join("\n") ?? ""}
            onChange={(event) =>
              onChange({ ...field, options: event.target.value.split("\n") })
            }
          />
        </label>
      )}
      {field.type === "file" && (
        <label
          className="grid gap-1 text-sm"
          htmlFor={`field-${field.id}-formats`}
        >
          ファイル形式（カンマ区切り）
          <Input
            id={`field-${field.id}-formats`}
            placeholder=".pdf, image/*"
            value={field.formats?.join(",") ?? ""}
            onChange={(event) =>
              onChange({
                ...field,
                formats: event.target.value
                  ? event.target.value.split(",")
                  : undefined,
              })
            }
          />
        </label>
      )}
      {reference && (
        <div className="grid gap-3 sm:grid-cols-2">
          <LabeledChoice
            label="参照範囲"
            value={field.reference?.scope ?? "all"}
            choices={(field.type === "employee"
              ? (["all", "sameOffice", "sameOrganization", "position"] as const)
              : (["all", "own"] as const)
            ).map((id) => ({ id, name: scopes[id] }))}
            onChange={(scope) => {
              const value = scope as keyof typeof scopes;
              onChange({
                ...field,
                reference:
                  value === "position"
                    ? { scope: value, positionId: "" }
                    : { scope: value },
              });
            }}
          />
          {field.reference?.scope === "position" && (
            <LabeledChoice
              label="対象の役職"
              value={field.reference.positionId}
              choices={positions}
              placeholder="選択してください"
              onChange={(positionId) =>
                onChange({
                  ...field,
                  reference: { scope: "position", positionId },
                })
              }
            />
          )}
        </div>
      )}
      {field.type === "calculation" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <LabeledChoice
            label="計算方法"
            value={formula?.operation ?? ""}
            choices={Object.entries(formulaLabels)
              .filter(([id]) => id !== "sum" || !nested)
              .map(([id, name]) => ({ id, name }))}
            placeholder="選択してください"
            onChange={(operation) => {
              onChange({
                ...field,
                formula:
                  operation === "sum"
                    ? { operation, repeatId: "", childId: "" }
                    : operation === "multiply"
                      ? { operation, leftId: "", rightId: "" }
                      : undefined,
              });
            }}
          />
          {formulaFields}
        </div>
      )}
      <details>
        <summary className="cursor-pointer text-sm font-medium">
          初期値・入力制約
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {constraintTypes.initial.includes(field.type) && (
            <MasterValueControl
              field={field}
              label={field.type === "repeat" ? "初期明細数" : "初期値"}
              value={field.initial}
              onChange={(initial) => onChange({ ...field, initial })}
            />
          )}
          {numericConstraints
            .filter(([key]) => constraintTypes[key].includes(field.type))
            .map(([key, label]) => (
              <label
                key={key}
                className="grid gap-1 text-sm"
                htmlFor={`field-${field.id}-${key}`}
              >
                {label}
                <Input
                  id={`field-${field.id}-${key}`}
                  type="number"
                  step="any"
                  value={field[key] ?? ""}
                  onChange={(event) =>
                    onChange({
                      ...field,
                      [key]:
                        event.target.value === ""
                          ? undefined
                          : event.target.valueAsNumber,
                    })
                  }
                />
              </label>
            ))}
          {temporal &&
            (["minTemporal", "maxTemporal"] as const).map((key) => (
              <label
                key={key}
                className="grid gap-1 text-sm"
                htmlFor={`field-${field.id}-${key}`}
              >
                {key === "minTemporal" ? "最小値" : "最大値"}
                <Input
                  id={`field-${field.id}-${key}`}
                  type={temporal}
                  value={field[key] ?? ""}
                  onChange={(event) =>
                    onChange({
                      ...field,
                      [key]: event.target.value || undefined,
                    })
                  }
                />
              </label>
            ))}
          {(compatible.length > 0 || comparison) && (
            <>
              <LabeledChoice
                label="比較対象"
                value={comparison?.fieldId ?? ""}
                choices={named(compatible)}
                placeholder="比較なし"
                onChange={(fieldId) =>
                  onChange({
                    ...field,
                    compare: fieldId
                      ? { fieldId, operator: comparison?.operator ?? "eq" }
                      : undefined,
                  })
                }
              />
              {comparison && (
                <LabeledChoice
                  label="比較条件"
                  value={comparison.operator}
                  choices={Object.entries(operators).map(([id, name]) => ({
                    id,
                    name,
                  }))}
                  onChange={(operator) =>
                    onChange({
                      ...field,
                      compare: {
                        ...comparison,
                        operator: operator as keyof typeof operators,
                      },
                    })
                  }
                />
              )}
            </>
          )}
          {(conditional.length > 0 || condition) && (
            <>
              <LabeledChoice
                label="条件付き必須の対象"
                value={condition?.fieldId ?? ""}
                choices={named(conditional)}
                placeholder="条件なし"
                onChange={(fieldId) => {
                  const source = conditional.find(({ id }) => id === fieldId);
                  onChange({
                    ...field,
                    requiredWhen: source
                      ? { fieldId, equals: source.initial ?? "" }
                      : undefined,
                  });
                }}
              />
              {condition && conditionSource && (
                <MasterValueControl
                  field={conditionSource}
                  label="必須になる条件値"
                  value={condition.equals}
                  onChange={(equals) =>
                    onChange({
                      ...field,
                      requiredWhen: { ...condition, equals: equals ?? "" },
                    })
                  }
                />
              )}
            </>
          )}
        </div>
      </details>
      {field.type === "repeat" && (
        <fieldset className="space-y-2 border-l-2 pl-3">
          <legend className="text-sm font-medium">明細項目</legend>
          <FieldEditor
            fields={field.children}
            positions={positions}
            nested
            onChange={(children) => {
              onChange({
                ...field,
                children: children.filter((child) => child.type !== "repeat"),
              });
            }}
          />
        </fieldset>
      )}
    </>
  );
}
