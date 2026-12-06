import { Button } from "@/components/ui/button";
import type { AppType } from "../../../backend/main";
import type { Audience } from "../../../shared/requestForm";
import { controlClass } from "./FieldEditor";

type Options = AppType["listRequestFormAudienceOptions"]["result"];
const labels = {
  employee: "社員",
  organization: "組織",
  office: "拠点",
  position: "役職",
} as const;
const kinds = Object.keys(labels) as (keyof typeof labels)[];

export function FormAudienceFields({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value?: Audience;
  options?: Options;
  onChange: (value: Audience) => void;
}) {
  const scope = value ?? { join: "and" as const, conditions: [] };
  const first = kinds.find((kind) => options?.[kind].length);
  return (
    <fieldset className="space-y-2 rounded-md border p-3">
      <legend className="px-1 font-medium">{label}</legend>
      {scope.conditions.length === 0 ? (
        <p className="text-sm">全社員</p>
      ) : (
        <label className="grid gap-1 text-sm">
          条件の組み合わせ
          <select
            className={controlClass}
            value={scope.join}
            onChange={(event) =>
              onChange({
                ...scope,
                join: event.target.value === "or" ? "or" : "and",
              })
            }
          >
            <option value="and">すべての条件（AND）</option>
            <option value="or">いずれかの条件（OR）</option>
          </select>
        </label>
      )}
      {scope.conditions.map((condition, index) => {
        const choices = options?.[condition.kind] ?? [];
        const replace = (next: Audience["conditions"][number]) =>
          onChange({
            ...scope,
            conditions: scope.conditions.map((entry, i) =>
              i === index ? next : entry,
            ),
          });
        return (
          // Rows are controlled and carry no local state.
          // biome-ignore lint/suspicious/noArrayIndexKey: Multiple identical audience conditions can be edited independently.
          <div className="flex flex-wrap items-end gap-2" key={index}>
            <label className="grid gap-1 text-sm">
              条件 {index + 1} の種類
              <select
                className={controlClass}
                value={condition.kind}
                onChange={(event) => {
                  const kind = kinds.find(
                    (entry) => entry === event.target.value,
                  );
                  const target = kind && options?.[kind][0];
                  if (kind && target) replace({ kind, id: target.id });
                }}
              >
                {kinds.map((kind) => (
                  <option
                    key={kind}
                    value={kind}
                    disabled={
                      kind !== condition.kind && !options?.[kind].length
                    }
                  >
                    {labels[kind]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              条件 {index + 1} の対象
              <select
                className={controlClass}
                value={condition.id}
                onChange={(event) =>
                  replace({ ...condition, id: event.target.value })
                }
              >
                {!choices.some(({ id }) => id === condition.id) && (
                  <option value={condition.id}>
                    現在の対象 ({condition.id})
                  </option>
                )}
                {choices.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                onChange({
                  ...scope,
                  conditions: scope.conditions.filter((_, i) => i !== index),
                })
              }
            >
              条件を削除
            </Button>
          </div>
        );
      })}
      <Button
        type="button"
        variant="outline"
        disabled={!first}
        onClick={() => {
          const target = first && options?.[first][0];
          if (first && target)
            onChange({
              ...scope,
              conditions: [...scope.conditions, { kind: first, id: target.id }],
            });
        }}
      >
        条件を追加
      </Button>
    </fieldset>
  );
}
