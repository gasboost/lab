import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  GripVertical,
  Plus,
  Trash2,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { AppType } from "../../../backend/main";
import {
  type ApprovalCondition,
  type ApprovalRouteDefinition,
  type ApprovalStep,
  type Approver,
  approvalRouteDefinition,
  approverLabels,
  operatorHasValue,
  type RouteOperator,
  routeOperatorLabel,
  routeOperators,
} from "../../../shared/approvalRoute";
import { type FieldType, referenceTypes } from "../../../shared/requestForm";
import { valueCategory } from "../../../shared/requestFormRules";
import { controlClass } from "../request-forms/FieldEditor";

type Detail = AppType["getApprovalRoute"]["result"];
type Options = Detail["options"];
type Source = ApprovalCondition["source"];
export const masterLabels = {
  employee: "社員",
  organization: "組織",
  office: "拠点",
  position: "役職",
};

export function RouteWarnings({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  return (
    <Alert>
      <AlertDescription>
        <ul className="list-disc pl-5">
          {[...new Set(warnings)].map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

function newStep(): ApprovalStep {
  return {
    id: crypto.randomUUID(),
    name: "",
    description: "",
    approval: "and",
    approvers: [{ key: crypto.randomUUID(), kind: "manager" }],
    conditionJoin: "and",
    conditions: [],
  };
}

function selectApprover(kind: Approver["kind"], key: string): Approver {
  switch (kind) {
    case "manager":
    case "parentManager":
      return { key, kind };
    case "organizationPosition":
      return { key, kind, organizationId: "", positionId: "" };
    default:
      return { key, kind, id: "" };
  }
}

export function ApprovalRouteEditor({
  detail,
  editable,
  busy,
  onSave,
}: {
  detail: Detail;
  editable: boolean;
  busy: boolean;
  onSave: (definition: ApprovalRouteDefinition) => void;
}) {
  const descriptionId = useId();
  const stepNameId = useId();
  const form = useForm({
    resolver: zodResolver(approvalRouteDefinition),
    defaultValues: detail.draft,
  });
  const steps = useWatch({ control: form.control, name: "steps" }) ?? [];
  const [dragged, setDragged] = useState<string | null>(null);
  const [version, setVersion] = useState<"draft" | "published">("draft");
  const [active, setActive] = useState<string | null>(null);
  const showingPublished = version === "published" && detail.published !== null;
  const shownSteps = showingPublished ? (detail.published?.steps ?? []) : steps;
  const editing = editable && !showingPublished;
  const displayed = shownSteps.find(({ id }) => id === active);
  const fields = (showingPublished ? detail.publishedForm : detail.form).fields;
  const sources: [string, Source, string][] = [
    ...fields.map((field): [string, Source, string] => [
      field.id,
      { kind: "field", id: field.id, type: field.type },
      field.label,
    ]),
    ...referenceTypes.map((type): [string, Source, string] => [
      type,
      { kind: "applicant", type },
      `申請者の${masterLabels[type]}`,
    ]),
  ];
  const sourceKey = (source: Source) =>
    source.kind === "field" ? source.id : source.type;

  function move(id: string, to: number) {
    const from = steps.findIndex((step) => step.id === id);
    const step = steps[from];
    if (!step || from === to || to < 0 || to >= steps.length) return;
    const next = [...steps];
    next.splice(from, 1);
    next.splice(to, 0, step);
    form.setValue("steps", next, { shouldDirty: true });
  }

  function update(step: ApprovalStep) {
    form.setValue(
      "steps",
      steps.map((candidate) => (candidate.id === step.id ? step : candidate)),
      { shouldDirty: true },
    );
  }

  function conditionFor(source: Source): ApprovalCondition {
    return {
      key: crypto.randomUUID(),
      source,
      operator: routeOperators(source.type)[0] ?? "present",
    };
  }

  return (
    <form
      className="space-y-4"
      onSubmit={form.handleSubmit((data) => {
        if (editing) onSave(data);
      })}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{detail.form.name}・承認経路</h2>
        {detail.published && (
          <label className="flex items-center gap-2">
            表示する定義
            <select
              className={controlClass}
              value={version}
              onChange={(event) => {
                setVersion(
                  event.target.value === "published" ? "published" : "draft",
                );
              }}
            >
              <option value="draft">下書き</option>
              <option value="published">公開定義</option>
            </select>
          </label>
        )}
      </div>
      <RouteWarnings
        warnings={
          showingPublished ? detail.publishedWarnings : detail.draftWarnings
        }
      />
      <label
        htmlFor={descriptionId}
        className="block space-y-1 text-sm font-medium"
      >
        <span>経路の説明</span>
        {showingPublished ? (
          <textarea
            id={descriptionId}
            className={controlClass}
            rows={2}
            value={detail.published?.description ?? ""}
            readOnly
          />
        ) : (
          <textarea
            id={descriptionId}
            className={controlClass}
            rows={2}
            {...form.register("description")}
            readOnly={!editing}
          />
        )}
      </label>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section
          aria-label="承認フロー"
          className="rounded-xl border bg-muted/60 p-4"
        >
          <div className="mx-auto w-fit rounded-full border bg-background px-4 py-1.5 text-sm font-medium">
            申請
          </div>
          <ol aria-label="承認ステップの順序">
            {shownSteps.map((step, index) => (
              <li
                key={step.id}
                onDragOver={(event) => {
                  if (dragged && editing) event.preventDefault();
                }}
                onDrop={(event) => {
                  if (!editing || !dragged) return;
                  event.preventDefault();
                  move(dragged, index);
                  setDragged(null);
                }}
              >
                <ArrowDown
                  className="mx-auto my-1 size-5 text-muted-foreground"
                  aria-hidden="true"
                />
                <div
                  className={`flex items-center gap-1 rounded-lg border bg-background px-2 py-1.5 ${active === step.id ? "border-primary ring-1 ring-primary" : ""}`}
                >
                  {editing && (
                    <span
                      draggable={!busy}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", step.id);
                        setDragged(step.id);
                      }}
                      onDragEnd={() => setDragged(null)}
                      className="cursor-grab px-1 text-muted-foreground"
                      aria-hidden="true"
                    >
                      <GripVertical className="size-4" />
                    </span>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    className="min-w-0 flex-1 justify-start"
                    aria-pressed={active === step.id}
                    onClick={() => setActive(step.id)}
                  >
                    <span className="truncate">
                      {step.name || "名称未入力"}
                    </span>
                  </Button>
                  {step.conditions.length > 0 && (
                    <span className="text-xs text-muted-foreground">
                      条件付き
                    </span>
                  )}
                  {editing && (
                    <>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`${step.name || "ステップ"}を上へ`}
                        disabled={busy || index === 0}
                        onClick={() => move(step.id, index - 1)}
                      >
                        <ArrowUp />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`${step.name || "ステップ"}を下へ`}
                        disabled={busy || index === steps.length - 1}
                        onClick={() => move(step.id, index + 1)}
                      >
                        <ArrowDown />
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <ArrowDown
            className="mx-auto my-1 size-5 text-muted-foreground"
            aria-hidden="true"
          />
          <div className="mx-auto w-fit rounded-full border bg-background px-4 py-1.5 text-sm font-medium">
            承認完了
          </div>
          {editing && (
            <Button
              className="mt-4 w-full"
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                const step = newStep();
                form.setValue("steps", [...steps, step], { shouldDirty: true });
                setActive(step.id);
              }}
            >
              <Plus />
              ステップを追加
            </Button>
          )}
        </section>
        {displayed && (
          <Card key={displayed.id}>
            <CardHeader>
              <CardTitle>ステップ設定</CardTitle>
            </CardHeader>
            <CardContent>
              <fieldset disabled={!editing || busy} className="space-y-4">
                <label htmlFor={stepNameId} className="block space-y-1">
                  <span>ステップ名</span>
                  <Input
                    id={stepNameId}
                    value={displayed.name}
                    onChange={(event) =>
                      update({ ...displayed, name: event.target.value })
                    }
                  />
                </label>
                <label className="block space-y-1">
                  <span>ステップの説明</span>
                  <textarea
                    className={controlClass}
                    rows={2}
                    value={displayed.description}
                    onChange={(event) =>
                      update({ ...displayed, description: event.target.value })
                    }
                  />
                </label>
                <label className="block space-y-1">
                  <span>承認成立条件</span>
                  <select
                    className={controlClass}
                    value={displayed.approval}
                    onChange={(event) =>
                      update({
                        ...displayed,
                        approval: event.target.value === "or" ? "or" : "and",
                      })
                    }
                  >
                    <option value="and">全員承認（AND）</option>
                    <option value="or">誰か1人の承認（OR）</option>
                  </select>
                </label>
                <section className="space-y-2">
                  <h3 className="font-semibold">承認者の指定</h3>
                  {displayed.approvers.map((approver, index) => {
                    const change = (next: Approver) => {
                      update({
                        ...displayed,
                        approvers: displayed.approvers.map((old, i) =>
                          i === index ? next : old,
                        ),
                      });
                    };
                    return (
                      <div
                        key={approver.key}
                        className="space-y-2 rounded-md border p-2"
                      >
                        <div className="flex gap-2">
                          <select
                            aria-label={`承認者の種類 ${index + 1}`}
                            className={controlClass}
                            value={approver.kind}
                            onChange={(event) =>
                              change(
                                selectApprover(
                                  event.target.value as Approver["kind"],
                                  approver.key,
                                ),
                              )
                            }
                          >
                            {Object.entries(approverLabels).map(
                              ([kind, label]) => (
                                <option key={kind} value={kind}>
                                  {label}
                                </option>
                              ),
                            )}
                          </select>
                          {editing && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`承認者指定 ${index + 1} を削除`}
                              disabled={displayed.approvers.length <= 1}
                              onClick={() =>
                                update({
                                  ...displayed,
                                  approvers: displayed.approvers.filter(
                                    (_, i) => i !== index,
                                  ),
                                })
                              }
                            >
                              <Trash2 />
                            </Button>
                          )}
                        </div>
                        {"id" in approver && (
                          <MasterSelect
                            label={masterLabels[approver.kind]}
                            value={approver.id}
                            options={detail.options[approver.kind]}
                            onChange={(id) => change({ ...approver, id })}
                          />
                        )}
                        {approver.kind === "organizationPosition" && (
                          <>
                            <MasterSelect
                              label="組織"
                              value={approver.organizationId}
                              options={detail.options.organization}
                              onChange={(organizationId) =>
                                change({ ...approver, organizationId })
                              }
                            />
                            <MasterSelect
                              label="役職"
                              value={approver.positionId}
                              options={detail.options.position}
                              onChange={(positionId) =>
                                change({ ...approver, positionId })
                              }
                            />
                          </>
                        )}
                      </div>
                    );
                  })}
                  {editing && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        update({
                          ...displayed,
                          approvers: [
                            ...displayed.approvers,
                            { key: crypto.randomUUID(), kind: "manager" },
                          ],
                        })
                      }
                    >
                      <Plus />
                      承認者指定を追加
                    </Button>
                  )}
                </section>
                <section className="space-y-2">
                  <h3 className="font-semibold">実行条件</h3>
                  <label className="block space-y-1">
                    <span>条件の結合</span>
                    <select
                      className={controlClass}
                      value={displayed.conditionJoin}
                      onChange={(event) =>
                        update({
                          ...displayed,
                          conditionJoin:
                            event.target.value === "or" ? "or" : "and",
                        })
                      }
                    >
                      <option value="and">すべての条件（AND）</option>
                      <option value="or">いずれかの条件（OR）</option>
                    </select>
                  </label>
                  {!displayed.conditions.length && (
                    <p className="text-sm text-muted-foreground">常に実行</p>
                  )}
                  {displayed.conditions.map((condition, index) => {
                    const selected = sourceKey(condition.source);
                    const field = fields.find(({ id }) => id === selected);
                    const operators = routeOperators(condition.source.type);
                    const change = (next: ApprovalCondition) => {
                      update({
                        ...displayed,
                        conditions: displayed.conditions.map((old, i) =>
                          i === index ? next : old,
                        ),
                      });
                    };
                    return (
                      <div
                        key={condition.key}
                        className="space-y-2 rounded-md border p-2"
                      >
                        <div className="flex gap-2">
                          <select
                            aria-label={`条件の参照先 ${index + 1}`}
                            className={controlClass}
                            value={selected}
                            onChange={(event) => {
                              const choice = sources.find(
                                ([id]) => id === event.target.value,
                              );
                              if (choice)
                                change({
                                  ...conditionFor(choice[1]),
                                  key: condition.key,
                                });
                            }}
                          >
                            {!sources.some(([id]) => id === selected) && (
                              <option value={selected}>
                                削除済み項目（{selected}）
                              </option>
                            )}
                            {sources.map(([id, , label]) => (
                              <option key={id} value={id}>
                                {label}
                              </option>
                            ))}
                          </select>
                          {editing && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`条件 ${index + 1} を削除`}
                              onClick={() =>
                                update({
                                  ...displayed,
                                  conditions: displayed.conditions.filter(
                                    (_, i) => i !== index,
                                  ),
                                })
                              }
                            >
                              <Trash2 />
                            </Button>
                          )}
                        </div>
                        <select
                          aria-label={`演算子 ${index + 1}`}
                          className={controlClass}
                          value={condition.operator}
                          onChange={(event) => {
                            const operator = event.target
                              .value as RouteOperator;
                            change({
                              ...condition,
                              operator,
                              value: operatorHasValue(operator)
                                ? condition.value
                                : undefined,
                            });
                          }}
                        >
                          {operators.map((operator) => (
                            <option key={operator} value={operator}>
                              {routeOperatorLabel(
                                condition.source.type,
                                operator,
                              )}
                            </option>
                          ))}
                        </select>
                        {operatorHasValue(condition.operator) && (
                          <ComparisonValue
                            condition={condition}
                            choices={field?.options ?? []}
                            options={detail.options}
                            onChange={(value) =>
                              change({ ...condition, value })
                            }
                          />
                        )}
                      </div>
                    );
                  })}
                  {editing && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        const choice = sources[0];
                        if (choice)
                          update({
                            ...displayed,
                            conditions: [
                              ...displayed.conditions,
                              conditionFor(choice[1]),
                            ],
                          });
                      }}
                    >
                      <Plus />
                      条件を追加
                    </Button>
                  )}
                </section>
                {editing && (
                  <div className="flex flex-wrap gap-2 border-t pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        const copy = {
                          ...displayed,
                          id: crypto.randomUUID(),
                          name: displayed.name
                            ? `${displayed.name}（コピー）`
                            : "",
                        };
                        const index = steps.findIndex(
                          ({ id }) => id === displayed.id,
                        );
                        form.setValue(
                          "steps",
                          [
                            ...steps.slice(0, index + 1),
                            copy,
                            ...steps.slice(index + 1),
                          ],
                          { shouldDirty: true },
                        );
                        setActive(copy.id);
                      }}
                    >
                      <Copy />
                      ステップを複製
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        form.setValue(
                          "steps",
                          steps.filter(({ id }) => id !== displayed.id),
                          { shouldDirty: true },
                        );
                        setActive(null);
                      }}
                    >
                      <Trash2 />
                      ステップを削除
                    </Button>
                  </div>
                )}
              </fieldset>
            </CardContent>
          </Card>
        )}
      </div>
      {editing && (
        <>
          {form.formState.isSubmitted && !form.formState.isValid && (
            <p role="alert" className="text-sm text-destructive">
              ステップ名と承認者の指定を確認してください。
            </p>
          )}
          <Button type="submit" disabled={busy || !form.formState.isDirty}>
            下書きを保存
          </Button>
        </>
      )}
    </form>
  );
}

function MasterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { id: string; name: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="block space-y-1">
      <span>{label}</span>
      <select
        className={controlClass}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">選択してください</option>
        {value && !options.some(({ id }) => id === value) && (
          <option value={value}>無効な参照（{value}）</option>
        )}
        {options.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

function ComparisonValue({
  condition,
  choices,
  options,
  onChange,
}: {
  condition: ApprovalCondition;
  choices: string[];
  options: Options;
  onChange: (value: ApprovalCondition["value"]) => void;
}) {
  const comparisonId = useId();
  const { type } = condition.source;
  const value = condition.value;
  const reference = referenceTypes.find((reference) => reference === type);
  if (reference || type === "select")
    return (
      <MasterSelect
        label="比較値"
        value={typeof value === "string" ? value : ""}
        options={
          reference
            ? options[reference]
            : choices.map((name) => ({ id: name, name }))
        }
        onChange={(value) => onChange(value || undefined)}
      />
    );

  const numeric = type === "repeat" || valueCategory(type) === "number";
  const temporal: Partial<Record<FieldType, string>> = {
    date: "date",
    time: "time",
    datetime: "datetime-local",
  };
  let control: ReactNode;
  if (type === "textarea") {
    control = (
      <textarea
        id={comparisonId}
        className={controlClass}
        rows={2}
        value={String(value ?? "")}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  } else {
    control = (
      <Input
        id={comparisonId}
        type={numeric ? "number" : (temporal[type] ?? "text")}
        step={
          type === "integer" || type === "repeat"
            ? 1
            : numeric
              ? "any"
              : undefined
        }
        value={typeof value === "boolean" ? "" : (value ?? "")}
        onChange={(event) => {
          const input = event.target;
          onChange(
            numeric
              ? input.value
                ? input.valueAsNumber
                : undefined
              : input.value,
          );
        }}
      />
    );
  }
  return (
    <label htmlFor={comparisonId} className="block space-y-1">
      <span>比較値</span>
      {control}
    </label>
  );
}
