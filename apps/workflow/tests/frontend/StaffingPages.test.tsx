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
    listOrganizations: vi.fn(),
    createOrganization: vi.fn(),
    renameOrganization: vi.fn(),
    changeOrganizationManager: vi.fn(),
    retireOrganization: vi.fn(),
    listEmployees: vi.fn(),
    createEmployee: vi.fn(),
    updateEmployee: vi.fn(),
    transferEmployee: vi.fn(),
    retireEmployee: vi.fn(),
    transferPresidentPosition: vi.fn(),
  },
  auth: {
    user: {
      id: "hr",
      name: "総務",
      data: { permissions: ["organizations:manage", "employees:manage"] },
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

const departmentId = "00000000-0000-4000-8000-000000000001";
const sectionId = "00000000-0000-4000-8000-000000000002";
const retiredDepartmentId = "00000000-0000-4000-8000-000000000003";
const managerUserId = "00000000-0000-4000-8000-000000000004";
const successorId = "00000000-0000-4000-8000-000000000005";
const chiefId = "00000000-0000-4000-8000-000000000006";
const officeId = "00000000-0000-4000-8000-000000000007";
const positionId = "00000000-0000-4000-8000-000000000008";
const presidentId = "00000000-0000-4000-8000-000000000009";

const directory = {
  organizations: [
    {
      id: departmentId,
      name: "営業部",
      type: "department",
      parentId: null,
      managerUserId,
      managerName: "部長",
      status: "active",
    },
    {
      id: sectionId,
      name: "営業課",
      type: "section",
      parentId: departmentId,
      managerUserId: chiefId,
      managerName: "課長",
      status: "active",
    },
    {
      id: retiredDepartmentId,
      name: "旧組織",
      type: "department",
      parentId: null,
      managerUserId,
      managerName: "部長",
      status: "retired",
    },
  ],
  employees: [
    {
      userId: managerUserId,
      name: "部長",
      organizationId: departmentId,
      status: "active",
    },
    {
      userId: successorId,
      name: "後任候補",
      organizationId: departmentId,
      status: "active",
    },
    {
      userId: chiefId,
      name: "課長",
      organizationId: sectionId,
      status: "active",
    },
  ],
  offices: [{ id: officeId, name: "本社", status: "active" }],
  positions: [
    { id: positionId, name: "一般社員", status: "active", isPresident: false },
    { id: presidentId, name: "代表", status: "active", isPresident: true },
  ],
} satisfies AppType["listOrganizations"]["result"];

const employeeDirectory = {
  ...directory,
  employees: directory.employees.map((employee, index) => ({
    ...employee,
    employeeNumber: `E-${index + 1}`,
    email: `employee${index + 1}@example.test`,
    officeId,
    positionId: employee.userId === chiefId ? presidentId : positionId,
  })),
} satisfies AppType["listEmployees"]["result"];

let queryClient: QueryClient;
beforeEach(() => {
  vi.resetAllMocks();
  auth.user.data.permissions = ["organizations:manage", "employees:manage"];
  api.listOrganizations.mockResolvedValue(directory);
  api.listEmployees.mockResolvedValue(employeeDirectory);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});

function renderApp(route: string) {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={[route]}>
      <QueryClientProvider client={queryClient}>
        <BootstrapProvider initialState={{ initialized: true }}>
          <AuthApp />
        </BootstrapProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return user;
}

it("opens the organization route and submits a new section with its new manager", async () => {
  const user = renderApp(routes.home);
  await user.click(
    within(screen.getByRole("navigation")).getByRole("link", {
      name: "組織管理",
    }),
  );
  await screen.findByRole("heading", { name: "組織一覧" });
  expect(
    screen.getByRole("row", { name: /課.*営業課.*課長.*有効/ }),
  ).toBeTruthy();
  expect(screen.getByRole("row", { name: /旧組織.*廃止/ })).toBeTruthy();
  await user.type(screen.getByLabelText("組織名"), " 新営業課 ");
  await user.selectOptions(screen.getByLabelText("区分"), "section");
  const parent = screen.getByLabelText("親の部");
  expect(within(parent).queryByRole("option", { name: "旧組織" })).toBeNull();
  expect(within(parent).queryByRole("option", { name: "営業課" })).toBeNull();
  await user.selectOptions(parent, departmentId);
  await user.type(screen.getByLabelText("社員番号"), "E-101");
  await user.type(screen.getByLabelText("氏名"), "佐藤");
  await user.type(
    screen.getByLabelText("Google アカウントのメールアドレス"),
    "sato@example.test",
  );
  await user.selectOptions(screen.getByLabelText("拠点"), officeId);
  await user.selectOptions(screen.getByLabelText("役職"), positionId);
  await user.click(screen.getByRole("button", { name: "新設する" }));
  expect(api.createOrganization).toHaveBeenCalledWith({
    name: "新営業課",
    type: "section",
    parentId: departmentId,
    manager: {
      kind: "new",
      employee: {
        name: "佐藤",
        employeeNumber: "E-101",
        email: "sato@example.test",
        officeId,
        positionId,
      },
    },
  });
  await screen.findByText("組織を新設しました。");
  expect(api.listOrganizations).toHaveBeenCalledTimes(2);
});

it("submits an existing manager's transfer and optional successors and shows server validation feedback", async () => {
  const user = renderApp(routes.organizations);
  await screen.findByRole("heading", { name: "組織一覧" });
  await user.selectOptions(
    screen.getByLabelText("責任者の登録方法"),
    "existing",
  );
  await user.selectOptions(screen.getByLabelText("責任者"), managerUserId);
  await user.click(screen.getByRole("button", { name: "新設する" }));
  await screen.findByText("組織名を入力してください。");
  expect(api.createOrganization).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText("組織名"), "販売部");
  await user.selectOptions(screen.getByLabelText("営業部の後任"), successorId);
  api.createOrganization.mockRejectedValue(
    new AppsScriptRpcError({
      code: "INELIGIBLE_MANAGER",
      message: "責任者を確認してください。",
    }),
  );
  await user.click(screen.getByRole("button", { name: "新設する" }));
  expect(api.createOrganization).toHaveBeenCalledWith({
    name: "販売部",
    type: "department",
    parentId: null,
    manager: {
      kind: "existing",
      userId: managerUserId,
      replacements: [
        { organizationId: departmentId, managerUserId: successorId },
      ],
    },
  });
  await screen.findByRole("alert", { name: "" });
  expect(screen.getByText("責任者を確認してください。")).toBeTruthy();
});

it("renames organizations, limits section manager choices, and confirms retirement with the last member's departure", async () => {
  const user = renderApp(routes.organizations);
  const section = await screen.findByRole("row", { name: /営業課.*課長/ });
  await user.click(within(section).getByRole("button", { name: "名称変更" }));
  await user.clear(screen.getByLabelText("組織名"));
  await user.type(screen.getByLabelText("組織名"), "営業一課");
  await user.click(screen.getByRole("button", { name: "変更を保存" }));
  expect(api.renameOrganization).toHaveBeenCalledWith({
    id: sectionId,
    name: "営業一課",
  });
  await screen.findByText("組織名を変更しました。");

  await user.click(within(section).getByRole("button", { name: "責任者変更" }));
  const managers = screen.getByLabelText("責任者");
  expect(within(managers).queryByRole("option", { name: "部長" })).toBeNull();
  await user.selectOptions(managers, chiefId);
  await user.click(screen.getByRole("button", { name: "変更を保存" }));
  expect(api.changeOrganizationManager).toHaveBeenCalledWith({
    id: sectionId,
    managerUserId: chiefId,
  });
  await screen.findByText("責任者を変更しました。");

  await user.click(within(section).getByRole("button", { name: "廃止" }));
  expect(api.retireOrganization).not.toHaveBeenCalled();
  await user.selectOptions(screen.getByLabelText("責任者の扱い"), "transfer");
  await user.selectOptions(screen.getByLabelText("異動先"), departmentId);
  await user.click(screen.getByRole("button", { name: "廃止する" }));
  expect(api.retireOrganization).toHaveBeenCalledWith({
    id: sectionId,
    managerDeparture: {
      kind: "transfer",
      userId: chiefId,
      organizationId: departmentId,
      replacements: [],
    },
  });
  await screen.findByText("組織を廃止しました。");
});

it("allows HR to hire, edit employee details and transfer staff", async () => {
  const user = renderApp(routes.employees);
  await screen.findByRole("heading", { name: "社員一覧" });
  await user.type(screen.getByLabelText("社員番号"), "E-4");
  await user.type(screen.getByLabelText("氏名"), "新入社員");
  await user.type(
    screen.getByLabelText("Google アカウントのメールアドレス"),
    "new@example.test",
  );
  await user.selectOptions(screen.getByLabelText("所属組織"), departmentId);
  await user.selectOptions(screen.getByLabelText("拠点"), officeId);
  expect(
    within(screen.getByLabelText("役職")).queryByRole("option", {
      name: "代表",
    }),
  ).toBeNull();
  await user.selectOptions(screen.getByLabelText("役職"), positionId);
  await user.click(screen.getByRole("button", { name: "登録する" }));
  expect(api.createEmployee).toHaveBeenCalledWith({
    name: "新入社員",
    employeeNumber: "E-4",
    email: "new@example.test",
    organizationId: departmentId,
    officeId,
    positionId,
  });
  await screen.findByText("社員を登録しました。");

  const employee = screen.getByRole("row", { name: /E-2.*後任候補/ });
  await user.click(within(employee).getByRole("button", { name: "情報変更" }));
  expect(
    screen.queryByLabelText("Google アカウントのメールアドレス"),
  ).toBeNull();
  await user.clear(screen.getByLabelText("氏名"));
  await user.type(screen.getByLabelText("氏名"), "新しい氏名");
  await user.click(screen.getByRole("button", { name: "変更を保存" }));
  expect(api.updateEmployee).toHaveBeenCalledWith({
    userId: successorId,
    name: "新しい氏名",
    employeeNumber: "E-2",
  });
  await screen.findByText("社員情報を変更しました。");

  await user.click(within(employee).getByRole("button", { name: "異動" }));
  await user.selectOptions(screen.getByLabelText("所属組織"), sectionId);
  await user.click(screen.getByRole("button", { name: "変更を保存" }));
  expect(api.transferEmployee).toHaveBeenCalledWith({
    userId: successorId,
    assignment: { organizationId: sectionId, officeId, positionId },
    replacements: [],
  });
  await screen.findByText("人事異動を登録しました。");
});

it("submits a manager's retirement together with a successor and offers president succession", async () => {
  const user = renderApp(routes.employees);
  const manager = await screen.findByRole("row", { name: /E-1.*部長/ });
  await user.click(within(manager).getByRole("button", { name: "退職" }));
  await user.selectOptions(screen.getByLabelText("営業部の後任"), successorId);
  await user.click(screen.getByRole("button", { name: "退職を登録する" }));
  expect(api.retireEmployee).toHaveBeenCalledWith({
    userId: managerUserId,
    replacements: [
      { organizationId: departmentId, managerUserId: successorId },
    ],
  });
  await screen.findByText("退職を登録しました。");

  const president = screen.getByRole("row", { name: /E-3.*課長.*代表/ });
  await user.click(within(president).getByRole("button", { name: "社長交代" }));
  await user.selectOptions(screen.getByLabelText("後任の社長"), successorId);
  await user.selectOptions(
    screen.getByLabelText("現社長の交代後の役職"),
    positionId,
  );
  await user.click(screen.getByRole("button", { name: "変更を保存" }));
  expect(api.transferPresidentPosition).toHaveBeenCalledWith({
    outgoingUserId: chiefId,
    incomingUserId: successorId,
    outgoingPositionId: positionId,
  });
  await screen.findByText("社長の交代を登録しました。");
});

it("omits organization operations that change employees when only organization management is granted", async () => {
  auth.user.data.permissions = ["organizations:manage"];
  const user = renderApp(routes.organizations);
  const section = await screen.findByRole("row", { name: /営業課.*課長/ });
  expect(screen.queryByRole("heading", { name: "組織の新設" })).toBeNull();
  await user.click(within(section).getByRole("button", { name: "廃止" }));
  expect(screen.getByRole("heading", { name: "組織の廃止" })).toBeTruthy();
  expect(screen.queryByLabelText("責任者の扱い")).toBeNull();
});

it.each([routes.organizations, routes.employees])(
  "hides management navigation and blocks direct access to %s",
  async (route) => {
    auth.user.data.permissions = [];
    renderApp(route);
    await screen.findByRole("heading", { name: "アクセス権限がありません" });
    expect(screen.queryByRole("link", { name: "組織管理" })).toBeNull();
    expect(screen.queryByRole("link", { name: "社員管理" })).toBeNull();
    expect(api.listOrganizations).not.toHaveBeenCalled();
    expect(api.listEmployees).not.toHaveBeenCalled();
  },
);
