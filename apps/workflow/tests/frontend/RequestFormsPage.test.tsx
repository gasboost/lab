// @vitest-environment jsdom

import { BootstrapProvider } from "@gasboost/bootstrap/react";
import { AppsScriptRpcError } from "@gasboost/client";
import {
  focusManager,
  onlineManager,
  type QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppType } from "../../src/backend/main";
import { AuthApp } from "../../src/frontend/components/AuthApp";
import { createQueryClient } from "../../src/frontend/lib/query";
import type {
  ChildField,
  RequestFormDefinition,
} from "../../src/shared/requestForm";
import { definitionErrors } from "../../src/shared/requestFormRules";
import { routes } from "../../src/shared/routes";

const { api, auth } = vi.hoisted(() => ({
  api: {
    listRequestForms: vi.fn(),
    listRequestFormAudienceOptions: vi.fn(),
    getRequestForm: vi.fn(),
    createRequestForm: vi.fn(),
    editRequestForm: vi.fn(),
    duplicateRequestForm: vi.fn(),
    publishRequestForm: vi.fn(),
    republishRequestForm: vi.fn(),
    retireRequestForm: vi.fn(),
    deleteRequestForm: vi.fn(),
    previewRequestForm: vi.fn(),
  },
  auth: {
    user: {
      id: "manager",
      name: "総務",
      data: { permissions: [] as string[] },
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

type Detail = AppType["getRequestForm"]["result"];
type Listing = AppType["listRequestForms"]["result"];
const day = "2026-12-03";
let queryClient: QueryClient;

beforeEach(() => {
  vi.resetAllMocks();
  auth.user.data.permissions = [
    "list",
    "read",
    "create",
    "edit",
    "duplicate",
    "publish",
    "republish",
    "retire",
    "delete",
    "preview",
  ].map((operation) => `requestForms:${operation}`);
  queryClient = createQueryClient();
  queryClient.setDefaultOptions({
    queries: { ...queryClient.getDefaultOptions().queries, retry: false },
  });
  api.listRequestForms.mockResolvedValue({ forms: [], positions: [] });
  api.listRequestFormAudienceOptions.mockResolvedValue({
    employee: [],
    organization: [],
    office: [],
    position: [],
  });
  api.previewRequestForm.mockImplementation(
    async (definition: RequestFormDefinition) => {
      expect(definitionErrors(definition)).toEqual([]);
      return { options: {}, unavailableInitials: {}, today: day };
    },
  );
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
});

function openApp(entry: string = routes.requestForms) {
  const user = userEvent.setup({ applyAccept: false });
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

function field(
  label: string,
  type: ChildField["type"],
  settings: Partial<Omit<ChildField, "type">> = {},
): ChildField {
  return {
    id: crypto.randomUUID(),
    type,
    label,
    description: "",
    required: false,
    ...settings,
  };
}

function savedForm(
  draft: RequestFormDefinition,
  published: RequestFormDefinition | null = null,
) {
  const detail: Detail = {
    id: crypto.randomUUID(),
    revision: crypto.randomUUID(),
    draft,
    published,
    status: published ? "published" : "draft",
  };
  const listing: Listing = {
    forms: [
      {
        id: detail.id,
        revision: detail.revision,
        name: draft.name,
        publishedName: published?.name ?? null,
        status: detail.status,
      },
    ],
    positions: [],
  };
  api.listRequestForms.mockResolvedValue(listing);
  api.getRequestForm.mockResolvedValue(detail);
  return detail;
}

it("管理画面で項目の種類・順序・選択肢と制約を設定し、下書きを保存する", async () => {
  const user = openApp(routes.home);
  await user.click(
    within(screen.getByRole("navigation")).getByRole("link", {
      name: "申請フォーム管理",
    }),
  );
  await user.click(screen.getByRole("button", { name: "新規作成" }));
  await user.click(screen.getByRole("button", { name: "下書き保存" }));
  await screen.findByText("フォーム名を入力してください。");

  await user.type(screen.getByLabelText("フォーム名"), "有給休暇");
  await user.click(screen.getByRole("button", { name: "項目を追加" }));
  await user.clear(screen.getByLabelText("項目名"));
  await user.type(screen.getByLabelText("項目名"), "取得区分");
  const type = screen.getByLabelText("項目の種類");
  expect(within(type).getAllByRole("option")).toHaveLength(16);
  await user.selectOptions(type, "select");
  await user.type(
    screen.getByLabelText("選択肢（1行に1件）"),
    "全日{Enter}半日",
  );
  await user.click(screen.getByRole("checkbox", { name: "必須" }));
  await user.click(screen.getByText("初期値・入力制約"));
  await user.selectOptions(screen.getByLabelText("初期値"), "全日");

  await user.click(screen.getByRole("button", { name: "項目を追加" }));
  await user.click(screen.getByRole("button", { name: "項目 2を上へ" }));
  api.createRequestForm.mockImplementation(
    async (draft: RequestFormDefinition) => savedForm(draft),
  );
  await user.click(screen.getByRole("button", { name: "下書き保存" }));
  await screen.findByText("下書きを保存しました。");
  expect(api.createRequestForm).toHaveBeenCalledWith({
    name: "有給休暇",
    fields: [
      expect.objectContaining({ label: "項目 2", type: "text" }),
      expect.objectContaining({
        label: "取得区分",
        type: "select",
        options: ["全日", "半日"],
        initial: "全日",
        required: true,
      }),
    ],
  });
  await user.click(await screen.findByRole("button", { name: "開く・編集" }));
  expect(await screen.findByDisplayValue("取得区分")).toBeDefined();
});

const leaveStart = field("取得開始日", "date", {
  required: true,
  minDays: 0,
  maxDays: 7,
});
const leaveEnd = field("取得終了日", "date", {
  required: true,
  compare: { fieldId: leaveStart.id, operator: "gte" },
});
const quantity = field("数量", "integer", { minNumber: 1, initial: 2 });
const unitPrice = field("単価", "number", { decimalPlaces: 2, initial: 0.1 });
const amount = field("明細金額", "calculation", {
  formula: {
    operation: "multiply",
    leftId: quantity.id,
    rightId: unitPrice.id,
  },
});
const receipt = field("領収書", "file", {
  formats: [".pdf"],
  maxBytes: 4,
  minCount: 1,
  maxCount: 1,
});
const category = field("経費区分", "select", {
  options: ["交通費", "その他"],
  initial: "交通費",
});
const samples: RequestFormDefinition[] = [
  {
    name: "有給休暇",
    fields: [
      leaveStart,
      leaveEnd,
      field("取得区分", "select", { options: ["全日", "半日"] }),
      field("理由", "textarea"),
    ],
  },
  {
    name: "出張",
    fields: [
      field("出張先", "text"),
      field("出張開始日", "date"),
      field("出張終了日", "date"),
      field("出張目的", "textarea"),
      field("概算費用", "number", { minNumber: 0 }),
    ],
  },
  {
    name: "経費精算",
    fields: [
      field("支払日", "date"),
      field("支払先", "text"),
      category,
      field("金額", "number"),
      field("用途", "textarea", {
        requiredWhen: { fieldId: category.id, equals: "その他" },
      }),
      receipt,
    ],
  },
  {
    name: "物品購入",
    fields: [
      field("品名", "text"),
      quantity,
      unitPrice,
      { ...amount, label: "合計金額" },
      field("購入目的", "textarea"),
      field("見積書", "file"),
    ],
  },
  {
    name: "時間外勤務",
    fields: [
      field("勤務日", "date"),
      field("開始時刻", "time", { minTemporal: "06:00" }),
      field("終了時刻", "time", { maxTemporal: "23:00" }),
      field("勤務理由", "textarea"),
    ],
  },
];

it.each(samples)(
  "「$name」の定義を開いて各項目をプレビューする",
  async (definition) => {
    savedForm(definition);
    const user = openApp();
    await user.click(await screen.findByRole("button", { name: "開く・編集" }));
    await user.click(
      await screen.findByRole("button", { name: "下書きをプレビュー" }),
    );
    const heading = await screen.findByRole("heading", {
      name: "下書きのプレビュー",
    });
    const preview = within(heading.parentElement as HTMLElement);
    for (const entry of definition.fields)
      expect(preview.getByLabelText(entry.label)).toBeDefined();
    expect(api.previewRequestForm).toHaveBeenCalledWith(definition);
  },
);

it("プレビューで日付の相対範囲と項目間比較を検証する", async () => {
  const sample = samples[0];
  if (!sample) throw new Error("休暇の定義が必要です");
  savedForm(sample);
  const user = openApp();
  await user.click(await screen.findByRole("button", { name: "開く・編集" }));
  await user.click(
    await screen.findByRole("button", { name: "下書きをプレビュー" }),
  );
  const start = await screen.findByLabelText("取得開始日");
  const end = screen.getByLabelText("取得終了日");
  fireEvent.change(start, { target: { value: "2026-12-02" } });
  fireEvent.change(end, { target: { value: "2026-12-01" } });
  await user.click(screen.getByRole("button", { name: "入力を確認" }));
  await screen.findByText("当日を基準とした許容期間外です。");
  await screen.findByText("項目間の比較条件を満たしていません。");
  fireEvent.change(start, { target: { value: day } });
  fireEvent.change(end, { target: { value: day } });
  await screen.findByText("入力制約を満たしています。");
});

it("ファイル形式・サイズと条件付き必須をプレビューで検証する", async () => {
  const sample = samples[2];
  if (!sample) throw new Error("経費の定義が必要です");
  savedForm(sample);
  const user = openApp();
  await user.click(await screen.findByRole("button", { name: "開く・編集" }));
  await user.click(
    await screen.findByRole("button", { name: "下書きをプレビュー" }),
  );
  await user.selectOptions(await screen.findByLabelText("経費区分"), "その他");
  const input = screen.getByLabelText("領収書");
  await user.upload(
    input,
    new File(["12345"], "領収書.txt", { type: "text/plain" }),
  );
  await user.click(screen.getByRole("button", { name: "入力を確認" }));
  await screen.findByText("許可されていないファイル形式です。");
  await screen.findByText("必須項目です。");
  await user.upload(
    input,
    new File(["12345"], "領収書.pdf", { type: "application/pdf" }),
  );
  await screen.findByText("添付ファイルのサイズ上限を超えています。");
  await user.upload(
    input,
    new File(["1234"], "領収書.pdf", { type: "application/pdf" }),
  );
  await user.type(screen.getByLabelText("用途"), "用途を入力");
  await screen.findByText("入力制約を満たしています。");
});

it("明細を追加・削除すると掛け算と明細合計が更新される", async () => {
  const repeatId = crypto.randomUUID();
  savedForm({
    name: "明細付きの物品購入",
    fields: [
      {
        id: repeatId,
        type: "repeat",
        label: "購入明細",
        required: true,
        description: "",
        maxCount: 2,
        children: [quantity, unitPrice, amount],
      },
      field("総額", "calculation", {
        formula: { operation: "sum", repeatId, childId: amount.id },
      }),
    ],
  });
  const user = openApp();
  await user.click(await screen.findByRole("button", { name: "開く・編集" }));
  await user.click(
    await screen.findByRole("button", { name: "下書きをプレビュー" }),
  );
  const add = await screen.findByRole("button", { name: "明細を追加" });
  await user.click(add);
  expect(screen.getByLabelText("明細金額").textContent).toBe("0.2");
  await user.click(add);
  expect(add).toHaveProperty("disabled", true);
  expect(screen.getByLabelText("総額").textContent).toBe("0.4");
  await user.click(screen.getByRole("button", { name: "明細 1を削除" }));
  expect(screen.getByLabelText("総額").textContent).toBe("0.2");
});

it("権限がある操作だけを表示し、公開済み定義をプレビューできる", async () => {
  auth.user.data.permissions = [
    "requestForms:list",
    "requestForms:read",
    "requestForms:preview",
  ];
  const old = { name: "公開済み", fields: [field("以前の項目", "text")] };
  savedForm({ name: "下書き", fields: [field("新しい項目", "text")] }, old);
  const user = openApp();
  await screen.findByText("下書き");
  expect(screen.queryByRole("button", { name: "新規作成" })).toBeNull();
  expect(screen.queryByRole("button", { name: "変更を公開" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "詳細" }));
  await user.click(
    await screen.findByRole("button", { name: "公開済み定義をプレビュー" }),
  );
  await screen.findByLabelText("以前の項目");
  expect(api.previewRequestForm).toHaveBeenCalledWith(old);
});

it("公開に失敗すると管理操作のエラーを表示する", async () => {
  const draft = savedForm({ name: "公開前", fields: [] });
  api.publishRequestForm.mockRejectedValue(
    new AppsScriptRpcError({
      code: "EMPTY_REQUEST_FORM",
      message: "公開には項目が1件以上必要です。",
    }),
  );
  const user = openApp();
  await user.click(await screen.findByRole("button", { name: "公開" }));
  await user.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "公開する",
    }),
  );
  await screen.findByText("公開には項目が1件以上必要です。");
  expect(api.publishRequestForm).toHaveBeenCalledWith({
    id: draft.id,
    revision: draft.revision,
  });
});

it.each([
  ["inactive", "設定された初期値は、現在のマスタで利用できません。"],
  [
    "outOfScope",
    "設定された初期値は、この申請者の選択範囲に含まれていません。",
  ],
] as const)(
  "%s の参照初期値は空欄になり、その理由が項目に関連付けられる",
  async (reason, message) => {
    const initial = crypto.randomUUID();
    const alternate = crypto.randomUUID();
    const reference = field("担当者", "employee", {
      initial,
      reference: { scope: "sameOffice" },
    });
    savedForm({ name: "担当者指定", fields: [reference] });
    api.previewRequestForm.mockResolvedValue({
      today: day,
      options: {
        [reference.id]: [{ id: alternate, name: "同じ拠点の社員" }],
      },
      unavailableInitials: { [reference.id]: reason },
    });
    const user = openApp();
    await user.click(await screen.findByRole("button", { name: "開く・編集" }));
    await user.click(
      await screen.findByRole("button", { name: "下書きをプレビュー" }),
    );
    const input = await screen.findByLabelText("担当者");
    expect(input).toHaveProperty("value", "");
    const warning = screen.getByText(message);
    expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(
      warning.id,
    );
    await user.selectOptions(input, alternate);
    expect(input).toHaveProperty("value", alternate);
  },
);

it("1,000件を超える初期明細を保持し、別ページの編集と削除を合計に反映する", async () => {
  const repeatId = crypto.randomUUID();
  savedForm({
    name: "多数の購入明細",
    fields: [
      {
        id: repeatId,
        type: "repeat",
        label: "購入明細",
        required: true,
        description: "",
        initial: 1001,
        children: [{ ...quantity, required: true }, unitPrice, amount],
      },
      field("総額", "calculation", {
        formula: { operation: "sum", repeatId, childId: amount.id },
      }),
    ],
  });
  const user = openApp();
  await user.click(await screen.findByRole("button", { name: "開く・編集" }));
  await user.click(
    await screen.findByRole("button", { name: "下書きをプレビュー" }),
  );
  const total = await screen.findByLabelText("総額");
  expect(total.textContent).toBe("200.2");
  expect(screen.getByText("全1001件 · 1 / 51ページ")).toBeDefined();
  expect(
    screen.getAllByRole("button", { name: /明細 \d+を削除/ }),
  ).toHaveLength(20);
  const first = within(
    screen.getByRole("group", { name: "明細 1" }),
  ).getByLabelText("数量");
  fireEvent.change(first, { target: { value: "6" } });
  expect(total.textContent).toBe("200.6");

  await user.click(screen.getByRole("button", { name: "次のページ" }));
  expect(screen.queryByRole("group", { name: "明細 1" })).toBeNull();
  expect(screen.getByRole("group", { name: "明細 21" })).toBeDefined();
  await user.click(screen.getByRole("button", { name: "明細 21を削除" }));
  expect(total.textContent).toBe("200.4");
  expect(screen.getByText("全1000件 · 2 / 50ページ")).toBeDefined();

  await user.click(screen.getByRole("button", { name: "前のページ" }));
  const restored = within(
    screen.getByRole("group", { name: "明細 1" }),
  ).getByLabelText("数量");
  expect(restored).toHaveProperty("value", "6");
  fireEvent.change(restored, { target: { value: "" } });
  await user.click(screen.getByRole("button", { name: "次のページ" }));
  await user.click(screen.getByRole("button", { name: "入力を確認" }));
  expect(await screen.findByText("入力内容を確認してください。")).toBeDefined();
});

it("編集保存では一覧のみ更新し、詳細を再表示すると最新の定義を読み込む", async () => {
  const first = { name: "編集前", fields: [field("件名", "text")] };
  const detail = savedForm(first);
  const user = openApp();
  await user.click(await screen.findByRole("button", { name: "開く・編集" }));
  const input = await screen.findByLabelText("フォーム名");
  await user.clear(input);
  await user.type(input, "編集後");
  const next = { ...first, name: "編集後" };
  const revised = { ...detail, draft: next, revision: crypto.randomUUID() };
  api.editRequestForm.mockImplementation(async () => {
    api.listRequestForms.mockResolvedValue({
      forms: [
        {
          id: detail.id,
          name: next.name,
          revision: revised.revision,
          status: "draft",
          publishedName: null,
        },
      ],
      positions: [],
    });
    return { id: detail.id, revision: revised.revision };
  });

  await user.click(screen.getByRole("button", { name: "下書き保存" }));
  await screen.findByRole("heading", { name: "編集後" });
  expect(api.listRequestForms).toHaveBeenCalledTimes(2);
  expect(api.getRequestForm).toHaveBeenCalledTimes(1);
  api.getRequestForm.mockResolvedValue(revised);
  await user.click(screen.getByRole("button", { name: "開く・編集" }));
  expect(await screen.findByDisplayValue("編集後")).toBeDefined();
  expect(api.getRequestForm).toHaveBeenCalledTimes(2);
  expect(api.listRequestForms).toHaveBeenCalledTimes(2);
});

it("フォーカス・再接続・キャッシュ有効中の再表示を抑止し、手動更新で他ユーザーの変更を反映する", async () => {
  const first = { name: "当初のフォーム", fields: [field("件名", "text")] };
  const detail = savedForm(first);
  const user = openApp();
  await user.click(await screen.findByRole("button", { name: "開く・編集" }));
  await screen.findByDisplayValue(first.name);
  await user.click(screen.getByRole("button", { name: "一覧へ戻る" }));
  const nav = within(screen.getByRole("navigation"));
  await user.click(nav.getByRole("link", { name: "ホーム" }));
  await user.click(nav.getByRole("link", { name: "申請フォーム管理" }));
  await screen.findByRole("heading", { name: first.name });

  // Fresh queries already ignore focus changes. Also exercise the stale case.
  act(() => {
    queryClient.setQueryData<Listing>(
      ["request-forms", "list", auth.user.id],
      (cache) => cache,
      { updatedAt: Date.now() - 61_000 },
    );
  });
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
  });
  expect(api.listRequestForms).toHaveBeenCalledTimes(1);
  expect(api.getRequestForm).toHaveBeenCalledTimes(1);

  const revised = {
    ...detail,
    draft: { ...first, name: "他ユーザーが変更" },
    revision: crypto.randomUUID(),
  };
  api.listRequestForms.mockResolvedValue({
    forms: [
      {
        id: detail.id,
        name: revised.draft.name,
        revision: revised.revision,
        status: "draft",
        publishedName: null,
      },
    ],
    positions: [],
  });
  api.getRequestForm.mockResolvedValue(revised);
  await user.click(screen.getByRole("button", { name: "一覧を更新" }));
  await screen.findByRole("heading", { name: revised.draft.name });
  expect(api.listRequestForms).toHaveBeenCalledTimes(2);
  expect(api.getRequestForm).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "開く・編集" }));
  expect(await screen.findByDisplayValue(revised.draft.name)).toBeDefined();
  expect(api.getRequestForm).toHaveBeenCalledTimes(2);
});
