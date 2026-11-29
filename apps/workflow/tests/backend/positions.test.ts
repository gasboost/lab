import { AUTH_ERROR_CODES } from "@gasboost/auth/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Position } from "../../src/backend/domain/Position";
import { positionTable } from "../../src/backend/infrastructure/positionTable";
import { SheetPositionRepository } from "../../src/backend/infrastructure/SheetPositionRepository";
import { authorization } from "../../src/backend/lib/auth";
import { db } from "../../src/backend/lib/db";
import { container } from "../../src/backend/lib/di";
import { positionSchemaKey } from "../../src/backend/lib/migratePositionSheet";
import { sheetGateway, spreadsheetId } from "../../src/backend/lib/sheets";
import app from "../../src/backend/main";
import { signIn } from "../mocks/signIn";

beforeEach(() => {
  const ids = db
    .table(positionTable.name)
    .find()
    .map(({ id }) => id);
  if (ids.length) db.table(positionTable.name).delete(ids);
});

describe("Position", () => {
  it("preserves the ID and president designation through rename and retirement", () => {
    const position = new Position("position-id", "代表取締役", true);
    position.rename("代表");
    expect(position.isActivePresident).toBe(true);
    position.retire();
    expect(position).toMatchObject({
      id: "position-id",
      name: "代表",
      isPresident: true,
      status: "retired",
    });
    expect(position.isActivePresident).toBe(false);
    expect(new Position("other-id", "社長", false).isActivePresident).toBe(
      false,
    );
  });
});

describe("Position persistence and use cases", () => {
  const positions = container.resolve("positionRepository");
  const create = container.resolve("createPosition");
  const list = container.resolve("listPositions");
  const rename = container.resolve("renamePosition");
  const retire = container.resolve("retirePosition");

  it("persists and restores a retired position through a fresh repository", () => {
    const id = Utilities.getUuid();
    positions.save(new Position(id, "旧代表", true, "retired"));

    const restored = new SheetPositionRepository(db).find({ id });
    expect(restored).toHaveLength(1);
    expect(restored[0]).toBeInstanceOf(Position);
    expect(restored[0]).toMatchObject({
      id,
      name: "旧代表",
      isPresident: true,
      status: "retired",
    });
    expect(positions.find({ id: Utilities.getUuid() })).toEqual([]);
  });

  it("keeps exactly one active president position regardless of name", () => {
    const namesake = create.execute({ name: "社長", isPresident: false });
    const president = create.execute({ name: "代表", isPresident: true });
    expect(namesake).not.toBeNull();
    expect(president).not.toBeNull();
    if (!president || !namesake)
      throw new Error("Expected positions to be created");

    expect(rename.execute({ id: president.id, name: "代表取締役" })).toBe(true);
    expect(create.execute({ name: "会長", isPresident: true })).toBeNull();
    expect(list.execute()).toEqual([
      { id: namesake.id, name: "社長", isPresident: false, status: "active" },
      {
        id: president.id,
        name: "代表取締役",
        isPresident: true,
        status: "active",
      },
    ]);

    expect(retire.execute({ id: president.id })).toBe(true);
    expect(retire.execute({ id: president.id })).toBe(true);
    expect(rename.execute({ id: president.id, name: "旧代表" })).toBe(true);
    expect(
      create.execute({ name: "新代表", isPresident: true }),
    ).not.toBeNull();
    expect(positions.find({ id: president.id })[0]).toMatchObject({
      name: "旧代表",
      isPresident: true,
      status: "retired",
    });
  });
});

describe("Position RPC", () => {
  it.each(["bootstrap", "総務担当者"] as const)(
    "allows %s to manage positions",
    async (role) => {
      const { metadata } = await signIn(role);
      const initial = await app.dispatch("listPositions", undefined, metadata);
      expect(JSON.parse(initial.contents)).toEqual([]);
      const created = await app.dispatch(
        "createPosition",
        { name: " 代表 ", isPresident: true },
        metadata,
      );
      const { id } = JSON.parse(created.contents);

      const active = await app.dispatch("listPositions", undefined, metadata);
      expect(JSON.parse(active.contents)).toEqual([
        { id, name: "代表", isPresident: true, status: "active" },
      ]);
      await expect(
        app.dispatch(
          "createPosition",
          { name: "社長", isPresident: true },
          metadata,
        ),
      ).rejects.toThrow("ACTIVE_PRESIDENT_POSITION_EXISTS");
      await app.dispatch(
        "renamePosition",
        { id, name: "代表取締役" },
        metadata,
      );
      await app.dispatch("retirePosition", { id }, metadata);
      const retired = await app.dispatch("listPositions", undefined, metadata);
      expect(JSON.parse(retired.contents)).toEqual([
        { id, name: "代表取締役", isPresident: true, status: "retired" },
      ]);
    },
  );

  it.each([
    ["listPositions", undefined],
    ["createPosition", { name: "部長", isPresident: false }],
    ["renamePosition", { id: "invalid", name: "課長" }],
    ["retirePosition", { id: "invalid" }],
  ] as const)(
    "checks authentication and permissions before %s",
    async (rpc, input) => {
      const { userId, metadata } = await signIn();
      await authorization.permission.allow(userId, "offices:manage");
      await expect(app.dispatch(rpc, input)).rejects.toThrow(
        AUTH_ERROR_CODES.UNAUTHORIZED,
      );
      await expect(app.dispatch(rpc, input, metadata)).rejects.toThrow(
        AUTH_ERROR_CODES.FORBIDDEN,
      );
      expect(container.resolve("listPositions").execute()).toEqual([]);
    },
  );

  it("rejects invalid inputs and unknown IDs", async () => {
    const { metadata } = await signIn("総務担当者");
    const id = Utilities.getUuid();
    for (const input of [
      { name: " ", isPresident: false },
      { name: "部長", isPresident: "false" },
      { name: "部長" },
    ]) {
      await expect(
        app.dispatch("createPosition", input, metadata),
      ).rejects.toThrow("INVALID_POSITION_INPUT");
    }
    await expect(
      app.dispatch("renamePosition", { id, name: " " }, metadata),
    ).rejects.toThrow("INVALID_POSITION_INPUT");
    await expect(
      app.dispatch("retirePosition", { id: "invalid" }, metadata),
    ).rejects.toThrow("INVALID_POSITION_INPUT");
    await expect(
      app.dispatch("renamePosition", { id, name: "部長" }, metadata),
    ).rejects.toThrow("POSITION_NOT_FOUND");
    await expect(
      app.dispatch("retirePosition", { id }, metadata),
    ).rejects.toThrow("POSITION_NOT_FOUND");
  });

  it("creates the position sheet during Bootstrap", async () => {
    const setColumns = vi.spyOn(sheetGateway, "setColumns");
    try {
      const { metadata } = await signIn("bootstrap");
      expect(setColumns).toHaveBeenCalledWith(
        spreadsheetId,
        positionTable.name,
        ["id", "name", "isPresident", "status"],
      );
      setColumns.mockClear();
      await app.dispatch("listPositions", undefined, metadata);
      expect(setColumns).not.toHaveBeenCalled();
    } finally {
      setColumns.mockRestore();
    }
  });

  it("migrates existing installations once, before an office transaction", async () => {
    const { metadata } = await signIn("総務担当者");
    const properties = PropertiesService.getScriptProperties();
    properties.setProperty("APP_STATE", JSON.stringify({ initialized: true }));
    const office = container.resolve("createOffice").execute({ name: "本社" });
    const setColumns = vi.spyOn(sheetGateway, "setColumns");
    try {
      setColumns.mockImplementationOnce(() => {
        throw new Error("Sheets unavailable");
      });
      await expect(
        app.dispatch("renameOffice", { ...office, name: "新本社" }, metadata),
      ).rejects.toThrow("INTERNAL_ERROR");
      expect(properties.getProperty(positionSchemaKey)).toBeNull();
      expect(container.resolve("listOffices").execute()).toContainEqual({
        ...office,
        name: "本社",
        status: "active",
      });

      setColumns.mockClear();
      await app.dispatch(
        "renameOffice",
        { ...office, name: "新本社" },
        metadata,
      );
      await app.dispatch("listPositions", undefined, metadata);
      expect(setColumns.mock.calls).toEqual([
        [
          spreadsheetId,
          positionTable.name,
          ["id", "name", "isPresident", "status"],
        ],
      ]);
      expect(container.resolve("listOffices").execute()).toContainEqual({
        ...office,
        name: "新本社",
        status: "active",
      });
    } finally {
      setColumns.mockRestore();
      db.table("offices").delete([office.id]);
    }
  });
});
