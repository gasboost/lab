import { expect, it, vi } from "vitest";
import { authorization } from "../../src/backend/lib/auth";
import { sheetGateway } from "../../src/backend/lib/sheets";
import { dispatch, field, id, step } from "../mocks/approvalRoute";
import { publish, requestFixture } from "../mocks/request";

it("lists only published and scoped forms, saves an incomplete draft, and reopens compatible input under the latest definition", async () => {
  const { manager, applicant, outsider, fixture } = await requestFixture();
  const reason = field("text", "目的", { required: true });
  const option = field("select", "選択", { options: ["旧", "新"] });
  const definition = {
    name: "出張",
    description: "出張の申請",
    audience: {
      join: "and" as const,
      conditions: [
        { kind: "office" as const, id: fixture.office.id },
        { kind: "organization" as const, id: fixture.section.id },
      ],
    },
    fields: [reason, fixture.expense, option],
  };
  const unpublished = await dispatch(
    "createRequestForm",
    { name: "経路のないフォーム", fields: [reason] },
    manager.metadata,
  );
  await dispatch("publishRequestForm", unpublished, manager.metadata);
  const { form } = await publish(
    definition,
    { description: "", steps: [] },
    manager,
  );

  expect(
    await dispatch(
      "listRequestFormAudienceOptions",
      undefined,
      manager.metadata,
    ),
  ).toMatchObject({
    organization: expect.arrayContaining([
      { id: fixture.section.id, name: fixture.section.name },
    ]),
  });
  expect(
    await dispatch("listAvailableRequestForms", undefined, outsider.metadata),
  ).toEqual([]);
  await expect(
    dispatch(
      "prepareRequest",
      { formId: form.id, applicantId: outsider.userId },
      outsider.metadata,
    ),
  ).rejects.toThrow("REQUEST_FORM_UNAVAILABLE");
  expect(
    await dispatch("listAvailableRequestForms", undefined, applicant.metadata),
  ).toEqual([
    {
      id: form.id,
      name: "出張",
      description: "出張の申請",
      applicants: [
        { id: applicant.userId, name: applicant.user.name, self: true },
      ],
    },
  ]);
  const { target } = await dispatch(
    "prepareRequest",
    { formId: form.id, applicantId: applicant.userId },
    applicant.metadata,
  );
  expect(await dispatch("listRequests", undefined, applicant.metadata)).toEqual(
    [],
  );
  const input = {
    values: { [fixture.expense.id]: 0, [option.id]: "旧" },
    rows: {},
  };
  const saved = await dispatch(
    "saveRequestDraft",
    { target, input },
    applicant.metadata,
  );
  expect(await dispatch("listRequests", undefined, outsider.metadata)).toEqual(
    [],
  );
  await expect(
    dispatch("getRequest", { id: saved.id }, outsider.metadata),
  ).rejects.toThrow("REQUEST_NOT_FOUND");
  await expect(
    dispatch(
      "saveRequestDraft",
      { target: { id: saved.id, revision: saved.revision }, input },
      outsider.metadata,
    ),
  ).rejects.toThrow("REQUEST_NOT_FOUND");

  const changed = await dispatch(
    "editRequestForm",
    {
      ...form,
      definition: {
        ...definition,
        name: "出張（新版）",
        fields: [reason, fixture.expense, { ...option, options: ["新"] }],
      },
    },
    manager.metadata,
  );
  await dispatch("publishRequestForm", changed, manager.metadata);
  const current = await dispatch(
    "getRequest",
    { id: saved.id },
    applicant.metadata,
  );
  expect(current.definition?.name).toBe("出張（新版）");
  expect(current.input.values).toEqual({ [fixture.expense.id]: 0 });
  expect(current.submission).toBeNull();
  await dispatch(
    "deleteRequestDraft",
    { id: saved.id, revision: saved.revision },
    applicant.metadata,
  );
  expect(await dispatch("listRequests", undefined, applicant.metadata)).toEqual(
    [],
  );
});

it("requires both permission and scope for proxy application and authorizes the applicant and proxy creator independently", async () => {
  const { applicant, manager, outsider, fixture } = await requestFixture();
  const master = field("employee", "申請者と同じ所属", {
    reference: { scope: "sameOrganization" },
  });
  const { form } = await publish(
    {
      name: "代理経費",
      proxy: {
        enabled: true,
        audience: {
          join: "or",
          conditions: [
            { kind: "organization", id: fixture.section.id },
            { kind: "employee", id: fixture.chief.userId },
          ],
        },
      },
      fields: [master],
    },
    { description: "", steps: [] },
    manager,
  );
  const selection = { formId: form.id, applicantId: applicant.userId };
  await expect(
    dispatch("prepareRequest", selection, manager.metadata),
  ).rejects.toThrow("FORBIDDEN");
  PropertiesService.getScriptProperties().setProperty(
    "WORKFLOW_REQUEST_SCOPES",
    JSON.stringify({
      roles: {
        総務担当者: {
          proxy: [{ kind: "organizationTree", value: fixture.sales.id }],
        },
      },
    }),
  );
  await expect(
    dispatch("prepareRequest", selection, outsider.metadata),
  ).rejects.toThrow("FORBIDDEN");
  const { target, context } = await dispatch(
    "prepareRequest",
    selection,
    manager.metadata,
  );
  expect(context.options[master.id]).toEqual(
    expect.arrayContaining([
      { id: applicant.userId, name: applicant.user.name },
    ]),
  );
  expect(context.options[master.id]).not.toEqual(
    expect.arrayContaining([{ id: manager.userId, name: manager.user.name }]),
  );
  const input = { values: { [master.id]: applicant.userId }, rows: {} };
  const saved = await dispatch(
    "saveRequestDraft",
    { target, input },
    manager.metadata,
  );
  expect(
    await dispatch("getRequest", { id: saved.id }, applicant.metadata),
  ).toMatchObject({
    createdBy: manager.userId,
    applicantId: applicant.userId,
    canEdit: true,
    canSubmit: true,
  });
  const editTarget = { id: saved.id, revision: saved.revision };
  await dispatch(
    "submitRequest",
    { target: editTarget, input },
    applicant.metadata,
  );
  expect(
    await dispatch("getRequest", { id: saved.id }, manager.metadata),
  ).toMatchObject({
    approval: "approved",
    submission: {
      submittedBy: applicant.userId,
      snapshot: {
        referenceNames: {
          [master.id]: { [applicant.userId]: applicant.user.name },
        },
      },
    },
  });
});

it("rejects stale revisions and duplicate submissions, writes snapshots once, and stops pending approval on cancellation", async () => {
  const { manager, applicant, outsider, fixture } = await requestFixture();
  const note = field("text", "備考", { required: true });
  const paid = field("boolean", "支払済み", { required: true });
  const definition = {
    ...fixture.definition,
    fields: [...fixture.definition.fields, note, paid],
  };
  const { form, route } = await publish(definition, fixture.route, manager);
  const { target } = await dispatch(
    "prepareRequest",
    { formId: form.id, applicantId: applicant.userId },
    applicant.metadata,
  );
  const first = await dispatch(
    "saveRequestDraft",
    { target, input: { values: {}, rows: {} } },
    applicant.metadata,
  );
  const old = { id: first.id, revision: first.revision };
  const input = {
    values: {
      [fixture.expense.id]: 0,
      [fixture.units.id]: 1,
      [fixture.total.id]: 500000,
      [note.id]: "検証",
      [paid.id]: false,
    },
    rows: {},
  };
  const updated = await dispatch(
    "saveRequestDraft",
    { target: old, input },
    applicant.metadata,
  );
  await expect(
    dispatch("saveRequestDraft", { target: old, input }, applicant.metadata),
  ).rejects.toThrow("STALE_REQUEST");
  const savedTarget = { id: updated.id, revision: updated.revision };
  await expect(
    dispatch(
      "submitRequest",
      { target: savedTarget, input: { values: {}, rows: {} } },
      applicant.metadata,
    ),
  ).rejects.toThrow(/備考[\s\S]*支払済み/);
  expect(
    await dispatch("getRequest", { id: first.id }, applicant.metadata),
  ).toMatchObject({ status: "draft", revision: updated.revision });
  const failure = vi
    .spyOn(sheetGateway, "update")
    .mockImplementationOnce(() => {
      throw new Error("simulated persistence failure");
    });
  try {
    await expect(
      dispatch(
        "submitRequest",
        { target: savedTarget, input },
        applicant.metadata,
      ),
    ).rejects.toThrow();
  } finally {
    failure.mockRestore();
  }
  expect(
    await dispatch("getRequest", { id: first.id }, applicant.metadata),
  ).toMatchObject({ status: "draft", submission: null });
  const submitted = await dispatch(
    "submitRequest",
    { target: savedTarget, input },
    applicant.metadata,
  );
  await expect(
    dispatch(
      "submitRequest",
      { target: savedTarget, input },
      applicant.metadata,
    ),
  ).rejects.toThrow("REQUEST_NOT_DRAFT");
  await expect(
    dispatch(
      "cancelRequest",
      { id: first.id, revision: submitted.revision },
      outsider.metadata,
    ),
  ).rejects.toThrow("REQUEST_NOT_FOUND");
  const before = await dispatch(
    "getRequest",
    { id: first.id },
    applicant.metadata,
  );
  expect(before).toMatchObject({
    status: "submitted",
    input: { values: { [fixture.total.id]: 0, [paid.id]: false } },
    submission: {
      snapshot: {
        form: definition,
        route: fixture.route,
        applicant: {
          organization: { id: fixture.section.id, name: fixture.section.name },
        },
      },
      steps: [
        { status: "pending" },
        { status: "waiting" },
        { status: "skipped", reason: "condition", approvers: [] },
      ],
    },
  });
  const changed = await dispatch(
    "editRequestForm",
    { ...form, definition: { ...definition, name: "後日の名称" } },
    manager.metadata,
  );
  await dispatch("publishRequestForm", changed, manager.metadata);
  const reroute = await dispatch(
    "editApprovalRoute",
    { ...route, definition: { description: "変更", steps: [] } },
    manager.metadata,
  );
  await dispatch("publishApprovalRoute", reroute, manager.metadata);
  const cancelled = await dispatch(
    "cancelRequest",
    { id: first.id, revision: submitted.revision, reason: "  入力の誤り  " },
    applicant.metadata,
  );
  expect(cancelled.revision).not.toBe(submitted.revision);
  const after = await dispatch(
    "getRequest",
    { id: first.id },
    applicant.metadata,
  );
  expect(after.submission?.snapshot).toEqual(before.submission?.snapshot);
  expect(after).toMatchObject({
    status: "submitted",
    canCancel: false,
    cancellation: { by: applicant.userId, reason: "入力の誤り" },
    submission: {
      steps: [
        { status: "waiting", approvers: [{ status: "waiting" }] },
        { status: "waiting" },
        { status: "skipped" },
      ],
    },
  });
});

it("persists complete Unicode snapshots exceeding a cell and keeps explicit blank values", async () => {
  const { manager, applicant } = await requestFixture();
  const note = field("text", "メモ");
  const description = "💡あ".repeat(13_000);
  const definition = { name: "大きい定義", fields: [note], description };
  const approval = { description: "経路".repeat(21_000), steps: [] };
  const { form } = await publish(definition, approval, manager);
  const { target } = await dispatch(
    "prepareRequest",
    { formId: form.id, applicantId: applicant.userId },
    applicant.metadata,
  );
  const submitted = await dispatch(
    "submitRequest",
    { target, input: { values: { [note.id]: "" }, rows: {} } },
    applicant.metadata,
  );
  const detail = await dispatch(
    "getRequest",
    { id: submitted.id },
    applicant.metadata,
  );
  expect(detail.submission?.snapshot.form.description).toBe(description);
  expect(detail.submission?.snapshot.route).toEqual(approval);
  expect(detail.input.values[note.id]).toBe("");
  await expect(
    dispatch(
      "cancelRequest",
      { id: submitted.id, revision: submitted.revision },
      applicant.metadata,
    ),
  ).rejects.toThrow("REQUEST_NOT_CANCELLABLE");
});

it("uses an operation-specific denial even for the applicant and blocks submission when an evaluated step has zero approvers", async () => {
  const { manager, applicant, fixture } = await requestFixture();
  const { form } = await publish(
    fixture.definition,
    {
      description: "",
      steps: [
        step("責任者未設定", [
          { kind: "organization", key: id(), id: fixture.sales.id },
        ]),
      ],
    },
    manager,
  );
  const { target } = await dispatch(
    "prepareRequest",
    { formId: form.id, applicantId: applicant.userId },
    applicant.metadata,
  );
  const saved = await dispatch(
    "saveRequestDraft",
    { target, input: { values: {}, rows: {} } },
    applicant.metadata,
  );
  const editTarget = { id: saved.id, revision: saved.revision };
  await authorization.permission.deny(applicant.userId, "requests:list");
  await expect(
    dispatch("listRequests", undefined, applicant.metadata),
  ).rejects.toThrow("FORBIDDEN");
  const { container } = await import("../../src/backend/lib/di");
  const employees = container.resolve("employeeRepository");
  for (const member of [fixture.departmentManager, fixture.chief]) {
    member.retire();
    employees.save(member);
  }
  await expect(
    dispatch(
      "submitRequest",
      { target: editTarget, input: { values: {}, rows: {} } },
      applicant.metadata,
    ),
  ).rejects.toThrow("REQUEST_APPROVER_MISSING");
  expect(
    await dispatch("getRequest", { id: saved.id }, applicant.metadata),
  ).toMatchObject({ status: "draft", submission: null });
});
