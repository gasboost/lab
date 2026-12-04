import { describe, expect, it } from "vitest";
import { ApprovalRoute } from "../../src/backend/domain/ApprovalRoute";
import {
  ApprovalConditionEvaluation,
  ApprovalDirectory,
  ApprovalFormValues,
  ApprovalRouteEvaluation,
  ApprovalRouteForm,
} from "../../src/backend/domain/ApprovalRouteRules";
import type { RouteOperator } from "../../src/shared/approvalRoute";
import type { FieldType, FieldValue } from "../../src/shared/requestForm";
import { expenseFixture, field, id, step } from "../mocks/approvalRoute";

describe("承認経路の状態", () => {
  it("公開・廃止後も定義を保持し、下書き編集では公開定義を動かさない", () => {
    const fixture = expenseFixture();
    const original = fixture.route;
    const route = new ApprovalRoute(id(), id(), original);
    const snapshot = route.draft;
    original.steps[0]?.approvers.pop();
    expect(route.draft).toEqual(snapshot);
    route.checkDeletable();
    route.publish(id(), false, () => []);
    route.edit({ description: "変更後", steps: [] }, id());
    expect(route.published).toEqual(snapshot);
    expect(() => route.checkDeletable()).toThrow("公開したことのある");
    route.retire(id());
    expect(() => route.publish(id(), false, () => [])).toThrow("公開操作");
    expect(() => route.publish(id(), true, () => ["検証エラー"])).toThrow(
      "検証エラー",
    );
    expect(route).toMatchObject({ status: "retired", published: snapshot });
    route.publish(id(), true, () => []);
    expect(route.published).toEqual(route.draft);
  });
});

describe("承認者解決", () => {
  it("6種類を解決し、直接所属、上位組織フォールバック、退職者除外、重複排除を適用する", () => {
    const f = expenseFixture();
    const directory = new ApprovalDirectory(
      f.employees,
      [f.sales, f.section, f.finance],
      [f.office],
      [f.clerk, f.president],
    );
    const applicant = f.applicant;
    const cases = [
      [
        directory.resolve(
          { key: id(), kind: "employee", id: f.manager.userId },
          applicant,
        ),
        [f.manager],
      ],
      [
        directory.resolve(
          { key: id(), kind: "position", id: f.president.id },
          applicant,
        ),
        [f.chief],
      ],
      [
        directory.resolve(
          { key: id(), kind: "organization", id: f.sales.id },
          applicant,
        ),
        [f.departmentManager, f.chief],
      ],
      [
        directory.resolve(
          {
            key: id(),
            kind: "organizationPosition",
            organizationId: f.section.id,
            positionId: f.clerk.id,
          },
          applicant,
        ),
        [f.applicant, f.manager],
      ],
      [
        directory.resolve({ key: id(), kind: "manager" }, applicant),
        [f.manager],
      ],
      [
        directory.resolve({ key: id(), kind: "parentManager" }, applicant),
        [f.departmentManager],
      ],
      [
        directory.resolve(
          { key: id(), kind: "parentManager" },
          f.departmentManager,
        ),
        [f.departmentManager],
      ],
    ];
    for (const [actual, expected] of cases) expect(actual).toEqual(expected);
    const grouped = step(
      "確認",
      [
        { key: id(), kind: "manager" },
        { key: id(), kind: "employee", id: f.inactive.userId },
        { key: id(), kind: "organization", id: f.section.id },
      ],
      { approval: "or" },
    );
    expect(
      new ApprovalRouteEvaluation(directory).evaluate(
        { description: "", steps: [grouped] },
        applicant,
        {},
      ).steps[0],
    ).toMatchObject({
      approval: "or",
      status: "ready",
      approvers: [
        { id: f.manager.userId, isApplicant: false },
        { id: applicant.userId, isApplicant: true },
      ],
    });
  });

  it("ANDとORで条件を結合し、実行ステップの承認者が0人ならブロックする", () => {
    const f = expenseFixture();
    const evaluation = new ApprovalRouteEvaluation(
      new ApprovalDirectory(
        f.employees,
        [f.sales, f.section],
        [f.office],
        [f.clerk],
      ),
    );
    const conditions = [
      {
        key: id(),
        source: { kind: "applicant", type: "organization" },
        operator: "eq",
        value: f.section.id,
      },
      {
        key: id(),
        source: { kind: "applicant", type: "organization" },
        operator: "eq",
        value: f.sales.id,
      },
    ] as const;
    const blocked = step(
      "退職者",
      [{ key: id(), kind: "employee", id: f.inactive.userId }],
      { conditionJoin: "or", conditions: [...conditions] },
    );
    const skipped = { ...blocked, id: id(), conditionJoin: "and" } as const;
    const evaluate = (steps: (typeof blocked)[]) =>
      evaluation.evaluate({ description: "", steps }, f.applicant, {});
    expect(evaluate([skipped, blocked])).toMatchObject({
      status: "blocked",
      steps: [
        {
          status: "skipped",
          conditions: [{ matched: true }, { matched: false }],
        },
        { status: "unresolved", error: "有効な承認者が見つかりません。" },
      ],
    });
    expect(evaluate([skipped]).status).toBe("automatic");
    expect(evaluate([]).status).toBe("automatic");
  });
});

describe("型別条件", () => {
  const cases: [
    FieldType,
    RouteOperator,
    FieldValue | undefined,
    FieldValue | undefined,
    boolean,
  ][] = [
    ["text", "contains", "申請書", "申請", true],
    ["textarea", "excludes", "申請\n書", "稟議", true],
    ["text", "starts", "abc", "a", true],
    ["text", "ends", "abc", "a", false],
    ["text", "ne", undefined, "申請", false],
    ["text", "absent", "", undefined, true],
    ["integer", "gte", 100000, 100000, true],
    ["number", "lt", 0.3, 0.4, true],
    ["calculation", "gt", 0.3, 0.3, false],
    ["date", "lt", "2026-12-04", "2026-12-05", true],
    ["time", "lte", "09:30", "09:30", true],
    ["datetime", "gt", "2026-12-05T09:30", "2026-12-04T12:00", true],
    ["select", "eq", "全日", "全日", true],
    ["boolean", "false", false, undefined, true],
    ["boolean", "true", undefined, undefined, false],
    ["boolean", "present", false, undefined, true],
    ["employee", "eq", "employee-id", "employee-id", true],
    ["office", "ne", "office-1", "office-2", true],
    ["position", "eq", "position-1", "position-2", false],
    ["repeat", "eq", 0, 0, true],
    ["repeat", "absent", 0, undefined, true],
    ["file", "attached", 1, undefined, true],
    ["file", "unattached", undefined, undefined, true],
  ];
  it.each(cases)(
    "%s %s（%s, %s）= %s",
    (type, operator, input, value, matches) => {
      expect(
        new ApprovalConditionEvaluation({
          key: id(),
          source: { kind: "field", id: id(), type },
          operator,
          value,
        }).matches(input),
      ).toBe(matches);
    },
  );

  it("繰り返し件数と既存の計算を使用し、繰り返し内部項目の直接参照を拒否する", () => {
    const child = field("number", "明細金額");
    const repeat = {
      ...field("number", "明細"),
      type: "repeat" as const,
      children: [child],
    };
    const total = field("calculation", "合計", {
      formula: { operation: "sum", repeatId: repeat.id, childId: child.id },
    });
    const definition = { name: "明細申請", fields: [repeat, total] };
    const values = new ApprovalFormValues(definition.fields, {});
    const detail = {
      nextIndex: 4,
      removed: [1],
      edited: { 3: { [child.id]: 0.1 } },
      initialValues: { [child.id]: 0.2 },
    };
    expect(
      values.resolve({ [total.id]: 999999 }, { [repeat.id]: detail }),
    ).toMatchObject({
      comparable: { [repeat.id]: 3, [total.id]: 0.5 },
      calculations: [{ id: total.id, value: 0.5 }],
    });
    const invalid = step("経理", [{ key: id(), kind: "manager" }], {
      conditions: [
        {
          key: id(),
          source: { kind: "field", type: "number", id: child.id },
          operator: "gte",
          value: 1,
        },
      ],
    });
    expect(
      new ApprovalRouteForm(definition).errors({
        description: "",
        steps: [invalid],
      }),
    ).not.toHaveLength(0);
  });
});
