import { AUTH_ERROR_CODES } from "@gasboost/auth/errors";
import { SheetDB, SheetTable } from "@gasboost/sheetorm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Employee } from "../../src/backend/domain/Employee";
import { Office } from "../../src/backend/domain/Office";
import { Organization } from "../../src/backend/domain/Organization";
import { Position } from "../../src/backend/domain/Position";
import { RequestForm } from "../../src/backend/domain/RequestForm";
import { approvalRouteTable } from "../../src/backend/infrastructure/approvalRouteTable";
import { employeeTable } from "../../src/backend/infrastructure/employeeTable";
import { officeTable } from "../../src/backend/infrastructure/officeTable";
import { organizationTable } from "../../src/backend/infrastructure/organizationTable";
import { positionTable } from "../../src/backend/infrastructure/positionTable";
import { requestFormTable } from "../../src/backend/infrastructure/requestFormTable";
import { SheetRequestFormRepository } from "../../src/backend/infrastructure/SheetRequestFormRepository";
import { authorization } from "../../src/backend/lib/auth";
import { type DB, db } from "../../src/backend/lib/db";
import { container } from "../../src/backend/lib/di";
import { sheetGateway, spreadsheetId } from "../../src/backend/lib/sheets";
import app from "../../src/backend/main";
import type {
  ChildField,
  FieldType,
  FormField,
  RequestFormDefinition,
} from "../../src/shared/requestForm";
import { authorizationTables } from "../../src/shared/tables";
import { signIn } from "../mocks/signIn";

const id = () => Utilities.getUuid();
function field(
  type: ChildField["type"],
  label: string,
  settings: Partial<Omit<ChildField, "type">> = {},
): ChildField {
  return {
    id: id(),
    label,
    type,
    description: "",
    required: false,
    ...settings,
  };
}
function definition(name = "申請書"): RequestFormDefinition {
  return { name, fields: [field("text", "件名", { required: true })] };
}
const rows = {
  employees: [] as string[],
  offices: [] as string[],
  organizations: [] as string[],
  positions: [] as string[],
};

beforeEach(() => {
  const keys = db
    .table(requestFormTable.name)
    .find()
    .map(({ id }) => id);
  if (keys.length) db.table(requestFormTable.name).delete(keys);
});

afterEach(() => {
  vi.useRealTimers();
  if (rows.employees.length)
    db.table(employeeTable.name).delete(rows.employees.splice(0));
  if (rows.offices.length)
    db.table(officeTable.name).delete(rows.offices.splice(0));
  if (rows.organizations.length)
    db.table(organizationTable.name).delete(rows.organizations.splice(0));
  if (rows.positions.length)
    db.table(positionTable.name).delete(rows.positions.splice(0));
});

describe("申請フォームの状態遷移", () => {
  it("編集済みの下書きと直近の公開定義を保持し、廃止と再公開を区別する", () => {
    const first = definition();
    const form = new RequestForm(id(), first, id());
    const formId = form.id;
    form.checkDeletable();
    form.publish(id());
    const next = definition("申請書 改訂");
    form.edit(next, id());
    expect(form).toMatchObject({
      id: formId,
      status: "published",
      draft: next,
      published: first,
    });
    expect(() => form.checkDeletable()).toThrow("公開したことのある");
    expect(form.occupiesName(first.name)).toBe(true);
    form.retire(id());
    expect(form.occupiesName(first.name)).toBe(false);
    expect(form.published).toEqual(first);
    form.publish(id());
    expect(form).toMatchObject({ status: "published", published: next });
  });
  it("下書き・公開済み定義の受け渡しでネストした可変参照を共有しない", () => {
    const choice = field("select", "区分", { options: ["全日", "半日"] });
    const detail: Extract<FormField, { type: "repeat" }> = {
      id: id(),
      type: "repeat",
      label: "明細",
      description: "",
      required: false,
      children: [choice],
    };
    const source = { name: "原本", fields: [detail] };
    const expected = structuredClone(source);
    const form = new RequestForm(id(), source, id());
    choice.options?.push("対象外");
    detail.children.push(field("text", "追加"));
    source.fields.pop();
    expect(form.draft).toEqual(expected);

    form.publish(id());
    const draft = form.draft;
    draft.name = "別名";
    if (draft.fields[0]?.type === "repeat") {
      draft.fields[0].children[0]?.options?.push("変更");
      draft.fields[0].children.pop();
    }
    const published = form.published;
    published?.fields.pop();
    expect(form.draft).toEqual(expected);
    expect(form.published).toEqual(expected);

    const updated = { ...structuredClone(expected), name: "改訂" };
    form.edit(updated, id());
    updated.fields.pop();
    expect(form.draft.fields).toHaveLength(1);
    expect(form.published).toEqual(expected);
  });
});

describe("申請フォームの保存とユースケース", () => {
  it("全管理操作を実Repositoryに接続し、再読込後の下書きと最新公開のみを保持する", async () => {
    const actor = await signIn("総務担当者");
    const scope = container.createScope();
    const source = definition();
    const created = scope
      .resolve("createRequestForm")
      .execute(source, actor.userId);
    expect(scope.resolve("listRequestForms").execute().forms).toEqual([
      { ...created, name: source.name, publishedName: null, status: "draft" },
    ]);
    const read = scope.resolve("getRequestForm");
    expect(read.execute(created.id)).toMatchObject({
      draft: source,
      published: null,
    });
    const live = scope
      .resolve("publishRequestForm")
      .execute(created, actor.userId);
    const updated = definition("変更後");
    const saved = scope
      .resolve("editRequestForm")
      .execute({ ...live, definition: updated }, actor.userId);
    expect(
      new SheetRequestFormRepository(db).find({ id: created.id })[0],
    ).toMatchObject({
      draft: updated,
      published: source,
      revision: saved.revision,
      status: "published",
    });
    expect(() =>
      scope.resolve("publishRequestForm").execute(live, actor.userId),
    ).toThrow("更新されました");
    expect(() =>
      scope.resolve("createRequestForm").execute(source, actor.userId),
    ).toThrow("同名");
    const republished = scope
      .resolve("publishRequestForm")
      .execute(saved, actor.userId);
    expect(read.execute(created.id)).toMatchObject({
      draft: updated,
      published: updated,
    });
    const copy = scope
      .resolve("duplicateRequestForm")
      .execute({ ...republished, name: "複製" }, actor.userId);
    expect(read.execute(copy.id)).toMatchObject({
      status: "draft",
      published: null,
      draft: { ...updated, name: "複製" },
    });
    scope.resolve("deleteRequestForm").execute(copy, actor.userId);
    expect(() => read.execute(copy.id)).toThrow("見つかりません");
    expect(() =>
      scope.resolve("deleteRequestForm").execute(republished, actor.userId),
    ).toThrow("公開したことのある");

    const retired = scope
      .resolve("retireRequestForm")
      .execute(republished, actor.userId);
    expect(read.execute(created.id)).toMatchObject({
      status: "retired",
      published: updated,
    });
    scope.resolve("createRequestForm").execute(updated, actor.userId);
    expect(() =>
      scope.resolve("republishRequestForm").execute(retired, actor.userId),
    ).toThrow("同名");
    const renamed = scope.resolve("editRequestForm").execute(
      {
        ...retired,
        definition: { ...updated, name: "名称変更して再公開" },
      },
      actor.userId,
    );
    scope.resolve("republishRequestForm").execute(renamed, actor.userId);
    expect(read.execute(created.id)).toMatchObject({
      status: "published",
      published: { ...updated, name: "名称変更して再公開" },
    });
  });

  it.each(["employee", "organization", "office", "position"] as const)(
    "%s 参照の初期値は実在する有効なマスタに限り公開できる",
    async (type) => {
      const { userId } = await signIn("総務担当者");
      const officeId = id();
      const organizationId = id();
      const positionId = id();
      const employeeId = id();
      rows.offices.push(officeId);
      rows.organizations.push(organizationId);
      rows.positions.push(positionId);
      rows.employees.push(employeeId);

      const office = new Office(officeId, "本社");
      const organization = new Organization(
        organizationId,
        "総務部",
        "department",
        null,
        userId,
      );
      const position = new Position(positionId, "主任", false);
      const employee = new Employee(
        employeeId,
        { employeeNumber: "123", name: "担当者", email: "staff@example.test" },
        { officeId, organizationId, positionId },
      );
      const masters = { employee, organization, office, position };
      const writeMaster = {
        employee: () => container.resolve("employeeRepository").save(employee),
        organization: () =>
          container.resolve("organizationRepository").save(organization),
        office: () => container.resolve("officeRepository").save(office),
        position: () => container.resolve("positionRepository").save(position),
      }[type];
      const activeId = {
        employee: employeeId,
        organization: organizationId,
        office: officeId,
        position: positionId,
      }[type];
      const reference = field(type, "マスタ参照", { initial: id() });
      const repeat: Extract<FormField, { type: "repeat" }> = {
        id: id(),
        label: "明細",
        type: "repeat",
        description: "",
        required: false,
        children: [reference],
      };
      const definition = { name: "マスタ初期値", fields: [repeat] };
      writeMaster();
      const created = container
        .resolve("createRequestForm")
        .execute(definition, userId);
      const publish = container.resolve("publishRequestForm");
      expect(() => publish.execute(created, userId)).toThrow(
        "初期値には有効なマスタ",
      );
      const valid = {
        ...definition,
        fields: [
          { ...repeat, children: [{ ...reference, initial: activeId }] },
        ],
      };
      const edited = container
        .resolve("editRequestForm")
        .execute({ ...created, definition: valid }, userId);
      const published = publish.execute(edited, userId);
      masters[type].retire();
      writeMaster();

      expect(() => publish.execute(published, userId)).toThrow(
        "初期値には有効なマスタ",
      );
      const stored = container.resolve("getRequestForm").execute(published.id);
      expect(stored.published).toEqual(valid);
      expect(stored.revision).toBe(published.revision);
    },
  );

  it("有効なマスタのみから、本人と同じ拠点・組織や指定役職を選択できる", async () => {
    const { userId } = await signIn("総務担当者");
    const employees = container.resolve("employeeRepository");
    const [actor] = employees.find({ userId });
    if (!actor) throw new Error("社員が必要です");
    const { officeId, organizationId, positionId } = actor;
    const other = { officeId: id(), organizationId: id(), positionId: id() };
    const retired = { officeId: id(), organizationId: id(), positionId: id() };
    for (const entry of [actor, other, retired]) {
      const status = entry === retired ? "retired" : "active";
      container
        .resolve("officeRepository")
        .save(new Office(entry.officeId, "拠点", status));
      container
        .resolve("organizationRepository")
        .save(
          new Organization(
            entry.organizationId,
            "組織",
            "department",
            null,
            userId,
            status,
          ),
        );
      container
        .resolve("positionRepository")
        .save(new Position(entry.positionId, "役職", false, status));
      rows.offices.push(entry.officeId);
      rows.organizations.push(entry.organizationId);
      rows.positions.push(entry.positionId);
    }

    function employee(
      name: string,
      assignment: typeof other,
      status: "active" | "retired" = "active",
    ) {
      const employeeId = id();
      rows.employees.push(employeeId);
      employees.save(
        new Employee(
          employeeId,
          {
            employeeNumber: employeeId,
            email: `${employeeId}@example.test`,
            name,
          },
          assignment,
          status,
        ),
      );
      return employeeId;
    }
    const coworker = employee("同僚", { ...other, officeId, organizationId });
    const colleague = employee("別拠点", { ...other, positionId });
    const formerEmployee = employee(
      "退職者",
      { officeId, organizationId, positionId },
      "retired",
    );

    const employeeFields = [
      field("employee", "全員"),
      field("employee", "同じ拠点", { reference: { scope: "sameOffice" } }),
      field("employee", "同じ組織", {
        reference: { scope: "sameOrganization" },
      }),
      field("employee", "指定役職", {
        reference: { scope: "position", positionId },
      }),
    ];
    const masterFields = (
      ["organization", "office", "position"] as const
    ).flatMap((type) => [
      field(type, "全件"),
      field(type, "本人と同じ", { reference: { scope: "own" } }),
    ]);
    const inactiveDefault = field("employee", "退職者の初期値", {
      initial: formerEmployee,
    });
    const outOfScopeDefault = field("employee", "別拠点の初期値", {
      initial: colleague,
      reference: { scope: "sameOffice" },
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T16:10:00Z"));
    const result = container.resolve("previewRequestForm").execute(
      {
        name: "社員参照",
        fields: [
          ...employeeFields,
          ...masterFields,
          inactiveDefault,
          outOfScopeDefault,
        ],
      },
      userId,
    );
    expect(result.today).toBe("2026-12-03");
    expect(result.unavailableInitials).toEqual({
      [inactiveDefault.id]: "inactive",
      [outOfScopeDefault.id]: "outOfScope",
    });
    const optionIds = (fields: ChildField[]) =>
      fields.map(({ id }) =>
        result.options[id]?.map((option) => option.id).sort(),
      );
    expect(optionIds(employeeFields)).toEqual([
      [userId, coworker, colleague].sort(),
      [userId, coworker].sort(),
      [userId, coworker].sort(),
      [userId, colleague].sort(),
    ]);
    expect(optionIds(masterFields)).toEqual([
      [organizationId, other.organizationId].sort(),
      [organizationId],
      [officeId, other.officeId].sort(),
      [officeId],
      [positionId, other.positionId].sort(),
      [positionId],
    ]);
  });
});

const managementTables = [
  authorizationTables.role.name,
  authorizationTables.permission.name,
  employeeTable.name,
];

describe("申請フォームのSheets読み取りとロック", () => {
  it.each([
    ["listRequestForms", [positionTable.name]],
    ["getRequestForm", []],
  ] as const)(
    "%s はRPCごとの1バッチで必要テーブルだけを読み取る",
    async (rpc, extra) => {
      const actor = await signIn("総務担当者");
      const other = await signIn("総務担当者");
      const created = container
        .resolve("createRequestForm")
        .execute(definition(), actor.userId);
      const input = rpc === "getRequestForm" ? { id: created.id } : undefined;
      using read = vi.spyOn(sheetGateway, "read");
      using batch = vi.spyOn(sheetGateway, "readMany");
      using clear = vi.spyOn(SheetDB.prototype, "clearPreload");

      await Promise.all([
        app.dispatch(rpc, input, actor.metadata),
        app.dispatch(rpc, input, other.metadata),
      ]);
      const expected = [
        ...managementTables,
        requestFormTable.name,
        ...extra,
      ].map((sheetName) => ({ sheetName, dbId: spreadsheetId }));
      expect(batch.mock.calls).toEqual([[expected], [expected]]);
      expect(read).not.toHaveBeenCalled();
      expect(clear).toHaveBeenCalledTimes(2);
      expect(clear.mock.contexts[0]).not.toBe(clear.mock.contexts[1]);
    },
  );

  it("2件の同名作成と、同じrevisionの2件の編集はそれぞれ一方だけが成功する", async () => {
    const actor = await signIn("総務担当者");
    const other = await signIn("総務担当者");
    const form = definition();
    const [create, duplicate] = await Promise.allSettled([
      app.dispatch("createRequestForm", form, actor.metadata),
      app.dispatch("createRequestForm", form, other.metadata),
    ]);
    expect([create.status, duplicate.status].sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    const successful = create.status === "fulfilled" ? create : duplicate;
    const rejected = create.status === "rejected" ? create : duplicate;
    if (successful.status !== "fulfilled" || rejected.status !== "rejected")
      throw new Error("作成が一方だけ成功する必要があります");
    expect(String(rejected.reason)).toContain("REQUEST_FORM_NAME_EXISTS");
    const input = JSON.parse(successful.value.contents);
    const changes = await Promise.allSettled(
      [actor, other].map(({ metadata }, index) =>
        app.dispatch(
          "editRequestForm",
          { ...input, definition: { ...form, name: `変更${index}` } },
          metadata,
        ),
      ),
    );
    expect(changes.filter(({ status }) => status === "fulfilled")).toHaveLength(
      1,
    );
    expect(changes.find(({ status }) => status === "rejected")).toMatchObject({
      reason: { message: expect.stringContaining("STALE_REQUEST_FORM") },
    });
    expect(container.resolve("listRequestForms").execute().forms).toHaveLength(
      1,
    );
  });

  it("認可時の社員情報を流用せず、ロック直前に退職した社員の更新を拒否する", async () => {
    const actor = await signIn("総務担当者");
    const employees = container.resolve("employeeRepository");
    const [employee] = employees.find({ userId: actor.userId });
    if (!employee) throw new Error("社員が必要です");
    const holdLock = SheetTable.prototype.holdLock;
    let interleave = true;
    using lock = vi
      .spyOn(SheetTable.prototype, "holdLock")
      .mockImplementation(function (
        this: ReturnType<DB["definition"]>,
        ...args
      ) {
        if (this.name === employeeTable.name && interleave) {
          interleave = false;
          employee.retire();
          employees.save(employee);
        }
        return holdLock.apply(this, args);
      });
    await expect(
      app.dispatch("createRequestForm", definition(), actor.metadata),
    ).rejects.toThrow(AUTH_ERROR_CODES.FORBIDDEN);
    expect(lock).toHaveBeenCalled();
    expect(container.resolve("listRequestForms").execute().forms).toHaveLength(
      0,
    );
    const cache = CacheService.getScriptCache();
    expect(cache.get(`${spreadsheetId}:${employeeTable.name}`)).toBeNull();
    expect(cache.get(`${spreadsheetId}:${requestFormTable.name}`)).toBeNull();
  });

  it("公開時の事前読み込み後にrevisionが変わった場合は最新の定義を上書きしない", async () => {
    const actor = await signIn("総務担当者");
    const forms = container.resolve("requestForms");
    const draft = definition();
    const created = container
      .resolve("createRequestForm")
      .execute(draft, actor.userId);
    const holdLock = SheetTable.prototype.holdLock;
    let interleave = true;
    using lock = vi
      .spyOn(SheetTable.prototype, "holdLock")
      .mockImplementation(function (
        this: ReturnType<DB["definition"]>,
        ...args
      ) {
        if (this.name === employeeTable.name && interleave) {
          interleave = false;
          container.resolve("editRequestForm").execute(
            {
              ...created,
              definition: { ...draft, name: "先に保存された下書き" },
            },
            actor.userId,
          );
        }
        return holdLock.apply(this, args);
      });
    await expect(
      app.dispatch("publishRequestForm", created, actor.metadata),
    ).rejects.toThrow("STALE_REQUEST_FORM");
    expect(lock).toHaveBeenCalled();
    expect(forms.get(created.id)).toMatchObject({
      draftName: "先に保存された下書き",
      published: null,
    });
  });

  it("公開で参照するマスタだけをフォーム・社員と同じバッチでロック取得後に読む", async () => {
    const actor = await signIn("総務担当者");
    const positionId = id();
    rows.positions.push(positionId);
    container
      .resolve("positionRepository")
      .save(new Position(positionId, "主任", false));
    const reference = field("employee", "指定役職", {
      reference: { scope: "position", positionId },
    });
    const created = container
      .resolve("createRequestForm")
      .execute({ name: "役職を指定", fields: [reference] }, actor.userId);
    const readMany = sheetGateway.readMany.bind(sheetGateway);
    const cache = CacheService.getScriptCache();
    const lockStatus: boolean[][] = [];
    using batch = vi
      .spyOn(sheetGateway, "readMany")
      .mockImplementation((tables) => {
        lockStatus.push(
          tables.map(
            ({ dbId, sheetName }) => cache.get(`${dbId}:${sheetName}`) !== null,
          ),
        );
        return readMany(tables);
      });

    await app.dispatch("publishRequestForm", created, actor.metadata);

    const beforeLock = [...managementTables, requestFormTable.name];
    const afterLock = [
      approvalRouteTable.name,
      employeeTable.name,
      positionTable.name,
      requestFormTable.name,
    ];
    expect(batch.mock.calls).toEqual(
      [beforeLock, afterLock].map((tables) => [
        tables.map((sheetName) => ({ sheetName, dbId: spreadsheetId })),
      ]),
    );
    expect(lockStatus).toEqual([
      [false, false, false, false],
      [true, true, true, true],
    ]);
    expect(
      afterLock.map((table) => cache.get(`${spreadsheetId}:${table}`)),
    ).toEqual([null, null, null, null]);
  });
});

describe("申請フォーム RPC", () => {
  it("すべての管理操作を総務担当者として実行できる", async () => {
    const { metadata } = await signIn("総務担当者");
    const draft = definition("有給休暇");
    using transaction = vi.spyOn(SheetDB.prototype, "transaction");
    using read = vi.spyOn(sheetGateway, "read");
    const created = JSON.parse(
      (await app.dispatch("createRequestForm", draft, metadata)).contents,
    );
    expect(
      JSON.parse(
        (await app.dispatch("listRequestForms", undefined, metadata)).contents,
      ).forms,
    ).toHaveLength(1);
    expect(
      JSON.parse(
        (await app.dispatch("getRequestForm", { id: created.id }, metadata))
          .contents,
      ).draft,
    ).toEqual(draft);
    const edited = JSON.parse(
      (
        await app.dispatch(
          "editRequestForm",
          { ...created, definition: { ...draft, name: "休暇申請" } },
          metadata,
        )
      ).contents,
    );
    const copy = JSON.parse(
      (
        await app.dispatch(
          "duplicateRequestForm",
          { ...edited, name: "複製" },
          metadata,
        )
      ).contents,
    );
    await app.dispatch("deleteRequestForm", copy, metadata);
    const published = JSON.parse(
      (await app.dispatch("publishRequestForm", edited, metadata)).contents,
    );
    const retired = JSON.parse(
      (await app.dispatch("retireRequestForm", published, metadata)).contents,
    );
    await app.dispatch("republishRequestForm", retired, metadata);
    expect(
      JSON.parse(
        (await app.dispatch("previewRequestForm", draft, metadata)).contents,
      ),
    ).toMatchObject({ options: {} });
    expect(transaction).not.toHaveBeenCalled();
    // SheetORM reads the target sheet once for each single-row upsert/delete.
    expect(read).toHaveBeenCalledTimes(7);
  });

  it.each([
    ["listRequestForms", undefined],
    ["getRequestForm", {}],
    ["createRequestForm", {}],
    ["editRequestForm", {}],
    ["duplicateRequestForm", {}],
    ["publishRequestForm", {}],
    ["republishRequestForm", {}],
    ["retireRequestForm", {}],
    ["deleteRequestForm", {}],
    ["previewRequestForm", {}],
  ] as const)("権限のない社員の %s を拒否する", async (operation, input) => {
    const { userId, metadata } = await signIn();
    if (operation !== "listRequestForms")
      await authorization.permission.allow(userId, "requestForms:list");
    await expect(app.dispatch(operation, input, metadata)).rejects.toThrow(
      AUTH_ERROR_CODES.FORBIDDEN,
    );
  });

  it("退職者と未連携ユーザーの操作を拒否し、Bootstrap管理者は利用できる", async () => {
    const actor = await signIn("総務担当者");
    const employeeRepository = container.resolve("employeeRepository");
    const [employee] = employeeRepository.find({ userId: actor.userId });
    if (!employee) throw new Error("社員が必要です");
    employee.retire();
    employeeRepository.save(employee);
    await expect(
      app.dispatch("listRequestForms", undefined, actor.metadata),
    ).rejects.toThrow(AUTH_ERROR_CODES.FORBIDDEN);
    db.table(employeeTable.name).delete([actor.userId]);
    await expect(
      app.dispatch("listRequestForms", undefined, actor.metadata),
    ).rejects.toThrow(AUTH_ERROR_CODES.FORBIDDEN);
    const { metadata } = await signIn("bootstrap");
    await expect(
      app.dispatch("listRequestForms", undefined, metadata),
    ).resolves.toBeDefined();
  });

  it.each(["file", "repeat", "text", "textarea"] as const)(
    "%s の入力を必須にしながら上限を0にした場合は、下書きだけ保存できる",
    async (type) => {
      const { metadata } = await signIn("総務担当者");
      const target: FormField =
        type === "repeat"
          ? {
              ...field("file", "明細", { required: true, maxCount: 0 }),
              type,
              children: [field("text", "品名")],
            }
          : field(type, "必須項目", {
              required: true,
              ...(type === "file" ? { maxCount: 0 } : { maxLength: 0 }),
            });
      const draft = { name: "制約の確認", fields: [target] };
      const created = JSON.parse(
        (await app.dispatch("createRequestForm", draft, metadata)).contents,
      );
      await expect(
        app.dispatch("publishRequestForm", created, metadata),
      ).rejects.toThrow("必須項目の最大");
      const saved = JSON.parse(
        (await app.dispatch("getRequestForm", { id: created.id }, metadata))
          .contents,
      );
      expect(saved).toMatchObject({ status: "draft", draft, published: null });

      const optional = { ...target, required: false };
      const edited = JSON.parse(
        (
          await app.dispatch(
            "editRequestForm",
            {
              ...created,
              definition: { ...draft, fields: [optional] },
            },
            metadata,
          )
        ).contents,
      );
      await expect(
        app.dispatch("publishRequestForm", edited, metadata),
      ).resolves.toBeDefined();
    },
  );

  it("条件付き必須の入力欄にも値を入れられる上限が必要", async () => {
    const { metadata } = await signIn("総務担当者");
    const source = field("boolean", "理由を入力する");
    const target = field("textarea", "理由", {
      maxLength: 0,
      requiredWhen: { fieldId: source.id, equals: true },
    });
    const created = JSON.parse(
      (
        await app.dispatch(
          "createRequestForm",
          {
            name: "条件付き必須",
            fields: [source, target],
          },
          metadata,
        )
      ).contents,
    );
    await expect(
      app.dispatch("publishRequestForm", created, metadata),
    ).rejects.toThrow("必須項目の最大文字数");
  });

  it("型違いの制約、存在しない項目、参照の循環、ネスト明細を公開できない", async () => {
    const { metadata } = await signIn("総務担当者");
    const a = field("number", "金額");
    const b = field("calculation", "合計");
    for (const fields of [
      [field("text", "理由", { minNumber: 1 })],
      [field("date", "日付", { compare: { fieldId: id(), operator: "gte" } })],
      [
        { ...a, compare: { fieldId: b.id, operator: "lte" } },
        {
          ...b,
          formula: { operation: "multiply", leftId: a.id, rightId: a.id },
        },
      ],
      [
        field("employee", "承認担当", {
          reference: { scope: "position", positionId: id() },
        }),
      ],
    ] as RequestFormDefinition["fields"][]) {
      const draft = JSON.parse(
        (
          await app.dispatch(
            "createRequestForm",
            { name: id(), fields },
            metadata,
          )
        ).contents,
      );
      await expect(
        app.dispatch("publishRequestForm", draft, metadata),
      ).rejects.toThrow("INVALID_REQUEST_FORM_DEFINITION");
      expect(
        JSON.parse(
          (await app.dispatch("getRequestForm", { id: draft.id }, metadata))
            .contents,
        ).published,
      ).toBeNull();
    }
    const nested = {
      ...field("text", "明細"),
      type: "repeat" as FieldType,
      children: [],
    };
    const invalid = {
      name: "ネスト",
      fields: [{ ...nested, id: id(), children: [nested] }],
    };
    await expect(
      app.dispatch("createRequestForm", invalid, metadata),
    ).rejects.toThrow("INVALID_REQUEST_FORM_INPUT");
  });
});
