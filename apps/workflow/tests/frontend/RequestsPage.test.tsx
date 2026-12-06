// @vitest-environment jsdom

import { BootstrapProvider } from "@gasboost/bootstrap/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import app from "../../src/backend/main";
import { AuthApp } from "../../src/frontend/components/AuthApp";
import { authStorage } from "../../src/frontend/lib/auth-rpc";
import { routes } from "../../src/shared/routes";
import { field, id, step } from "../mocks/approvalRoute";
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
  authStorage.set(applicant.sessionId);
  render(
    <MemoryRouter initialEntries={[routes.requests]}>
      <QueryClientProvider client={queryClient}>
        <BootstrapProvider initialState={{ initialized: true }}>
          <AuthApp />
        </BootstrapProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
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
