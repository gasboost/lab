import { AUTH_ERROR_CODES } from "@gasboost/auth/errors";
import { expect, it, vi } from "vitest";
import { approvalRouteTable } from "../../src/backend/infrastructure/approvalRouteTable";
import { employeeTable } from "../../src/backend/infrastructure/employeeTable";
import { requestFormTable } from "../../src/backend/infrastructure/requestFormTable";
import { SheetApprovalRouteRepository } from "../../src/backend/infrastructure/SheetApprovalRouteRepository";
import { authorization } from "../../src/backend/lib/auth";
import { db } from "../../src/backend/lib/db";
import { container } from "../../src/backend/lib/di";
import { sheetGateway, spreadsheetId } from "../../src/backend/lib/sheets";
import app from "../../src/backend/main";
import { authorizationTables } from "../../src/shared/tables";
import {
  dispatch,
  expenseFixture,
  field,
  id,
  saveExpenseFixture,
  step,
} from "../mocks/approvalRoute";
import { signIn } from "../mocks/signIn";

it("実Repositoryで作成・編集・複製・削除し、関連フォームと下書きを保持する", async () => {
  const actor = await signIn("総務担当者");
  const f = expenseFixture();
  const scope = container.createScope();
  const form = scope
    .resolve("createRequestForm")
    .execute(f.definition, actor.userId);
  const created = scope
    .resolve("createApprovalRoute")
    .execute(form.id, actor.userId);
  expect(() =>
    scope.resolve("createApprovalRoute").execute(form.id, actor.userId),
  ).toThrow("すでに");
  expect(() =>
    scope.resolve("deleteRequestForm").execute(form, actor.userId),
  ).toThrow("先に削除");
  const edited = scope
    .resolve("editApprovalRoute")
    .execute({ ...created, definition: f.route }, actor.userId);
  expect(() =>
    scope
      .resolve("editApprovalRoute")
      .execute({ ...created, definition: f.route }, actor.userId),
  ).toThrow("更新されました");
  expect(
    new SheetApprovalRouteRepository(db).find({ formId: form.id })[0],
  ).toMatchObject({
    formId: form.id,
    revision: edited.revision,
    status: "draft",
    draft: f.route,
    published: null,
  });

  const targetTotal = field("calculation", f.total.label);
  const target = scope
    .resolve("createRequestForm")
    .execute({ name: "別フォーム", fields: [targetTotal] }, actor.userId);
  const badTarget = scope
    .resolve("createRequestForm")
    .execute(
      { name: "型が異なる", fields: [field("integer", f.total.label)] },
      actor.userId,
    );
  expect(() =>
    scope
      .resolve("duplicateApprovalRoute")
      .execute({ ...edited, targetFormId: badTarget.id }, actor.userId),
  ).toThrow("特定できません");
  const copy = scope
    .resolve("duplicateApprovalRoute")
    .execute({ ...edited, targetFormId: target.id }, actor.userId);
  const detail = scope.resolve("getApprovalRoute").execute(copy.formId);
  expect(detail.draft.steps[2]?.conditions[0]?.source).toMatchObject({
    id: targetTotal.id,
  });
  expect(detail.published).toBeNull();
  expect(
    scope
      .resolve("listApprovalRoutes")
      .execute()
      .map(({ name, route }) => [name, route?.status]),
  ).toEqual([
    ["経費申請", "draft"],
    ["別フォーム", "draft"],
    ["型が異なる", undefined],
  ]);
  scope.resolve("deleteApprovalRoute").execute(copy, actor.userId);
  expect(
    new SheetApprovalRouteRepository(db).find({ formId: target.id }),
  ).toEqual([]);
  expect(scope.resolve("getRequestForm").execute(target.id).draft.name).toBe(
    "別フォーム",
  );
});

it("経費申請を公開定義で試算し、10万円未満・以上を判定する", async () => {
  const { metadata } = await signIn("総務担当者");
  const f = expenseFixture();
  saveExpenseFixture(f);
  const form = await dispatch("createRequestForm", f.definition, metadata);
  const route = await dispatch(
    "createApprovalRoute",
    { formId: form.id },
    metadata,
  );
  const draft = await dispatch(
    "editApprovalRoute",
    { ...route, definition: f.route },
    metadata,
  );
  const published = await dispatch("publishApprovalRoute", draft, metadata);
  expect(
    await dispatch("getRequestForm", { id: form.id }, metadata),
  ).toMatchObject({ status: "draft" });
  const liveForm = await dispatch("publishRequestForm", form, metadata);
  const view = { ...published, version: "published" } as const;
  expect(await dispatch("previewApprovalRoute", view, metadata)).toMatchObject({
    definition: f.route,
    warnings: [],
  });
  const applicantId = f.applicant.userId;
  expect(
    await dispatch("simulateApprovalRoute", { ...view, applicantId }, metadata),
  ).toMatchObject({
    formRevision: liveForm.revision,
    context: { options: {} },
    evaluation: null,
  });
  const simulate = (amount: number) =>
    dispatch(
      "simulateApprovalRoute",
      {
        ...view,
        applicantId,
        formRevision: liveForm.revision,
        inputs: {
          values: { [f.expense.id]: amount, [f.units.id]: 1, [f.total.id]: 0 },
          rows: {},
        },
      },
      metadata,
    );
  expect((await simulate(99999)).evaluation).toMatchObject({
    status: "ready",
    calculations: [{ value: 99999 }],
    steps: [
      { status: "ready", approvers: [{ id: f.manager.userId }] },
      { status: "ready", approvers: [{ id: f.accountant.userId }] },
      { status: "skipped", approvers: [] },
    ],
  });
  expect((await simulate(100000)).evaluation?.steps[2]).toMatchObject({
    status: "ready",
    approvers: [{ id: f.chief.userId }],
    conditions: [{ matched: true }],
  });
  const edited = await dispatch(
    "editApprovalRoute",
    { ...published, definition: { description: "空の下書き", steps: [] } },
    metadata,
  );
  expect(
    await dispatch("getApprovalRoute", { formId: route.formId }, metadata),
  ).toMatchObject({
    status: "published",
    published: f.route,
    draft: { steps: [] },
  });
  const retired = await dispatch("retireApprovalRoute", edited, metadata);
  expect(
    await dispatch("getRequestForm", { id: form.id }, metadata),
  ).toMatchObject({ status: "published" });
  await expect(
    dispatch("deleteApprovalRoute", retired, metadata),
  ).rejects.toThrow("APPROVAL_ROUTE_WAS_PUBLISHED");
  const republished = await dispatch(
    "republishApprovalRoute",
    retired,
    metadata,
  );
  expect(
    await dispatch(
      "previewApprovalRoute",
      { ...republished, version: "published" },
      metadata,
    ),
  ).toMatchObject({
    definition: { steps: [] },
  });
});

it("フォーム側と経路側の公開を検証し、無効マスタを警告して再公開を拒否する", async () => {
  const { metadata } = await signIn("総務担当者");
  const f = expenseFixture();
  saveExpenseFixture(f);
  const form = await dispatch("createRequestForm", f.definition, metadata);
  const liveForm = await dispatch("publishRequestForm", form, metadata);
  const route = await dispatch(
    "createApprovalRoute",
    { formId: form.id },
    metadata,
  );
  const positionStep = step(
    "経理確認",
    [{ key: id(), kind: "position", id: f.clerk.id }],
    { conditions: f.route.steps[2]?.conditions },
  );
  const draft = await dispatch(
    "editApprovalRoute",
    { ...route, definition: { description: "", steps: [positionStep] } },
    metadata,
  );
  const published = await dispatch("publishApprovalRoute", draft, metadata);
  const changedForm = await dispatch(
    "editRequestForm",
    { ...liveForm, definition: { name: "経費申請", fields: [f.expense] } },
    metadata,
  );
  await expect(
    dispatch("publishRequestForm", changedForm, metadata),
  ).rejects.toThrow("INCOMPATIBLE_APPROVAL_ROUTE");

  const newField = field("number", "追加金額");
  await dispatch(
    "editRequestForm",
    {
      ...changedForm,
      definition: { name: "経費申請", fields: [f.expense, newField] },
    },
    metadata,
  );
  const editedRoute = await dispatch(
    "editApprovalRoute",
    {
      ...published,
      definition: {
        description: "",
        steps: [
          {
            ...positionStep,
            conditions: [
              {
                key: id(),
                source: { kind: "field", id: newField.id, type: "number" },
                operator: "gte",
                value: 10,
              },
            ],
          },
        ],
      },
    },
    metadata,
  );
  await expect(
    dispatch("publishApprovalRoute", editedRoute, metadata),
  ).rejects.toThrow("INVALID_APPROVAL_ROUTE");

  // A direct reference must not block master retirement or mutate the live route.
  const referenced = step("元社員確認", [
    { key: id(), kind: "employee", id: f.applicant.userId },
  ]);
  const editedAgain = await dispatch(
    "editApprovalRoute",
    { ...editedRoute, definition: { description: "", steps: [referenced] } },
    metadata,
  );
  const masterRef = await dispatch(
    "publishApprovalRoute",
    editedAgain,
    metadata,
  );
  await app.dispatch(
    "retireEmployee",
    { userId: f.applicant.userId },
    metadata,
  );
  const detail = await dispatch(
    "getApprovalRoute",
    { formId: form.id },
    metadata,
  );
  expect(detail.published).toMatchObject({ steps: [referenced] });
  expect(detail.publishedWarnings).toEqual([
    expect.stringContaining("無効なマスタ参照"),
  ]);
  const retired = await dispatch("retireApprovalRoute", masterRef, metadata);
  await expect(
    dispatch("republishApprovalRoute", retired, metadata),
  ).rejects.toThrow("INVALID_APPROVAL_ROUTE");
});

it("同一フォームへの同時作成と、フォーム・経路の競合する公開は片方だけ成功する", async () => {
  const { metadata } = await signIn("総務担当者");
  const f = expenseFixture();
  saveExpenseFixture(f);
  const form = await dispatch("createRequestForm", f.definition, metadata);
  const live = await dispatch("publishRequestForm", form, metadata);
  const creations = await Promise.allSettled([
    dispatch("createApprovalRoute", { formId: form.id }, metadata),
    dispatch("createApprovalRoute", { formId: form.id }, metadata),
  ]);
  expect(creations.map(({ status }) => status).sort()).toEqual([
    "fulfilled",
    "rejected",
  ]);
  const { revision } = await dispatch(
    "getApprovalRoute",
    { formId: form.id },
    metadata,
  );
  const edit = await dispatch(
    "editApprovalRoute",
    { formId: form.id, revision, definition: f.route },
    metadata,
  );
  const next = await dispatch(
    "editRequestForm",
    { ...live, definition: { name: f.definition.name, fields: [f.expense] } },
    metadata,
  );
  const publications = await Promise.allSettled([
    dispatch("publishApprovalRoute", edit, metadata),
    dispatch("publishRequestForm", next, metadata),
  ]);
  expect(publications.map(({ status }) => status).sort()).toEqual([
    "fulfilled",
    "rejected",
  ]);
});

it("承認経路一覧は必要テーブルを1バッチで読み、ロール権限と利用資格を通る", async () => {
  const { metadata } = await signIn("総務担当者");
  using batch = vi.spyOn(sheetGateway, "readMany");
  using read = vi.spyOn(sheetGateway, "read");
  await dispatch("listApprovalRoutes", undefined, metadata);
  expect(batch.mock.calls).toEqual([
    [
      [
        authorizationTables.role.name,
        authorizationTables.permission.name,
        employeeTable.name,
        approvalRouteTable.name,
        requestFormTable.name,
      ].map((sheetName) => ({ dbId: spreadsheetId, sheetName })),
    ],
  ]);
  expect(read).not.toHaveBeenCalled();
});

const approvalOperations = [
  "listApprovalRoutes",
  "getApprovalRoute",
  "createApprovalRoute",
  "editApprovalRoute",
  "duplicateApprovalRoute",
  "publishApprovalRoute",
  "retireApprovalRoute",
  "republishApprovalRoute",
  "deleteApprovalRoute",
  "previewApprovalRoute",
  "simulateApprovalRoute",
];

it.each(approvalOperations)(
  "%s は独立した操作権限を要求する",
  async (operation) => {
    const actor = await signIn();
    await authorization.permission.allow(
      actor.userId,
      operation === "listApprovalRoutes"
        ? "approvalRoutes:preview"
        : "approvalRoutes:list",
    );
    await expect(
      app.dispatch(operation, undefined, actor.metadata),
    ).rejects.toThrow(AUTH_ERROR_CODES.FORBIDDEN);
  },
);

it("入力境界で不正なステップとシミュレーション入力を拒否する", async () => {
  const { metadata } = await signIn("総務担当者");
  const formId = id();
  const revision = id();
  await expect(
    app.dispatch(
      "editApprovalRoute",
      {
        formId,
        revision,
        definition: { description: "", steps: [step("", [])] },
      },
      metadata,
    ),
  ).rejects.toThrow("INVALID_APPROVAL_ROUTE_INPUT");
  await expect(
    app.dispatch(
      "simulateApprovalRoute",
      {
        formId,
        revision,
        version: "draft",
        inputs: { values: {}, rows: {} },
      },
      metadata,
    ),
  ).rejects.toThrow("INVALID_APPROVAL_ROUTE_INPUT");
});

it("シミュレーションは申請者ごとの社員参照範囲を通常項目と明細の両方に適用する", async () => {
  const { metadata } = await signIn("総務担当者");
  const fixture = expenseFixture();
  saveExpenseFixture(fixture);
  const scope = { scope: "sameOrganization" } as const;
  const employee = field("employee", "担当者", { reference: scope });
  const child = field("employee", "明細担当者", { reference: scope });
  const repeatId = id();
  const form = await dispatch(
    "createRequestForm",
    {
      name: "担当者の申請",
      fields: [
        employee,
        {
          id: repeatId,
          label: "明細",
          description: "",
          required: false,
          type: "repeat",
          children: [child],
        },
      ],
    },
    metadata,
  );
  const created = await dispatch(
    "createApprovalRoute",
    { formId: form.id },
    metadata,
  );
  const route = await dispatch(
    "editApprovalRoute",
    {
      ...created,
      definition: {
        description: "",
        steps: [
          step("所属長", [{ key: id(), kind: "manager" }], {
            conditions: [
              {
                key: id(),
                operator: "eq",
                source: { kind: "field", id: employee.id, type: "employee" },
                value: fixture.manager.userId,
              },
            ],
          }),
        ],
      },
    },
    metadata,
  );
  const simulate = (topLevelId: string, initialId: string, editedId: string) =>
    dispatch(
      "simulateApprovalRoute",
      {
        ...route,
        version: "draft",
        applicantId: fixture.applicant.userId,
        formRevision: form.revision,
        inputs: {
          values: { [employee.id]: topLevelId },
          rows: {
            [repeatId]: {
              nextIndex: 2,
              removed: [],
              initialValues: { [child.id]: initialId },
              edited: { "1": { [child.id]: editedId } },
            },
          },
        },
      },
      metadata,
    );

  const valid = fixture.manager.userId;
  expect(
    (await simulate(valid, valid, valid)).evaluation?.steps[0],
  ).toMatchObject({
    status: "ready",
    conditions: [{ matched: true }],
  });
  for (const invalid of [
    fixture.accountant.userId,
    fixture.inactive.userId,
    id(),
  ]) {
    await expect(simulate(invalid, valid, valid)).rejects.toThrow(
      "INVALID_SIMULATION_VALUES",
    );
    await expect(simulate(valid, invalid, valid)).rejects.toThrow(
      "INVALID_SIMULATION_VALUES",
    );
    await expect(simulate(valid, valid, invalid)).rejects.toThrow(
      "INVALID_SIMULATION_VALUES",
    );
  }
});
