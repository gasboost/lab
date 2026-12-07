import { expect, it, vi } from "vitest";
import { SheetRequestWrites } from "../../src/backend/infrastructure/SheetRequestRepository";
import { authorization } from "../../src/backend/lib/auth";
import { sheetGateway, spreadsheetId } from "../../src/backend/lib/sheets";
import type { AppType } from "../../src/backend/main";
import type { ApprovalStep } from "../../src/shared/approvalRoute";
import { dispatch, field, id, step } from "../mocks/approvalRoute";
import { installDrive } from "../mocks/drive";
import { deferred, publish, requestFixture } from "../mocks/request";
import type { signIn } from "../mocks/signIn";

const employee = (userId: string) => ({
  key: id(),
  kind: "employee" as const,
  id: userId,
});

async function setup(
  steps: (people: Awaited<ReturnType<typeof requestFixture>>) => ApprovalStep[],
) {
  const people = await requestFixture();
  const definition = {
    ...people.fixture.definition,
    fields: [
      ...people.fixture.definition.fields,
      field("file", "添付", { formats: [".pdf"] }),
    ],
  };
  const route = { description: "", steps: steps(people) };
  const published = await publish(definition, route, people.manager);
  const { target } = await dispatch(
    "prepareRequest",
    {
      formId: published.form.id,
      applicantId: people.applicant.userId,
    },
    people.applicant.metadata,
  );
  const input = {
    values: { [people.fixture.expense.id]: 2, [people.fixture.units.id]: 3 },
    rows: {},
  };
  const submit = (
    nextInput: AppType["submitRequest"]["input"]["input"] = input,
  ) =>
    dispatch(
      "submitRequest",
      { target, input: nextInput },
      people.applicant.metadata,
    );
  const detail = (person = people.applicant) =>
    dispatch("getRequest", { id: target.id }, person.metadata);
  const approvalTarget = async (person: Awaited<ReturnType<typeof signIn>>) => {
    const data = await detail(person);
    if (!data.approvalTarget) throw new Error("Expected pending approver.");
    return data.approvalTarget;
  };
  return {
    ...people,
    ...published,
    definition,
    route,
    target,
    input,
    submit,
    detail,
    approvalTarget,
  };
}

async function overlap(
  first: () => Promise<unknown>,
  second: () => Promise<unknown>,
) {
  const locked = deferred();
  const secondArrived = deferred();
  const firstFinished = deferred();
  const cache = CacheService.getScriptCache();
  const lockKey = `${spreadsheetId}:requests`;
  const execute = SheetRequestWrites.prototype.execute;
  let count = 0;
  let lockDuringContention: string | null = null;
  const writes = vi
    .spyOn(SheetRequestWrites.prototype, "execute")
    .mockImplementation(async function (
      this: SheetRequestWrites,
      definitions,
      work,
    ) {
      if (++count === 1) {
        try {
          return await execute.call(this, definitions, async () => {
            locked.resolve();
            await secondArrived.promise;
            return work();
          });
        } finally {
          firstFinished.resolve();
        }
      }
      // Yield the contending fake RPC because the real lock polls synchronously.
      lockDuringContention = cache.get(lockKey);
      secondArrived.resolve();
      await firstFinished.promise;
      return execute.call(this, definitions, work);
    });
  try {
    const firstResult = first();
    await Promise.race([firstResult, locked.promise]);
    const results = await Promise.allSettled([firstResult, second()]);
    expect(writes).toHaveBeenCalledTimes(2);
    expect(lockDuringContention).toEqual(expect.any(String));
    expect(cache.get(lockKey)).toBeNull();
    return results;
  } finally {
    secondArrived.resolve();
    writes.mockRestore();
  }
}

it.each(["and", "or"] as const)(
  "serializes simultaneous %s decisions and skips previously approved actors",
  async (mode) => {
    const { manager, outsider, applicant, submit, detail, approvalTarget } =
      await setup(({ manager, outsider, applicant }) => [
        step(
          "一次",
          [
            employee(applicant.userId),
            employee(manager.userId),
            employee(outsider.userId),
          ],
          {
            approval: mode,
            // Keep this step out of the route when the condition is false.
            conditions: [
              {
                key: id(),
                source: { kind: "applicant", type: "employee" },
                operator: "eq",
                value: applicant.userId,
              },
            ],
          },
        ),
        step(
          "次の確認",
          [employee(manager.userId), employee(outsider.userId)],
          { approval: mode },
        ),
      ]);
    await submit();
    if (mode === "or") {
      // The applicant satisfies OR at submission, so the second step is active.
      expect((await detail()).submission?.steps[0]?.status).toBe("skipped");
    }
    const first = await approvalTarget(manager);
    const second = await approvalTarget(outsider);
    expect(first.stepId).toBe(second.stepId);
    const before = await detail();
    const results = await overlap(
      () =>
        dispatch(
          "approveRequest",
          { ...first, comment: "  確認済み  " },
          manager.metadata,
        ),
      () => dispatch("approveRequest", second, outsider.metadata),
    );
    expect(results[0]?.status).toBe("fulfilled");
    expect(results[1]?.status).toBe(mode === "and" ? "fulfilled" : "rejected");

    const after = await detail();
    expect(after.approval).toBe("approved");
    expect(after.submission?.snapshot).toEqual(before.submission?.snapshot);
    const last = after.submission?.steps.at(-1);
    expect(last).toMatchObject(
      mode === "and"
        ? {
            status: "skipped",
            approvers: [
              { status: "skipped", reason: "previouslyApproved" },
              { status: "skipped", reason: "previouslyApproved" },
            ],
          }
        : {
            status: "approved",
            approvers: [
              { status: "approved" },
              { status: "skipped", reason: "orSatisfied" },
            ],
          },
    );
    expect(
      after.history.map(({ action, actor, comment }) => ({
        action,
        actor,
        comment,
      })),
    ).toEqual([
      { action: "submit", actor: applicant.userId, comment: undefined },
      { action: "approve", actor: manager.userId, comment: "確認済み" },
      ...(mode === "and"
        ? [{ action: "approve", actor: outsider.userId, comment: undefined }]
        : []),
    ]);
    await expect(
      dispatch("approveRequest", first, manager.metadata),
    ).rejects.toThrow("REQUEST_NOT_PENDING");
  },
);

it("enforces independent permissions, current assignment, and scoped attachment access in direct RPCs", async () => {
  const {
    manager,
    outsider,
    applicant,
    definition,
    target,
    input,
    submit,
    detail,
    approvalTarget,
  } = await setup(({ manager }) => [step("確認", [employee(manager.userId)])]);
  installDrive();
  const file = await dispatch(
    "uploadRequestFile",
    {
      target,
      file: {
        name: "receipt.pdf",
        type: "application/pdf",
        content: "dGVzdA==",
      },
    },
    applicant.metadata,
  );
  const receipt = definition.fields.at(-1);
  if (!receipt) throw new Error("Missing receipt field.");
  await submit({
    ...input,
    values: { ...input.values, [receipt.id]: [file.id] },
  });
  await authorization.permission.deny(manager.userId, "requests:read");
  await authorization.permission.deny(manager.userId, "requests:approve");
  const details = await detail(manager);
  expect(details.decisions).toEqual(["reject", "return"]);
  const reads = vi.spyOn(sheetGateway, "readMany");
  try {
    expect(
      await dispatch("listPendingApprovals", undefined, manager.metadata),
    ).toMatchObject([{ id: target.id, canRead: true }]);
    const business = reads.mock.calls.filter(([tables]) =>
      tables.some(({ sheetName }) => sheetName === "requests"),
    );
    expect(business).toHaveLength(1);
    expect(business[0]?.[0].map(({ sheetName }) => sheetName).sort()).toEqual([
      "authorizationPermission",
      "authorizationRole",
      "employees",
      "organizations",
      "requests",
    ]);
  } finally {
    reads.mockRestore();
  }
  expect(
    await dispatch("listPendingApprovals", undefined, outsider.metadata),
  ).toEqual([]);
  await expect(
    dispatch(
      "downloadRequestFile",
      { id: target.id, fileId: file.id },
      outsider.metadata,
    ),
  ).rejects.toThrow("REQUEST_NOT_FOUND");
  expect(
    await dispatch(
      "downloadRequestFile",
      { id: target.id, fileId: file.id },
      manager.metadata,
    ),
  ).toEqual({ name: "receipt.pdf", content: "dGVzdA==" });
  const decision = await approvalTarget(manager);
  await expect(
    dispatch("approveRequest", decision, manager.metadata),
  ).rejects.toThrow("FORBIDDEN");
  await expect(
    dispatch(
      "returnRequest",
      { ...decision, comment: "偽装" },
      outsider.metadata,
    ),
  ).rejects.toThrow("REQUEST_NOT_PENDING");
  await expect(
    dispatch(
      "returnRequest",
      { ...decision, comment: " \n " },
      manager.metadata,
    ),
  ).rejects.toThrow("INVALID_REQUEST_INPUT");
  await expect(
    dispatch("rejectRequest", { ...decision, comment: "" }, manager.metadata),
  ).rejects.toThrow("INVALID_REQUEST_INPUT");
  await authorization.permission.deny(manager.userId, "requests:approvalRead");
  expect(
    await dispatch("listPendingApprovals", undefined, manager.metadata),
  ).toMatchObject([{ id: target.id, canRead: false }]);
  await expect(detail(manager)).rejects.toThrow("FORBIDDEN");
  await expect(
    dispatch(
      "downloadRequestFile",
      { id: target.id, fileId: file.id },
      manager.metadata,
    ),
  ).rejects.toThrow("FORBIDDEN");
  await authorization.permission.deny(manager.userId, "requests:approvalList");
  await expect(
    dispatch("listPendingApprovals", undefined, manager.metadata),
  ).rejects.toThrow("FORBIDDEN");
  await dispatch(
    "rejectRequest",
    { ...decision, comment: "対象外" },
    manager.metadata,
  );
  const rejected = await detail();
  expect(rejected).toMatchObject({
    approval: "rejected",
    canCancel: false,
    history: [
      { action: "submit" },
      { action: "reject", comment: "対象外", actor: manager.userId },
    ],
  });
  const revision = { id: rejected.id, revision: rejected.revision };
  await expect(
    dispatch("cancelRequest", revision, applicant.metadata),
  ).rejects.toThrow("REQUEST_NOT_CANCELLABLE");
  await expect(
    dispatch("submitRequest", { target: revision }, applicant.metadata),
  ).rejects.toThrow("REQUEST_NOT_DRAFT");
  await expect(
    dispatch(
      "returnRequest",
      { ...decision, comment: "再操作" },
      manager.metadata,
    ),
  ).rejects.toThrow("REQUEST_NOT_PENDING");
});

it("preserves operation history across return and resubmission, while reevaluating form, route and master data", async () => {
  const {
    manager,
    outsider,
    applicant,
    fixture,
    form,
    definition,
    route: originalRoute,
    submit,
    detail,
    approvalTarget,
    input,
  } = await setup(({ manager, outsider }) => [
    step("一次確認", [employee(outsider.userId)]),
    step("二次確認", [employee(manager.userId)]),
  ]);
  await submit();
  await dispatch(
    "approveRequest",
    await approvalTarget(outsider),
    outsider.metadata,
  );
  const firstTarget = await approvalTarget(manager);
  const first = await detail();
  const [review, finalReview] = originalRoute.steps;
  if (!review || !finalReview) throw new Error("Expected two steps.");
  const changed = await dispatch(
    "editRequestForm",
    {
      ...form,
      definition: {
        ...definition,
        name: "新版",
        fields: [
          ...definition.fields,
          field("text", "再確認", { required: true }),
        ],
      },
    },
    manager.metadata,
  );
  const newNote = (
    await dispatch("getRequestForm", { id: form.id }, manager.metadata)
  ).draft.fields.at(-1);
  if (!newNote) throw new Error("Missing field.");
  await dispatch("publishRequestForm", changed, manager.metadata);
  const previouslyPublished = await dispatch(
    "getApprovalRoute",
    { formId: form.id },
    manager.metadata,
  );
  const rerouted = await dispatch(
    "editApprovalRoute",
    {
      formId: form.id,
      revision: previouslyPublished.revision,
      definition: {
        description: "新版",
        steps: [{ ...finalReview, name: "新版確認" }, review],
      },
    },
    manager.metadata,
  );
  await dispatch("publishApprovalRoute", rerouted, manager.metadata);
  await dispatch(
    "renameOrganization",
    { id: fixture.section.id, name: "変更後の組織" },
    manager.metadata,
  );
  expect((await detail()).submission?.snapshot.route).toEqual(originalRoute);
  await dispatch(
    "returnRequest",
    { ...firstTarget, comment: "  再確認  " },
    manager.metadata,
  );
  const draft = await detail();
  expect(draft).toMatchObject({
    status: "draft",
    submission: null,
    canEdit: true,
    canSubmit: true,
    history: [
      { action: "submit" },
      { action: "approve", actor: outsider.userId },
      { action: "return", comment: "再確認" },
    ],
  });
  await expect(detail(manager)).rejects.toThrow("REQUEST_NOT_FOUND");
  const target = { id: draft.id, revision: draft.revision };
  await expect(
    dispatch("submitRequest", { target, input }, applicant.metadata),
  ).rejects.toThrow("INVALID_REQUEST_VALUES");
  await dispatch(
    "submitRequest",
    {
      target,
      input: {
        ...input,
        values: {
          ...input.values,
          [fixture.expense.id]: 7,
          [newNote.id]: "修正済み",
        },
      },
    },
    applicant.metadata,
  );
  const again = await detail();
  expect(again).toMatchObject({
    id: first.id,
    status: "submitted",
    approval: "pending",
    title: "新版",
    input: { values: { [fixture.total.id]: 21, [newNote.id]: "修正済み" } },
    submission: {
      snapshot: {
        route: { description: "新版" },
        applicant: { organization: { name: "変更後の組織" } },
      },
      steps: [
        { id: finalReview.id, status: "pending" },
        {
          id: review.id,
          status: "waiting",
          approvers: [{ id: outsider.userId, status: "waiting" }],
        },
      ],
    },
    history: [
      { action: "submit" },
      { action: "approve" },
      { action: "return" },
      { action: "resubmit" },
    ],
  });
  expect(await approvalTarget(manager)).toMatchObject({
    stepId: firstTarget.stepId,
    assignment: firstTarget.assignment,
  });
  await expect(
    dispatch("approveRequest", firstTarget, manager.metadata),
  ).rejects.toThrow("REQUEST_APPROVAL_CHANGED");
});

it("checks replacement scope and candidates and changes only the live state", async () => {
  const {
    manager,
    applicant,
    outsider,
    fixture,
    target,
    submit,
    detail,
    approvalTarget,
  } = await setup(({ manager, outsider, fixture }) => [
    step("現在", [employee(manager.userId)]),
    step("後続", [employee(outsider.userId), employee(fixture.chief.userId)]),
  ]);
  await submit();
  const before = await detail();
  const waitingStep = before.submission?.steps[1];
  if (!waitingStep) throw new Error("Missing waiting step.");
  const change = {
    id: target.id,
    revision: before.revision,
    stepId: waitingStep.id,
    from: outsider.userId,
    to: fixture.departmentManager.userId,
  };
  await expect(
    dispatch("replaceRequestApprover", change, outsider.metadata),
  ).rejects.toThrow("FORBIDDEN");
  await expect(
    dispatch("replaceRequestApprover", change, manager.metadata),
  ).rejects.toThrow("REQUEST_NOT_FOUND");
  PropertiesService.getScriptProperties().setProperty(
    "WORKFLOW_REQUEST_SCOPES",
    JSON.stringify({
      roles: {
        総務担当者: {
          read: [{ kind: "organizationTree", value: fixture.sales.id }],
          replaceApprover: [
            { kind: "organizationTree", value: fixture.sales.id },
          ],
        },
      },
    }),
  );
  for (const to of [applicant.userId, fixture.chief.userId, id()]) {
    await expect(
      dispatch("replaceRequestApprover", { ...change, to }, manager.metadata),
    ).rejects.toThrow("REQUEST_REPLACEMENT_INVALID");
  }
  const active = await approvalTarget(manager);
  const changedWaiting = await dispatch(
    "replaceRequestApprover",
    change,
    manager.metadata,
  );
  expect((await detail()).submission?.steps[1]?.approvers[0]).toMatchObject({
    id: change.to,
    status: "waiting",
  });
  await dispatch(
    "replaceRequestApprover",
    {
      ...change,
      revision: changedWaiting.revision,
      from: change.to,
      to: change.from,
    },
    manager.metadata,
  );
  await dispatch("approveRequest", active, manager.metadata);
  const afterFirst = await detail();
  await expect(
    dispatch("replaceRequestApprover", change, manager.metadata),
  ).rejects.toThrow("STALE_REQUEST");
  const fresh = { ...change, revision: afterFirst.revision };
  await expect(
    dispatch(
      "replaceRequestApprover",
      { ...fresh, to: manager.userId },
      manager.metadata,
    ),
  ).rejects.toThrow("REQUEST_REPLACEMENT_INVALID");
  await expect(
    dispatch(
      "replaceRequestApprover",
      { ...fresh, stepId: active.stepId, from: manager.userId },
      manager.metadata,
    ),
  ).rejects.toThrow("REQUEST_REPLACEMENT_INVALID");
  const oldAssignment = await approvalTarget(outsider);
  const available = await detail(manager);
  expect(available.replacements).toContainEqual(
    expect.objectContaining({ from: outsider.userId, stepId: waitingStep.id }),
  );
  const writes = vi.spyOn(sheetGateway, "update").mockImplementationOnce(() => {
    throw new Error("save failed");
  });
  try {
    await expect(
      dispatch("replaceRequestApprover", fresh, manager.metadata),
    ).rejects.toThrow("INTERNAL_ERROR");
    expect(await detail()).toEqual(afterFirst);
  } finally {
    writes.mockRestore();
  }
  const replaced = await dispatch(
    "replaceRequestApprover",
    { ...fresh, comment: "交代" },
    manager.metadata,
  );
  const state = await detail();
  expect(state.submission?.snapshot).toEqual(before.submission?.snapshot);
  expect(state.submission?.steps[1]?.approvers[0]).toMatchObject({
    id: change.to,
    status: "pending",
  });
  expect(state.history.at(-1)).toMatchObject({
    action: "replaceApprover",
    actor: manager.userId,
    comment: "交代",
    replacement: { from: change.from, to: change.to },
  });
  await expect(
    dispatch("approveRequest", oldAssignment, outsider.metadata),
  ).rejects.toThrow("REQUEST_NOT_PENDING");
  await dispatch(
    "replaceRequestApprover",
    { ...fresh, revision: replaced.revision, from: change.to, to: change.from },
    manager.metadata,
  );
  await expect(
    dispatch("approveRequest", oldAssignment, outsider.metadata),
  ).rejects.toThrow("REQUEST_APPROVAL_CHANGED");
});

it("lets cancellation win against approval and rejects an over-capacity history update without writing", async () => {
  const { manager, applicant, submit, detail, approvalTarget } = await setup(
    ({ manager }) => [step("確認", [employee(manager.userId)])],
  );
  await submit();
  const before = await detail();
  const decision = await approvalTarget(manager);
  const writes = vi.spyOn(sheetGateway, "update");
  try {
    await expect(
      dispatch(
        "approveRequest",
        { ...decision, comment: "あ".repeat(576_000) },
        manager.metadata,
      ),
    ).rejects.toThrow("REQUEST_TOO_LARGE");
    expect(writes).not.toHaveBeenCalled();
    expect(await detail()).toEqual(before);
    const [winner, loser] = await overlap(
      () =>
        dispatch(
          "cancelRequest",
          { id: before.id, revision: before.revision },
          applicant.metadata,
        ),
      () => dispatch("approveRequest", decision, manager.metadata),
    );
    expect(winner?.status).toBe("fulfilled");
    expect(loser?.status).toBe("rejected");
    expect(writes).toHaveBeenCalledTimes(1);
  } finally {
    writes.mockRestore();
  }
  const cancelled = await detail();
  expect(cancelled.history.map(({ action }) => action)).toEqual([
    "submit",
    "cancel",
  ]);
  expect(cancelled.submission?.steps[0]?.status).toBe("waiting");
});
