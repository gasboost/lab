// @vitest-environment jsdom

import { BootstrapProvider } from "@gasboost/bootstrap/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { authorization } from "../../src/backend/lib/auth";
import app from "../../src/backend/main";
import { AuthApp } from "../../src/frontend/components/AuthApp";
import { authStorage } from "../../src/frontend/lib/auth-rpc";
import { routes } from "../../src/shared/routes";
import {
  dispatch,
  expenseFixture,
  id,
  saveExpenseFixture,
} from "../mocks/approvalRoute";
import { signIn } from "../mocks/signIn";

// Only the network is substituted. The UI, RPC client, session restoration, handlers,
// authorization, use cases, and SheetORM all run against the in-memory GAS runtime.
vi.mock("../../src/frontend/lib/appsscript", async () => {
  const { appsScriptClient, FetchTransport } = await import("@gasboost/client");
  return appsScriptClient({
    transport: new FetchTransport({ endpoint: "/workflow-test-rpc" }),
  });
});

let queryClient: QueryClient;

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (request, options) => {
    const url = String(request);
    const { input, metadata } = JSON.parse(String(options?.body));
    try {
      const rpc = decodeURIComponent(url.slice(url.lastIndexOf("/") + 1));
      const response = await app.dispatch(rpc, input, metadata);
      return new Response(response.contents);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return Response.json(
        { error: { code: "RPC_ERROR", message } },
        { status: 400 },
      );
    }
  });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  authStorage.remove();
  vi.mocked(fetch).mockRestore();
});

function open(sessionId: string) {
  authStorage.set(sessionId);
  render(
    <MemoryRouter initialEntries={[routes.approvalRoutes]}>
      <QueryClientProvider client={queryClient}>
        <BootstrapProvider initialState={{ initialized: true }}>
          <AuthApp />
        </BootstrapProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

it("経路の作成、ドラッグ順序とステップ複製、公開プレビュー、経費の試算、別フォームへの複製", async () => {
  const actor = await signIn("総務担当者");
  const f = expenseFixture();
  saveExpenseFixture(f);
  const original = await dispatch(
    "createRequestForm",
    f.definition,
    actor.metadata,
  );
  // Duplicating the form keeps field IDs, as it does in the application.
  await dispatch(
    "duplicateRequestForm",
    { ...original, name: "経費申請（別フォーム）" },
    actor.metadata,
  );
  const user = open(actor.sessionId);
  await screen.findByRole("heading", { name: "承認経路管理" });
  await user.click(
    (
      await screen.findAllByRole("button", { name: "経路を作成" })
    )[0] as HTMLElement,
  );
  await user.click(await screen.findByRole("button", { name: "詳細" }));
  await screen.findByRole("heading", { name: "経費申請・承認経路" });

  async function addStep(name: string) {
    await user.click(screen.getByRole("button", { name: "ステップを追加" }));
    await user.type(screen.getByLabelText("ステップ名"), name);
  }
  await addStep("経理");
  await user.selectOptions(
    screen.getByLabelText("承認者の種類 1"),
    "organization",
  );
  await user.selectOptions(
    screen.getByLabelText("組織", { exact: true }),
    f.finance.id,
  );
  await addStep("所属長");
  const flow = screen.getByRole("region", { name: "承認フローキャンバス" });
  const edges = (canvas: HTMLElement) =>
    [...canvas.querySelectorAll("path[data-from][data-to]")].map((path) => [
      path.getAttribute("data-from"),
      path.getAttribute("data-to"),
    ]);
  const nodeNames = () =>
    within(flow)
      .getAllByRole("article")
      .map(
        (node) =>
          within(node).getByRole("button", { name: /^(経理|所属長)$/ })
            .textContent,
      );
  expect(nodeNames()).toEqual(["経理", "所属長"]);
  const [[, firstId] = [], [, secondId] = []] = edges(flow);
  expect(firstId).toBeTruthy();
  expect(secondId).toBeTruthy();
  expect(edges(flow)).toEqual([
    ["start", firstId],
    [firstId, secondId],
    [secondId, "end"],
  ]);
  const [first, second] = within(flow).getAllByRole("article");
  const handle = second?.querySelector("[draggable=true]");
  if (!handle || !first) throw new Error("並べ替え可能なステップが必要です");
  const dataTransfer = { setData: vi.fn(), effectAllowed: "" };
  fireEvent.dragStart(handle, { dataTransfer });
  fireEvent.dragOver(first, { dataTransfer });
  fireEvent.drop(first, { dataTransfer });
  expect(nodeNames()).toEqual(["所属長", "経理"]);
  expect(edges(flow)).toEqual([
    ["start", secondId],
    [secondId, firstId],
    [firstId, "end"],
  ]);
  await user.click(within(flow).getByRole("button", { name: "所属長を後へ" }));
  expect(nodeNames()).toEqual(["経理", "所属長"]);
  await user.click(within(flow).getByRole("button", { name: "所属長を前へ" }));
  expect(nodeNames()).toEqual(["所属長", "経理"]);

  await user.click(screen.getByRole("button", { name: "ステップを複製" }));
  expect(
    within(flow).getByRole("button", { name: "所属長（コピー）" }),
  ).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "ステップを削除" }));
  await addStep("社長");
  await user.selectOptions(screen.getByLabelText("承認者の種類 1"), "position");
  await user.selectOptions(
    screen.getByLabelText("役職", { exact: true }),
    f.president.id,
  );
  await user.click(screen.getByRole("button", { name: "条件を追加" }));
  await user.selectOptions(screen.getByLabelText("条件の参照先 1"), f.total.id);
  await user.selectOptions(screen.getByLabelText("演算子 1"), "gte");
  await user.type(screen.getByLabelText("比較値"), "100000");
  await user.click(screen.getByRole("button", { name: "下書きを保存" }));
  await screen.findByText("下書きを保存しました。");

  await user.click(screen.getByRole("button", { name: "公開" }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: "公開" }));
  await screen.findByText("公開しました。");
  await user.click(screen.getByRole("button", { name: "プレビュー" }));
  await user.selectOptions(screen.getByLabelText("対象定義"), "published");
  const preview = await screen.findByRole("list", { name: "承認経路" });
  const previewCanvas = screen.getByRole("region", {
    name: "承認フローキャンバス",
  });
  expect(within(previewCanvas).getAllByRole("article")).toHaveLength(3);
  expect(edges(previewCanvas)).toHaveLength(4);
  expect(previewCanvas.querySelector("[draggable=true]")).toBeNull();
  expect(within(preview).getByText("100000", { exact: false })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "下書きを保存" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "一覧へ戻る" }));
  await user.click(screen.getByRole("button", { name: "シミュレーション" }));
  await screen.findByRole("option", { name: "申請者" });
  await user.selectOptions(
    screen.getByLabelText("申請者", { exact: true }),
    f.applicant.userId,
  );
  const amount = await screen.findByLabelText("金額", { exact: true });
  await user.type(amount, "99999");
  await user.click(
    screen.getByRole("button", { name: "シミュレーションを実行" }),
  );
  expect(
    await screen.findByRole("heading", { name: "社長 ／ スキップ" }),
  ).toBeTruthy();
  await user.clear(amount);
  await user.type(amount, "100000");
  await user.click(
    screen.getByRole("button", { name: "シミュレーションを実行" }),
  );
  expect(
    await screen.findByRole("heading", { name: "社長 ／ 通過" }),
  ).toBeTruthy();
  expect(screen.getByText("全員承認：代表者")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "一覧へ戻る" }));
  await user.click(screen.getByRole("button", { name: "複製" }));
  await user.selectOptions(
    screen.getByLabelText("複製先フォーム"),
    screen.getByRole("option", { name: "経費申請（別フォーム）" }),
  );
  await user.click(screen.getByRole("button", { name: "下書きに複製" }));
  expect(
    await screen.findByText("別フォームの下書きに複製しました。"),
  ).toBeTruthy();
  expect(await screen.findAllByRole("button", { name: "詳細" })).toHaveLength(
    2,
  );
});

it("一覧と詳細のみを許可した利用者には編集・公開・プレビュー操作を表示しない", async () => {
  const owner = await signIn("総務担当者");
  const reader = await signIn();
  await authorization.permission.allow(reader.userId, "approvalRoutes:list");
  await authorization.permission.allow(reader.userId, "approvalRoutes:read");
  const f = expenseFixture();
  const form = await dispatch(
    "createRequestForm",
    f.definition,
    owner.metadata,
  );
  const route = await dispatch(
    "createApprovalRoute",
    { formId: form.id },
    owner.metadata,
  );
  await dispatch(
    "editApprovalRoute",
    {
      ...route,
      definition: { ...f.route, steps: [{ ...f.route.steps[0], id: id() }] },
    },
    owner.metadata,
  );
  const user = open(reader.sessionId);
  await user.click(await screen.findByRole("button", { name: "詳細" }));
  await screen.findByRole("heading", { name: "経費申請・承認経路" });
  expect(screen.queryByRole("button", { name: "ステップを追加" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "一覧へ戻る" }));
  expect(screen.queryByRole("button", { name: "公開" })).toBeNull();
  expect(screen.queryByRole("button", { name: "プレビュー" })).toBeNull();
});
