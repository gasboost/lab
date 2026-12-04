import { z } from "zod";
import {
  type FieldType,
  fieldType,
  fieldValue,
  referenceTypes,
} from "./requestForm";

export const approverLabels = {
  employee: "特定社員",
  position: "特定役職",
  organization: "特定組織",
  organizationPosition: "特定組織＋役職",
  manager: "所属組織責任者",
  parentManager: "上位組織責任者",
} as const;

export const approver = z.discriminatedUnion("kind", [
  z.strictObject({
    key: z.uuid(),
    kind: z.enum(referenceTypes).exclude(["office"]),
    id: z.uuid(),
  }),
  z.strictObject({
    key: z.uuid(),
    kind: z.literal("organizationPosition"),
    organizationId: z.uuid(),
    positionId: z.uuid(),
  }),
  z.strictObject({ key: z.uuid(), kind: z.enum(["manager", "parentManager"]) }),
]);

export const conditionSource = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("field"), id: z.uuid(), type: fieldType }),
  z.strictObject({
    kind: z.literal("applicant"),
    type: z.enum(referenceTypes),
  }),
]);

export const operatorLabels = {
  eq: "等しい",
  ne: "等しくない",
  lt: "より小さい",
  lte: "以下",
  gt: "より大きい",
  gte: "以上",
  contains: "含む",
  excludes: "含まない",
  starts: "前方一致",
  ends: "後方一致",
  true: "真",
  false: "偽",
  attached: "添付あり",
  unattached: "添付なし",
  present: "入力あり",
  absent: "入力なし",
} as const;

export const routeOperator = z.custom<keyof typeof operatorLabels>(
  (value) => typeof value === "string" && Object.hasOwn(operatorLabels, value),
);
export type RouteOperator = keyof typeof operatorLabels;
const equality = ["eq", "ne"] as const;
const ordered = [...equality, "lt", "lte", "gt", "gte"] as const;

export function routeOperators(type: FieldType): RouteOperator[] {
  const presence = ["present", "absent"] as const;
  switch (type) {
    case "text":
    case "textarea":
      return [
        ...equality,
        "contains",
        "excludes",
        "starts",
        "ends",
        ...presence,
      ];
    case "integer":
    case "number":
    case "date":
    case "time":
    case "datetime":
    case "repeat":
    case "calculation":
      return [...ordered, ...presence];
    case "boolean":
      return ["true", "false", ...presence];
    case "file":
      return ["attached", "unattached", ...presence];
    default:
      return [...equality, ...presence];
  }
}

export function operatorHasValue(operator: RouteOperator) {
  return !(
    [
      "true",
      "false",
      "attached",
      "unattached",
      "present",
      "absent",
    ] as RouteOperator[]
  ).includes(operator);
}

export function routeOperatorLabel(type: FieldType, operator: RouteOperator) {
  if (type === "date" || type === "time" || type === "datetime") {
    if (operator === "lt") return "より前";
    if (operator === "lte") return "以前";
    if (operator === "gt") return "より後";
    if (operator === "gte") return "以後";
  }
  return operatorLabels[operator];
}

export const approvalCondition = z.strictObject({
  key: z.uuid(),
  source: conditionSource,
  operator: routeOperator,
  value: fieldValue.optional(),
});

const join = z.enum(["and", "or"]);
export const approvalStep = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1, "ステップ名を入力してください。"),
  description: z.string(),
  approval: join,
  approvers: z.array(approver).min(1, "承認者の指定が必要です。"),
  conditionJoin: join,
  conditions: z.array(approvalCondition),
});
export const approvalRouteDefinition = z
  .strictObject({
    description: z.string(),
    steps: z.array(approvalStep),
  })
  .refine(
    ({ steps }) =>
      new Set(steps.map(({ id }) => id)).size === steps.length &&
      steps.every(
        ({ approvers, conditions }) =>
          new Set(approvers.map(({ key }) => key)).size === approvers.length &&
          new Set(conditions.map(({ key }) => key)).size === conditions.length,
      ),
    { message: "ステップ、承認者指定、条件の識別子が重複しています。" },
  );
export type ApprovalRouteDefinition = z.infer<typeof approvalRouteDefinition>;
export type ApprovalStep = z.infer<typeof approvalStep>;
export type ApprovalCondition = z.infer<typeof approvalCondition>;
export type Approver = z.infer<typeof approver>;
