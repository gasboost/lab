// @vitest-environment jsdom

import { BootstrapProvider } from "@gasboost/bootstrap/react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { authorization } from "../../src/backend/lib/auth";
import app from "../../src/backend/main";
import { AuthApp } from "../../src/frontend/components/AuthApp";
import { AuthProvider } from "../../src/frontend/contexts/AuthContext";
import { RequestApprovalActions } from "../../src/frontend/features/requests/RequestApprovalActions";
import { authStorage, client } from "../../src/frontend/lib/auth-rpc";
import { routes } from "../../src/shared/routes";
import { dispatch, field, id, step } from "../mocks/approvalRoute";
import { publish, requestFixture } from "../mocks/request";

vi.mock("../../src/frontend/lib/appsscript", async () => {
  const { appsScriptClient, FetchTransport } = await import("@gasboost/client");
  return appsScriptClient({
    transport: new FetchTransport({ endpoint: "/workflow-test-rpc" }),
  });
});

afterEach(() => {
  cleanup();
  authStorage.remove();
  vi.restoreAllMocks();
});

function renderRequests(sessionId: string, children: ReactNode = <AuthApp />) {
  const rpc = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (request, options) => {
      const { input, metadata } = JSON.parse(String(options?.body));
      const name = String(request).split("/").pop() ?? "";
      try {
        return new Response(
          (await app.dispatch(name, input, metadata)).contents,
        );
      } catch (error) {
        return Response.json(
          { error: { code: "RPC_ERROR", message: String(error) } },
          { status: 400 },
        );
      }
    });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  authStorage.set(sessionId);
  render(
    <MemoryRouter initialEntries={[routes.requests]}>
      <QueryClientProvider client={queryClient}>
        <BootstrapProvider initialState={{ initialized: true }}>
          {children}
        </BootstrapProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { rpc, queryClient };
}

it("opens an authorized form, validates on blur, saves and edits rows, submits after confirmation, and cancels", async () => {
  const { manager, applicant } = await requestFixture();
  const note = field("text", "目的", { required: true });
  const count = field("integer", "数量", { required: true, minNumber: 0 });
  const active = field("boolean", "確認", { required: true });
  const rows = {
    id: id(),
    type: "repeat" as const,
    label: "明細",
    description: "",
    required: true,
    children: [count, active],
  };
  await publish(
    { name: "備品申請", description: "購買用", fields: [note, rows] },
    {
      description: "",
      steps: [step("責任者", [{ key: id(), kind: "manager" }])],
    },
    manager,
  );
  const { rpc, queryClient } = renderRequests(applicant.sessionId);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "備品申請" }));
  const purpose = await screen.findByRole("textbox", { name: "目的" });
  await user.click(purpose);
  await user.tab();
  expect(screen.getByRole("alert").textContent).toContain("必須");
  await user.click(screen.getByRole("button", { name: "下書き保存" }));
  await screen.findByText("下書きを保存しました。");
  await user.click(await screen.findByRole("button", { name: "下書きを編集" }));
  await user.type(screen.getByRole("textbox", { name: "目的" }), "交換用");
  await user.click(screen.getByRole("button", { name: "明細を追加" }));
  await user.type(screen.getByRole("spinbutton", { name: "数量" }), "0");
  await user.selectOptions(
    screen.getByRole("combobox", { name: "確認" }),
    "false",
  );
  await user.click(screen.getByRole("button", { name: "提出する" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(
    rpc.mock.calls.some(([url]) => String(url).endsWith("/submitRequest")),
  ).toBe(false);
  await user.click(within(dialog).getByRole("button", { name: "提出" }));
  await screen.findByText("申請を提出しました。");
  await screen.findByText("交換用");
  expect(screen.getByText("いいえ")).toBeDefined();
  await user.click(screen.getByRole("button", { name: "申請を取り消す" }));
  await user.type(
    screen.getByRole("textbox", { name: "取り消し理由（任意）" }),
    "発注済み",
  );
  await user.click(screen.getByRole("button", { name: "確定" }));
  await screen.findByText("申請を取り消しました。");
  expect(await screen.findByText("取り消し済み")).toBeDefined();
  expect(screen.queryByRole("button", { name: "申請を取り消す" })).toBeNull();
  queryClient.clear();
});

it("shows only authorized actions on a pending request, requires a return comment, and refreshes after a competing update", async () => {
  const { manager, applicant } = await requestFixture();
  const note = field("text", "用途");
  const definition = { name: "承認対象の申請", fields: [note] };
  const { form } = await publish(
    definition,
    {
      description: "",
      steps: [
        step("確認", [{ key: id(), kind: "employee", id: manager.userId }]),
      ],
    },
    manager,
  );
  const { target } = await dispatch(
    "prepareRequest",
    {
      formId: form.id,
      applicantId: applicant.userId,
    },
    applicant.metadata,
  );
  const pending = await dispatch(
    "submitRequest",
    {
      target,
      input: { values: { [note.id]: "確認が必要" }, rows: {} },
    },
    applicant.metadata,
  );
  await authorization.permission.deny(manager.userId, "requests:reject");
  const { rpc, queryClient } = renderRequests(manager.sessionId);
  const user = userEvent.setup();
  await screen.findByRole("heading", { name: "承認待ち一覧" });
  await user.click(
    await screen.findByRole("button", {
      name: "承認対象の申請の承認対象詳細を開く",
    }),
  );
  expect(await screen.findByText("確認が必要")).toBeDefined();
  expect(screen.getByRole("button", { name: "承認" })).toBeDefined();
  expect(screen.queryByRole("button", { name: "否認" })).toBeNull();
  expect(screen.queryByRole("button", { name: "承認者変更" })).toBeNull();
  expect(screen.getByRole("heading", { name: "操作履歴" })).toBeDefined();

  await user.click(screen.getByRole("button", { name: "差し戻し" }));
  await user.click(screen.getByRole("button", { name: "確定" }));
  expect(await screen.findByText("コメントを入力してください。")).toBeDefined();
  expect(
    rpc.mock.calls.some(([url]) => String(url).endsWith("/returnRequest")),
  ).toBe(false);
  await user.type(
    screen.getByRole("textbox", { name: "コメント（必須）" }),
    "確認してください",
  );
  await dispatch(
    "cancelRequest",
    { id: pending.id, revision: pending.revision },
    applicant.metadata,
  );
  await user.click(screen.getByRole("button", { name: "確定" }));

  await screen.findByText("承認待ちの申請はありません。");
  expect(screen.queryByText("確認が必要")).toBeNull();
  expect(screen.queryByRole("button", { name: "差し戻し" })).toBeNull();
  expect(
    screen
      .getAllByRole("alert")
      .some(({ textContent }) =>
        textContent?.includes("最新の状態を確認してください"),
      ),
  ).toBe(true);
  queryClient.clear();
});

// Keep the action component mounted while the query loads the new revision.
function ApprovalDetail({
  requestId,
  noteId,
  onError,
  onFinished,
}: Pick<
  ComponentProps<typeof RequestApprovalActions>,
  "onError" | "onFinished"
> & {
  requestId: string;
  noteId: string;
}) {
  const { data } = useQuery({
    queryKey: ["approval-confirmation", requestId],
    queryFn: () => client.getRequest({ id: requestId }),
  });
  return (
    data && (
      <>
        <p>{String(data.input.values[noteId])}</p>
        <RequestApprovalActions
          detail={data}
          onError={onError}
          onFinished={onFinished}
        />
      </>
    )
  );
}

it.each([
  { label: "承認", rpc: "approveRequest", error: "REQUEST_APPROVAL_CHANGED" },
  {
    label: "承認者変更",
    rpc: "replaceRequestApprover",
    error: "STALE_REQUEST",
  },
])(
  "binds $rpc to the confirmation opened before the detail refetched",
  async ({ label, rpc: operation, error }) => {
    const { applicant, manager, outsider, fixture } = await requestFixture();
    const note = field("text", "用途");
    const review = step("確認", [
      { key: id(), kind: "employee", id: manager.userId },
      { key: id(), kind: "employee", id: outsider.userId },
    ]);
    const { form } = await publish(
      { name: "再提出", fields: [note] },
      {
        description: "",
        steps: [review],
      },
      manager,
    );
    PropertiesService.getScriptProperties().setProperty(
      "WORKFLOW_REQUEST_SCOPES",
      JSON.stringify({
        roles: { 総務担当者: { replaceApprover: [{ kind: "all" }] } },
      }),
    );
    const { target } = await dispatch(
      "prepareRequest",
      { formId: form.id, applicantId: applicant.userId },
      applicant.metadata,
    );
    const lookup = { id: target.id };
    const original = await dispatch(
      "submitRequest",
      {
        target,
        input: { values: { [note.id]: "初回の内容" }, rows: {} },
      },
      applicant.metadata,
    );
    const originalTarget = (
      await dispatch("getRequest", lookup, manager.metadata)
    ).approvalTarget;
    if (!originalTarget)
      throw new Error("Expected the manager's original assignment.");

    const detailKey = ["approval-confirmation", target.id];
    const onError = vi.fn();
    const onFinished = vi.fn();
    const { rpc, queryClient } = renderRequests(
      manager.sessionId,
      <AuthProvider>
        <ApprovalDetail
          requestId={target.id}
          noteId={note.id}
          onError={onError}
          onFinished={onFinished}
        />
      </AuthProvider>,
    );
    const user = userEvent.setup();
    await screen.findByText("初回の内容");
    await user.click(await screen.findByRole("button", { name: label }));
    if (operation === "replaceRequestApprover") {
      await user.selectOptions(
        screen.getByRole("combobox", { name: "変更元の承認者" }),
        `${review.id}/${outsider.userId}`,
      );
      await user.selectOptions(
        screen.getByRole("combobox", { name: "変更先の社員" }),
        fixture.chief.userId,
      );
    }

    const otherTarget = (
      await dispatch("getRequest", lookup, outsider.metadata)
    ).approvalTarget;
    if (!otherTarget)
      throw new Error("Expected the other approver to be pending.");
    const returned = await dispatch(
      "returnRequest",
      { ...otherTarget, comment: "更新してください" },
      outsider.metadata,
    );
    const resubmitted = await dispatch(
      "submitRequest",
      {
        target: returned,
        input: { values: { [note.id]: "再提出の内容" }, rows: {} },
      },
      applicant.metadata,
    );
    const reassigned = await dispatch(
      "replaceRequestApprover",
      {
        id: resubmitted.id,
        revision: resubmitted.revision,
        stepId: review.id,
        from: manager.userId,
        to: fixture.departmentManager.userId,
      },
      manager.metadata,
    );
    await dispatch(
      "replaceRequestApprover",
      {
        ...reassigned,
        stepId: review.id,
        from: fixture.departmentManager.userId,
        to: manager.userId,
      },
      manager.metadata,
    );
    const latest = await dispatch("getRequest", lookup, manager.metadata);
    expect(latest.approvalTarget).not.toBeNull();
    expect(latest.approvalTarget?.submissionId).not.toBe(
      originalTarget.submissionId,
    );
    expect(latest.approvalTarget?.assignment).not.toBe(
      originalTarget.assignment,
    );
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: detailKey });
    });
    await screen.findByText("再提出の内容");

    await user.click(screen.getByRole("button", { name: "確定" }));
    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining(error),
        }),
      ),
    );
    const sent = rpc.mock.calls.find(([url]) =>
      String(url).endsWith(`/${operation}`),
    );
    expect(JSON.parse(String(sent?.[1]?.body)).input).toMatchObject(
      operation === "approveRequest"
        ? originalTarget
        : {
            id: original.id,
            revision: original.revision,
            stepId: review.id,
            from: outsider.userId,
            to: fixture.chief.userId,
          },
    );
    expect(onFinished).not.toHaveBeenCalled();
    expect(await dispatch("getRequest", lookup, manager.metadata)).toEqual(
      latest,
    );
    queryClient.clear();
  },
);
