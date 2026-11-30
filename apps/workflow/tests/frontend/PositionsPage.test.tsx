// @vitest-environment jsdom

import { BootstrapProvider } from "@gasboost/bootstrap/react";
import { AppsScriptRpcError } from "@gasboost/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppType } from "../../src/backend/main";
import { AuthApp } from "../../src/frontend/components/AuthApp";
import { routes } from "../../src/shared/routes";

const { api, auth } = vi.hoisted(() => ({
  api: {
    listPositions: vi.fn(),
    createPosition: vi.fn(),
    renamePosition: vi.fn(),
    retirePosition: vi.fn(),
  },
  auth: {
    user: {
      id: "manager",
      name: "総務",
      data: { permissions: ["positions:manage"] },
    },
    isLoading: false,
    isSessionRestoreFailed: false,
  },
}));

vi.mock("../../src/frontend/lib/auth-rpc", () => ({ client: api }));
vi.mock("../../src/frontend/contexts/AuthContext", () => ({
  useAuth: () => auth,
  AuthProvider: ({ children }: { children: ReactNode }) => children,
}));

let queryClient: QueryClient;
beforeEach(() => {
  vi.resetAllMocks();
  auth.user.data.permissions = ["positions:manage"];
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});

function renderApp(entry: string = routes.positions) {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={[entry]}>
      <QueryClientProvider client={queryClient}>
        <BootstrapProvider initialState={{ initialized: true }}>
          <AuthApp />
        </BootstrapProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return user;
}

it("役職の追加・名称変更・廃止を一覧に反映する", async () => {
  let positions: AppType["listPositions"]["result"] = [];
  api.listPositions.mockImplementation(async () => positions);
  api.createPosition.mockImplementation(async ({ name, isPresident }) => {
    positions = [{ id: "position-1", name, isPresident, status: "active" }];
    return { id: "position-1" };
  });
  api.renamePosition.mockImplementation(async ({ id, name }) => {
    positions = positions.map((position) =>
      position.id === id ? { ...position, name } : position,
    );
  });
  api.retirePosition.mockImplementation(async ({ id }) => {
    positions = positions.map((position) =>
      position.id === id ? { ...position, status: "retired" } : position,
    );
  });

  const user = renderApp(routes.home);
  await user.click(
    within(screen.getByRole("navigation")).getByRole("link", {
      name: "役職管理",
    }),
  );
  await screen.findByText("登録済みの役職はありません。");
  await user.click(screen.getByRole("button", { name: "追加する" }));
  await screen.findByText("役職名を入力してください。");
  expect(api.createPosition).not.toHaveBeenCalled();

  const name = screen.getByRole("textbox", { name: "役職名" });
  await user.type(name, " 代表 ");
  await user.click(
    screen.getByRole("checkbox", { name: "社長相当の役職として登録する" }),
  );
  await user.click(screen.getByRole("button", { name: "追加する" }));
  expect(api.createPosition).toHaveBeenCalledWith({
    name: "代表",
    isPresident: true,
  });
  const active = await screen.findByRole("row", {
    name: /代表.*社長相当.*有効/,
  });
  await user.click(within(active).getByRole("button", { name: "名称変更" }));

  expect(screen.queryByRole("checkbox")).toBeNull();
  await user.clear(name);
  await user.type(name, "代表取締役");
  await user.click(screen.getByRole("button", { name: "変更を保存" }));
  expect(api.renamePosition).toHaveBeenCalledWith({
    id: "position-1",
    name: "代表取締役",
  });
  const renamed = await screen.findByRole("row", {
    name: /代表取締役.*社長相当.*有効/,
  });

  await user.click(within(renamed).getByRole("button", { name: "廃止" }));
  expect(api.retirePosition).not.toHaveBeenCalled();
  const dialog = screen.getByRole("alertdialog");
  expect(dialog.textContent).toContain("代表取締役");
  await user.click(within(dialog).getByRole("button", { name: "廃止する" }));
  expect(api.retirePosition).toHaveBeenCalledWith({ id: "position-1" });
  const retired = await screen.findByRole("row", {
    name: /代表取締役.*社長相当.*廃止/,
  });
  expect(within(retired).queryByRole("button", { name: "廃止" })).toBeNull();
});

it("一覧取得を再試行し、社長相当の重複エラーをフォームに表示する", async () => {
  api.listPositions
    .mockRejectedValueOnce(new Error("Network error"))
    .mockResolvedValue([
      { id: "position-1", name: "代表", isPresident: true, status: "active" },
    ]);
  api.createPosition.mockRejectedValue(
    new AppsScriptRpcError({
      code: "ACTIVE_PRESIDENT_POSITION_EXISTS",
      message: "有効な社長相当の役職がすでに登録されています。",
    }),
  );

  const user = renderApp();
  await screen.findByText("役職一覧を取得できませんでした。");
  await user.click(screen.getByRole("button", { name: "再読み込み" }));
  await screen.findByRole("row", { name: /代表.*社長相当.*有効/ });
  const name = screen.getByRole<HTMLInputElement>("textbox", {
    name: "役職名",
  });
  await user.type(name, "新代表");
  await user.click(screen.getByRole("checkbox"));
  await user.click(screen.getByRole("button", { name: "追加する" }));
  await screen.findByText("有効な社長相当の役職がすでに登録されています。");
  expect(name.value).toBe("新代表");
});

it("拠点管理権限のみの利用者からの直接アクセスを拒否する", async () => {
  auth.user.data.permissions = ["offices:manage"];
  renderApp();
  await screen.findByRole("heading", { name: "アクセス権限がありません" });
  expect(screen.queryByRole("link", { name: "役職管理" })).toBeNull();
  expect(api.listPositions).not.toHaveBeenCalled();
});
