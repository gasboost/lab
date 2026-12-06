import { authPattern } from "@gasboost/auth";
import { AUTH_ERROR_CODES } from "@gasboost/auth/errors";
import { SheetDB } from "@gasboost/sheetorm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Employee } from "../../src/backend/domain/Employee";
import { Organization } from "../../src/backend/domain/Organization";
import { SheetEmployeeRepository } from "../../src/backend/infrastructure/SheetEmployeeRepository";
import { SheetOrganizationRepository } from "../../src/backend/infrastructure/SheetOrganizationRepository";
import { auth, authorization, repository } from "../../src/backend/lib/auth";
import { db } from "../../src/backend/lib/db";
import { container } from "../../src/backend/lib/di";
import { bootstrapAdministratorIdProperty } from "../../src/backend/lib/ManagementEligibility";
import { sheetGateway, spreadsheetId } from "../../src/backend/lib/sheets";
import app from "../../src/backend/main";
import { authorizationTables } from "../../src/shared/tables";
import { asGoogleAccount, signIn, signInExisting } from "../mocks/signIn";

const organizations = container.resolve("organizationRepository");
const employees = container.resolve("employeeRepository");

beforeEach(() => {
  const employeeUserIds = employees.find({}).map(({ userId }) => userId);
  if (employeeUserIds.length) db.table("employees").delete(employeeUserIds);
  for (const table of ["organizations", "offices", "positions"] as const) {
    const ids = db
      .table(table)
      .find()
      .map(({ id }) => id);
    if (ids.length) db.table(table).delete(ids);
  }
});

async function setup() {
  const actor = await signIn("bootstrap");
  const officeId = container
    .resolve("createOffice")
    .execute({ name: "本社" }).id;
  const positionId = container
    .resolve("createPosition")
    .execute({ name: "担当", isPresident: false })?.id;
  if (!positionId) throw new Error("Expected a position");
  const person = (
    name: string,
    email = `${Utilities.getUuid()}@example.test`,
  ) => ({
    name,
    email,
    officeId,
    positionId,
    employeeNumber: Utilities.getUuid(),
  });
  async function createOrganization(
    name: string,
    employee = person(name),
    parentId: string | null = null,
  ) {
    const result = await app.dispatch(
      "createOrganization",
      {
        name,
        type: parentId ? "section" : "department",
        parentId,
        manager: { kind: "new", employee },
      },
      actor.metadata,
    );
    const { id } = JSON.parse(result.contents);
    const [organization] = organizations.find({ id });
    if (!organization) throw new Error("Expected an organization");
    return organization;
  }
  async function hire(organizationId: string, employee = person("社員")) {
    const result = await app.dispatch(
      "createEmployee",
      { ...employee, organizationId },
      actor.metadata,
    );
    const { userId } = JSON.parse(result.contents);
    const [created] = employees.find({ userId });
    if (!created) throw new Error("Expected an employee");
    return created;
  }
  return { ...actor, officeId, positionId, person, createOrganization, hire };
}

describe.each(["listOrganizations", "listEmployees"] as const)("%s", (rpc) => {
  it("reads six tables in one batch without a write transaction for each concurrent request", async () => {
    const admin = await setup();
    const department = await admin.createOrganization("総務部");
    const employee = await signIn("総務担当者");
    using read = vi.spyOn(sheetGateway, "read");
    using readMany = vi.spyOn(sheetGateway, "readMany");
    using transaction = vi.spyOn(SheetDB.prototype, "transaction");
    using clearPreload = vi.spyOn(SheetDB.prototype, "clearPreload");

    const results = await Promise.all([
      app.dispatch(rpc, undefined, admin.metadata),
      app.dispatch(rpc, undefined, employee.metadata),
    ]);

    const tables = [
      authorizationTables.role.name,
      authorizationTables.permission.name,
      "employees",
      "organizations",
      "offices",
      "positions",
    ].map((sheetName) => ({ sheetName, dbId: spreadsheetId }));
    expect(readMany.mock.calls).toEqual([[tables], [tables]]);
    expect(read).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(clearPreload).toHaveBeenCalledTimes(2);
    expect(clearPreload.mock.contexts[0]).not.toBe(
      clearPreload.mock.contexts[1],
    );
    for (const result of results) {
      expect(JSON.parse(result.contents)).toMatchObject({
        organizations: [{ id: department.id, name: "総務部" }],
        employees: expect.arrayContaining([
          expect.objectContaining({
            userId: employee.userId,
            status: "active",
          }),
        ]),
        offices: [{ id: admin.officeId, name: "本社", status: "active" }],
        positions: [
          {
            id: admin.positionId,
            name: "担当",
            status: "active",
            isPresident: false,
          },
        ],
      });
    }
  });

  it("skips preload before authentication and clears it after a permission denial", async () => {
    const { metadata } = await signIn();
    using readMany = vi.spyOn(sheetGateway, "readMany");
    using clearPreload = vi.spyOn(SheetDB.prototype, "clearPreload");

    await expect(app.dispatch(rpc, undefined)).rejects.toThrow(
      AUTH_ERROR_CODES.UNAUTHORIZED,
    );
    expect(readMany).not.toHaveBeenCalled();

    await expect(app.dispatch(rpc, undefined, metadata)).rejects.toThrow(
      AUTH_ERROR_CODES.FORBIDDEN,
    );
    expect(readMany).toHaveBeenCalledTimes(1);
    expect(clearPreload).toHaveBeenCalledTimes(1);
  });
});

describe("Organization and Employee", () => {
  it("enforces the two-level hierarchy and preserves organization history", () => {
    expect(
      () => new Organization("d", "部", "department", "parent", "m"),
    ).toThrow();
    expect(() => new Organization("s", "課", "section", null, "m")).toThrow();
    expect(() => new Organization("d", "部", "department", null, "")).toThrow();
    const department = new Organization("d", "部", "department", null, "m");
    const section = new Organization("s", "課", "section", "d", "m");
    expect(department.includes(section)).toBe(true);
    expect(section.includes(department)).toBe(false);
    expect(section.includes(section)).toBe(true);
    section.rename("新しい課");
    section.changeManager("next");
    section.retire();
    expect(section).toMatchObject({
      id: "s",
      parentId: "d",
      name: "新しい課",
      managerUserId: "next",
      status: "retired",
    });
    expect(() => section.changeManager("m")).toThrow();
  });

  it("preserves identity, unaffected assignments and history during employee changes", () => {
    const employee = new Employee(
      "u",
      { name: "太郎", employeeNumber: "1", email: "taro@example.test" },
      {
        organizationId: "department",
        officeId: "office",
        positionId: "position",
      },
    );
    employee.update({ name: "花子", employeeNumber: "2" });
    employee.transfer({ organizationId: "section" });
    employee.retire();
    expect(employee).toMatchObject({
      userId: "u",
      employeeNumber: "2",
      name: "花子",
      email: "taro@example.test",
      organizationId: "section",
      officeId: "office",
      positionId: "position",
      status: "retired",
    });
    expect(() => employee.transfer({ officeId: "other" })).toThrow();
  });

  it("reloads both aggregates and their historical references from independent repositories", async () => {
    const { createOrganization, person, metadata } = await setup();
    const department = await createOrganization("営業部");
    const section = await createOrganization(
      "旧営業課",
      person("旧課長"),
      department.id,
    );
    await app.dispatch(
      "retireOrganization",
      {
        id: section.id,
        managerDeparture: { kind: "retire", userId: section.managerUserId },
      },
      metadata,
    );
    const [storedOrganization] = new SheetOrganizationRepository(db).find({
      id: section.id,
    });
    const [storedEmployee] = new SheetEmployeeRepository(db).find({
      userId: section.managerUserId,
    });
    expect(storedOrganization).toBeInstanceOf(Organization);
    expect(storedOrganization).toMatchObject({
      parentId: department.id,
      managerUserId: section.managerUserId,
      status: "retired",
    });
    expect(storedEmployee).toBeInstanceOf(Employee);
    expect(storedEmployee).toMatchObject({
      organizationId: section.id,
      status: "retired",
    });
    expect(
      new SheetEmployeeRepository(db).find({ userId: storedEmployee?.userId }),
    ).toEqual([storedEmployee]);
  });
});

describe("Organization management RPCs", () => {
  it("allows linked HR to list, rename, appoint a section member as department manager, and retire a section", async () => {
    const { createOrganization, person, hire } = await setup();
    const department = await createOrganization("総務部");
    const section = await createOrganization(
      "人事課",
      person("課長"),
      department.id,
    );
    const hr = await hire(department.id, person("総務担当"));
    await authorization.role.assign(hr.userId, "総務担当者");
    const { metadata } = await signInExisting(hr.email);
    await app.dispatch(
      "renameOrganization",
      { id: department.id, name: "管理部" },
      metadata,
    );
    await app.dispatch(
      "changeOrganizationManager",
      { id: department.id, managerUserId: section.managerUserId },
      metadata,
    );
    await expect(
      app.dispatch("retireOrganization", { id: department.id }, metadata),
    ).rejects.toThrow("ORGANIZATION_IN_USE");
    await expect(
      app.dispatch("retireOrganization", { id: section.id }, metadata),
    ).rejects.toThrow("ORGANIZATION_IN_USE");
    await app.dispatch(
      "retireOrganization",
      {
        id: section.id,
        managerDeparture: {
          kind: "transfer",
          userId: section.managerUserId,
          organizationId: department.id,
        },
      },
      metadata,
    );

    const result = await app.dispatch("listOrganizations", undefined, metadata);
    expect(JSON.parse(result.contents)).toMatchObject({
      organizations: [
        {
          id: department.id,
          name: "管理部",
          managerUserId: section.managerUserId,
          managerName: "課長",
          status: "active",
          parentId: null,
        },
        {
          id: section.id,
          parentId: department.id,
          managerUserId: section.managerUserId,
          status: "retired",
        },
      ],
    });
    expect(
      employees.find({ userId: section.managerUserId })[0]?.organizationId,
    ).toBe(department.id);
  });

  it("rejects invalid parents, absent managers and ineligible members", async () => {
    const { createOrganization, person, metadata } = await setup();
    const department = await createOrganization("工事部");
    const section = await createOrganization(
      "施工課",
      person("山田"),
      department.id,
    );
    const retired = await createOrganization("旧営業部");
    await app.dispatch(
      "retireOrganization",
      {
        id: retired.id,
        managerDeparture: { kind: "retire", userId: retired.managerUserId },
      },
      metadata,
    );
    const manager = { kind: "existing", userId: department.managerUserId };
    for (const invalid of [
      { type: "department", parentId: department.id },
      { type: "section", parentId: null },
      { type: "section", parentId: section.id },
      { type: "section", parentId: retired.id },
      { type: "section", parentId: Utilities.getUuid() },
    ]) {
      await expect(
        app.dispatch(
          "createOrganization",
          { name: "無効", manager, ...invalid },
          metadata,
        ),
      ).rejects.toThrow("INVALID_ORGANIZATION_PARENT");
    }
    await expect(
      app.dispatch(
        "createOrganization",
        { name: "無効", type: "department", parentId: null },
        metadata,
      ),
    ).rejects.toThrow("INVALID_STAFFING_INPUT");
    for (const managerUserId of [
      department.managerUserId,
      retired.managerUserId,
      Utilities.getUuid(),
    ]) {
      await expect(
        app.dispatch(
          "changeOrganizationManager",
          { id: section.id, managerUserId },
          metadata,
        ),
      ).rejects.toThrow("INELIGIBLE_MANAGER");
    }
    await expect(
      app.dispatch(
        "createOrganization",
        {
          name: "無効",
          type: "department",
          parentId: null,
          manager: {
            kind: "existing",
            userId: retired.managerUserId,
          },
        },
        metadata,
      ),
    ).rejects.toThrow("INELIGIBLE_MANAGER");
    expect(organizations.find({})).toHaveLength(3);
  });

  it("moves an existing employee when founding a new organization and validates every organization they manage", async () => {
    const { createOrganization, hire, person, metadata } = await setup();
    const department = await createOrganization("工事部");
    const section = await createOrganization(
      "施工課",
      person("責任者"),
      department.id,
    );
    const successor = await hire(section.id, person("後任"));
    await app.dispatch(
      "changeOrganizationManager",
      { id: department.id, managerUserId: section.managerUserId },
      metadata,
    );
    const input = { name: "営業部", type: "department", parentId: null };
    const manager = { kind: "existing", userId: section.managerUserId };
    await expect(
      app.dispatch(
        "createOrganization",
        {
          ...input,
          manager: {
            ...manager,
            replacements: [
              {
                organizationId: department.id,
                managerUserId: successor.userId,
              },
            ],
          },
        },
        metadata,
      ),
    ).rejects.toThrow("INELIGIBLE_MANAGER");
    expect(organizations.find({ id: department.id })[0]?.managerUserId).toBe(
      section.managerUserId,
    );
    expect(
      employees.find({ userId: section.managerUserId })[0]?.organizationId,
    ).toBe(section.id);

    const result = await app.dispatch(
      "createOrganization",
      {
        ...input,
        manager: {
          ...manager,
          replacements: [
            { organizationId: department.id, managerUserId: successor.userId },
            { organizationId: section.id, managerUserId: successor.userId },
          ],
        },
      },
      metadata,
    );
    const { id } = JSON.parse(result.contents);
    expect(organizations.find({ id })[0]?.managerUserId).toBe(
      section.managerUserId,
    );
    expect(
      employees.find({ userId: section.managerUserId })[0]?.organizationId,
    ).toBe(id);
    expect(organizations.find({ id: department.id })[0]?.managerUserId).toBe(
      successor.userId,
    );
    expect(organizations.find({ id: section.id })[0]?.managerUserId).toBe(
      successor.userId,
    );
  });

  it("requires employee management permission for organization operations that write employees", async () => {
    const { createOrganization, person } = await setup();
    const existing = await createOrganization("総務部");
    const actor = await signIn();
    await authorization.permission.allow(actor.userId, "organizations:manage");
    await app.dispatch(
      "renameOrganization",
      { id: existing.id, name: "管理部" },
      actor.metadata,
    );
    await expect(
      app.dispatch("retireOrganization", { id: existing.id }, actor.metadata),
    ).rejects.toThrow("ORGANIZATION_IN_USE");

    const employee = person("新責任者");
    for (const manager of [
      { kind: "new", employee },
      { kind: "existing", userId: existing.managerUserId },
    ]) {
      await expect(
        app.dispatch(
          "createOrganization",
          { name: "新設部", type: "department", parentId: null, manager },
          actor.metadata,
        ),
      ).rejects.toThrow(AUTH_ERROR_CODES.FORBIDDEN);
    }
    for (const managerDeparture of [
      { kind: "retire", userId: existing.managerUserId },
      {
        kind: "transfer",
        userId: existing.managerUserId,
        organizationId: Utilities.getUuid(),
      },
    ]) {
      await expect(
        app.dispatch(
          "retireOrganization",
          { id: existing.id, managerDeparture },
          actor.metadata,
        ),
      ).rejects.toThrow(AUTH_ERROR_CODES.FORBIDDEN);
    }
    expect(
      await repository.account.findByIdentity(
        authPattern.appsScript,
        employee.email,
      ),
    ).toBeNull();
    expect(employees.find({ userId: existing.managerUserId })[0]?.status).toBe(
      "active",
    );

    await authorization.permission.deny(actor.userId, "organizations:manage");
    await authorization.permission.allow(actor.userId, "employees:manage");
    await expect(
      app.dispatch(
        "createOrganization",
        {
          name: "新設部",
          type: "department",
          parentId: null,
          manager: { kind: "new", employee },
        },
        actor.metadata,
      ),
    ).rejects.toThrow(AUTH_ERROR_CODES.FORBIDDEN);
  });

  it("checks the parent and manager's assignments before creating a Google account", async () => {
    const { metadata, person } = await setup();
    const employee = person("新責任者");
    const input = { name: "新組織", manager: { kind: "new", employee } };
    await expect(
      app.dispatch(
        "createOrganization",
        { ...input, type: "section", parentId: Utilities.getUuid() },
        metadata,
      ),
    ).rejects.toThrow("INVALID_ORGANIZATION_PARENT");
    await expect(
      app.dispatch(
        "createOrganization",
        {
          ...input,
          type: "department",
          parentId: null,
          manager: {
            kind: "new",
            employee: { ...employee, positionId: Utilities.getUuid() },
          },
        },
        metadata,
      ),
    ).rejects.toThrow("INACTIVE_ASSIGNMENT");
    expect(
      await repository.account.findByIdentity(
        authPattern.appsScript,
        employee.email,
      ),
    ).toBeNull();
    expect(organizations.find({})).toEqual([]);
  });

  it("rolls back a partial sheet commit and safely reuses the verified account on retry", async () => {
    const { metadata, person } = await setup();
    const employee = person("責任者");
    const input = {
      name: "新設部",
      type: "department",
      parentId: null,
      manager: { kind: "new", employee },
    };
    const insert = sheetGateway.insert.bind(sheetGateway);
    const insertSpy = vi
      .spyOn(sheetGateway, "insert")
      .mockImplementation((records) => {
        if (
          records.some(
            ({ employeeNumber }) => employeeNumber === employee.employeeNumber,
          )
        ) {
          throw new Error("Simulated employee sheet failure");
        }
        insert(records);
      });
    try {
      await expect(
        app.dispatch("createOrganization", input, metadata),
      ).rejects.toThrow();
      expect(
        insertSpy.mock.calls.some(([records]) =>
          records.some(
            ({ name, type }) => name === input.name && type === "department",
          ),
        ),
      ).toBe(true);
      expect(organizations.find({})).toEqual([]);
      expect(employees.find({})).toEqual([]);
    } finally {
      insertSpy.mockRestore();
    }

    const account = await repository.account.findByIdentity(
      authPattern.appsScript,
      employee.email,
    );
    expect(account).not.toBeNull();
    await expect(
      asGoogleAccount(employee.email, () =>
        app.dispatch("signInAppsScript", {}),
      ),
    ).rejects.toThrow(AUTH_ERROR_CODES.FORBIDDEN);
    const result = await app.dispatch("createOrganization", input, metadata);
    const { id } = JSON.parse(result.contents);
    const { user } = await signInExisting(employee.email);
    const managerUserId = organizations.find({ id })[0]?.managerUserId;
    expect(user.id).toBe(account?.userId);
    expect(user.data).toEqual({
      isEmployee: true,
      permissions: [
        "requests:list",
        "requests:read",
        "requests:create",
        "requests:edit",
        "requests:delete",
        "requests:submit",
        "requests:cancel",
        "requests:approvalList",
        "requests:approvalRead",
        "requests:approve",
        "requests:reject",
        "requests:return",
      ],
    });
    expect(user.id).toBe(managerUserId);
    expect(employees.find({ userId: managerUserId })[0]).toMatchObject({
      organizationId: id,
      userId: account?.userId,
    });
    await expect(
      app.dispatch("createOrganization", input, metadata),
    ).rejects.toThrow("USER_ALREADY_LINKED");
    expect(organizations.find({})).toHaveLength(1);
  });
});

describe("Employee management RPCs", () => {
  it("creates, edits and transfers an employee while preserving unchanged fields", async () => {
    const { createOrganization, hire, officeId, positionId, metadata, person } =
      await setup();
    const department = await createOrganization("営業部");
    const section = await createOrganization(
      "営業課",
      person("課長"),
      department.id,
    );
    const employee = await hire(department.id, person("在籍社員"));
    await app.dispatch(
      "updateEmployee",
      { userId: employee.userId, name: "更新後", employeeNumber: "E-999" },
      metadata,
    );
    await app.dispatch(
      "transferEmployee",
      {
        userId: employee.userId,
        assignment: { organizationId: section.id, officeId, positionId },
      },
      metadata,
    );
    const result = await app.dispatch("listEmployees", undefined, metadata);
    expect(JSON.parse(result.contents).employees).toContainEqual({
      userId: employee.userId,
      name: "更新後",
      employeeNumber: "E-999",
      email: employee.email,
      organizationId: section.id,
      officeId,
      positionId,
      status: "active",
    });
    expect(employees.find({ userId: employee.userId })[0]?.userId).toBe(
      employee.userId,
    );
    await expect(
      app.dispatch(
        "createEmployee",
        {
          ...person("重複"),
          organizationId: department.id,
          employeeNumber: "E-999",
        },
        metadata,
      ),
    ).rejects.toThrow("EMPLOYEE_NUMBER_EXISTS");
  });

  it("rejects duplicate creation by userId without overwriting a retired employee", async () => {
    const { createOrganization, hire, metadata, person } = await setup();
    const organization = await createOrganization("総務部");
    const original = await hire(organization.id, person("元社員"));
    await app.dispatch("retireEmployee", { userId: original.userId }, metadata);
    await expect(
      app.dispatch(
        "createEmployee",
        {
          ...person("上書き", original.email),
          organizationId: organization.id,
        },
        metadata,
      ),
    ).rejects.toThrow("USER_ALREADY_LINKED");
    expect(employees.find({ userId: original.userId })).toEqual([
      expect.objectContaining({
        userId: original.userId,
        name: original.name,
        employeeNumber: original.employeeNumber,
        organizationId: organization.id,
        status: "retired",
      }),
    ]);
    expect(db.table("employees").find()).toHaveLength(2);
  });

  it("validates before registering an account and rechecks assignments in the save transaction", async () => {
    const { createOrganization, metadata, person } = await setup();
    const organization = await createOrganization("総務部");
    const employee = person("新社員");
    const [manager] = employees.find({ userId: organization.managerUserId });
    if (!manager) throw new Error("Expected a manager");

    await expect(
      app.dispatch(
        "createEmployee",
        { ...employee, organizationId: Utilities.getUuid() },
        metadata,
      ),
    ).rejects.toThrow("INACTIVE_ASSIGNMENT");
    await expect(
      app.dispatch(
        "createEmployee",
        {
          ...employee,
          organizationId: organization.id,
          employeeNumber: manager.employeeNumber,
        },
        metadata,
      ),
    ).rejects.toThrow("EMPLOYEE_NUMBER_EXISTS");
    expect(
      await repository.account.findByIdentity(
        authPattern.appsScript,
        employee.email,
      ),
    ).toBeNull();

    const { id: newOfficeId } = container
      .resolve("createOffice")
      .execute({ name: "候補拠点" });
    const register = auth.registration.appsScript.bind(auth.registration);
    const registration = vi
      .spyOn(auth.registration, "appsScript")
      .mockImplementationOnce(async (input) => {
        container.resolve("retireOffice").execute({ id: newOfficeId });
        return register(input);
      });
    try {
      await expect(
        app.dispatch(
          "createEmployee",
          {
            ...employee,
            organizationId: organization.id,
            officeId: newOfficeId,
          },
          metadata,
        ),
      ).rejects.toThrow("INACTIVE_ASSIGNMENT");
      expect(registration).toHaveBeenCalledOnce();
    } finally {
      registration.mockRestore();
    }
    const account = await repository.account.findByIdentity(
      authPattern.appsScript,
      employee.email,
    );
    if (!account)
      throw new Error(
        "Expected the provisioned account to be available for retry",
      );
    expect(employees.find({ userId: account.userId })).toEqual([]);
    const result = await app.dispatch(
      "createEmployee",
      { ...employee, organizationId: organization.id },
      metadata,
    );
    expect(JSON.parse(result.contents)).toEqual({ userId: account.userId });
  });

  it("refuses reuse when the resolved authentication account does not match the employee's Google identity", async () => {
    const { createOrganization, person, metadata } = await setup();
    const department = await createOrganization("総務部");
    const actual = person("別人");
    await auth.registration.appsScript(actual);
    const wrongAccount = await repository.account.findByIdentity(
      authPattern.appsScript,
      actual.email,
    );
    const findByIdentity = vi
      .spyOn(repository.account, "findByIdentity")
      .mockResolvedValueOnce(wrongAccount);
    try {
      await expect(
        app.dispatch(
          "createEmployee",
          { ...person("新入社員"), organizationId: department.id },
          metadata,
        ),
      ).rejects.toThrow("EMPLOYEE_ACCOUNT_NOT_VERIFIED");
    } finally {
      findByIdentity.mockRestore();
    }
    expect(employees.find({})).toHaveLength(1);
  });

  it("checks managers on transfer and retirement and denies both new login and old sessions after retirement", async () => {
    const { createOrganization, hire, person, metadata, officeId, positionId } =
      await setup();
    const details = person("異動・退職する責任者");
    const department = await createOrganization("経理部", details);
    const other = await createOrganization("営業部");
    const successor = await hire(department.id);
    const [manager] = employees.find({ userId: department.managerUserId });
    if (!manager) throw new Error("Expected manager");
    await authorization.role.assign(manager.userId, "総務担当者");
    const oldSession = await signInExisting(details.email);
    const assignment = { organizationId: other.id, officeId, positionId };
    await expect(
      app.dispatch(
        "transferEmployee",
        { userId: manager.userId, assignment },
        metadata,
      ),
    ).rejects.toThrow("INELIGIBLE_MANAGER");
    await expect(
      app.dispatch("retireEmployee", { userId: manager.userId }, metadata),
    ).rejects.toThrow("INELIGIBLE_MANAGER");
    await app.dispatch(
      "retireEmployee",
      {
        userId: manager.userId,
        replacements: [
          { organizationId: department.id, managerUserId: successor.userId },
        ],
      },
      metadata,
    );
    expect(employees.find({ userId: manager.userId })[0]).toMatchObject({
      userId: manager.userId,
      organizationId: department.id,
      status: "retired",
    });
    expect(organizations.find({ id: department.id })[0]?.managerUserId).toBe(
      successor.userId,
    );
    for (const rpc of [
      "listOrganizations",
      "listEmployees",
      "listOffices",
      "listPositions",
    ] as const) {
      await expect(
        app.dispatch(rpc, undefined, oldSession.metadata),
      ).rejects.toThrow(AUTH_ERROR_CODES.FORBIDDEN);
    }
    await expect(
      app.dispatch("getSession", { sessionId: oldSession.sessionId }),
    ).rejects.toThrow(AUTH_ERROR_CODES.FORBIDDEN);
    await expect(
      asGoogleAccount(details.email, () =>
        app.dispatch("signInAppsScript", {}),
      ),
    ).rejects.toThrow(AUTH_ERROR_CODES.FORBIDDEN);
  });

  it("keeps one president through a role change and rejects duplicate assignment or vacancy", async () => {
    const { createOrganization, hire, person, positionId, metadata } =
      await setup();
    const department = await createOrganization("総務部");
    const president = container
      .resolve("createPosition")
      .execute({ name: "代表", isPresident: true });
    if (!president) throw new Error("Expected president position");
    const current = await hire(department.id, {
      ...person("現社長"),
      positionId: president.id,
    });
    const successor = await hire(department.id, person("次の社長"));
    await expect(
      app.dispatch(
        "createEmployee",
        {
          ...person("重複"),
          organizationId: department.id,
          positionId: president.id,
        },
        metadata,
      ),
    ).rejects.toThrow("PRESIDENT_ASSIGNMENT");
    await expect(
      app.dispatch("retireEmployee", { userId: current.userId }, metadata),
    ).rejects.toThrow("PRESIDENT_ASSIGNMENT");
    await app.dispatch(
      "transferPresidentPosition",
      {
        outgoingUserId: current.userId,
        incomingUserId: successor.userId,
        outgoingPositionId: positionId,
      },
      metadata,
    );
    expect(employees.find({ userId: current.userId })[0]?.positionId).toBe(
      positionId,
    );
    expect(employees.find({ userId: successor.userId })[0]?.positionId).toBe(
      president.id,
    );
    await expect(
      app.dispatch(
        "transferPresidentPosition",
        {
          outgoingUserId: current.userId,
          incomingUserId: successor.userId,
          outgoingPositionId: positionId,
        },
        metadata,
      ),
    ).rejects.toThrow("PRESIDENT_ASSIGNMENT");
  });

  it("rejects retirement of offices and positions in use, as well as new assignments to retired masters", async () => {
    const { createOrganization, person, officeId, positionId, metadata } =
      await setup();
    const department = await createOrganization("工事部");
    await expect(
      app.dispatch("retireOffice", { id: officeId }, metadata),
    ).rejects.toThrow("OFFICE_IN_USE");
    await expect(
      app.dispatch("retirePosition", { id: positionId }, metadata),
    ).rejects.toThrow("POSITION_IN_USE");
    const office = container
      .resolve("createOffice")
      .execute({ name: "旧拠点" });
    const position = container
      .resolve("createPosition")
      .execute({ name: "旧役職", isPresident: false });
    if (!position) throw new Error("Expected position");
    await app.dispatch("retireOffice", { id: office.id }, metadata);
    await app.dispatch("retirePosition", { id: position.id }, metadata);
    for (const invalidAssignment of [
      { officeId: office.id },
      { positionId: position.id },
    ]) {
      await expect(
        app.dispatch(
          "createEmployee",
          {
            ...person("新入社員"),
            organizationId: department.id,
            ...invalidAssignment,
          },
          metadata,
        ),
      ).rejects.toThrow("INACTIVE_ASSIGNMENT");
    }
  });

  it("serializes retirement against a simultaneous assignment to that organization", async () => {
    const { createOrganization, hire, metadata, officeId, positionId } =
      await setup();
    const source = await createOrganization("工事部");
    const target = await createOrganization("営業部");
    const employee = await hire(source.id);
    const outcomes = await Promise.allSettled([
      app.dispatch(
        "transferEmployee",
        {
          userId: employee.userId,
          assignment: { organizationId: target.id, officeId, positionId },
        },
        metadata,
      ),
      app.dispatch(
        "retireOrganization",
        {
          id: target.id,
          managerDeparture: {
            kind: "transfer",
            userId: target.managerUserId,
            organizationId: source.id,
          },
        },
        metadata,
      ),
    ]);
    expect(
      outcomes.filter(({ status }) => status === "fulfilled"),
    ).toHaveLength(1);
    const assigned =
      employees.find({ userId: employee.userId })[0]?.organizationId ===
      target.id;
    expect(organizations.find({ id: target.id })[0]?.status).toBe(
      assigned ? "active" : "retired",
    );
  });

  it("rejects stale retirement selections and serializes appointments against employee retirement", async () => {
    const { createOrganization, hire, metadata } = await setup();
    const organization = await createOrganization("総務部");
    await expect(
      app.dispatch(
        "retireOrganization",
        {
          id: organization.id,
          managerDeparture: { kind: "retire", userId: Utilities.getUuid() },
        },
        metadata,
      ),
    ).rejects.toThrow("INVALID_MANAGER_DEPARTURE");
    expect(organizations.find({ id: organization.id })[0]?.status).toBe(
      "active",
    );
    expect(
      employees.find({ userId: organization.managerUserId })[0]?.status,
    ).toBe("active");

    const candidate = await hire(organization.id);
    const outcomes = await Promise.allSettled([
      app.dispatch(
        "changeOrganizationManager",
        { id: organization.id, managerUserId: candidate.userId },
        metadata,
      ),
      app.dispatch("retireEmployee", { userId: candidate.userId }, metadata),
    ]);
    expect(
      outcomes.filter(({ status }) => status === "fulfilled"),
    ).toHaveLength(1);
    const appointed =
      organizations.find({ id: organization.id })[0]?.managerUserId ===
      candidate.userId;
    expect(employees.find({ userId: candidate.userId })[0]?.status).toBe(
      appointed ? "active" : "retired",
    );
  });

  it("serializes assignments against retirement of both master data types", async () => {
    const { createOrganization, hire, metadata, positionId, officeId } =
      await setup();
    const organization = await createOrganization("総務部");
    const employee = await hire(organization.id);
    const office = container
      .resolve("createOffice")
      .execute({ name: "候補拠点" });
    const position = container
      .resolve("createPosition")
      .execute({ name: "候補役職", isPresident: false });
    if (!position) throw new Error("Expected a position");
    const targets = [
      {
        rpc: "retireOffice",
        id: office.id,
        key: "officeId",
        repository: container.resolve("officeRepository"),
      },
      {
        rpc: "retirePosition",
        id: position.id,
        key: "positionId",
        repository: container.resolve("positionRepository"),
      },
    ] as const;
    for (const target of targets) {
      const outcomes = await Promise.allSettled([
        app.dispatch(target.rpc, { id: target.id }, metadata),
        app.dispatch(
          "transferEmployee",
          {
            userId: employee.userId,
            assignment: {
              organizationId: organization.id,
              officeId,
              positionId,
              [target.key]: target.id,
            },
          },
          metadata,
        ),
      ]);
      expect(
        outcomes.filter(({ status }) => status === "fulfilled"),
      ).toHaveLength(1);
      const assigned =
        employees.find({ userId: employee.userId })[0]?.[target.key] ===
        target.id;
      expect(target.repository.find({ id: target.id })[0]?.status).toBe(
        assigned ? "active" : "retired",
      );
    }
  });

  it("serializes simultaneous attempts to link one Google account to different employees", async () => {
    const { createOrganization, metadata, person } = await setup();
    const department = await createOrganization("総務部");
    const first = person("同時登録");
    const second = { ...person("同時登録"), email: first.email };
    const outcomes = await Promise.allSettled(
      [first, second].map((employee) =>
        app.dispatch(
          "createEmployee",
          { ...employee, organizationId: department.id },
          metadata,
        ),
      ),
    );
    expect(
      outcomes.filter(({ status }) => status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      employees.find({}).filter(({ email }) => email === first.email),
    ).toHaveLength(1);
  });

  it("preserves access for an existing Bootstrap administrator who has no recorded administrator ID", async () => {
    const { metadata, email } = await signIn("bootstrap");
    PropertiesService.getScriptProperties().deleteProperty(
      bootstrapAdministratorIdProperty,
    );
    await expect(
      app.dispatch("listOrganizations", undefined, metadata),
    ).resolves.toBeDefined();
    const { user } = await signInExisting(email);
    expect(user.data.isEmployee).toBe(false);
  });

  it("rejects an unlinked HR or administrator account when it is not the recorded Bootstrap administrator", async () => {
    await signIn("bootstrap");
    const email = `${Utilities.getUuid()}@example.test`;
    const user = await auth.registration.appsScript({
      name: "未関連付け",
      email,
    });
    await authorization.role.assign(user.id, "総務担当者");
    await authorization.role.assign(user.id, "管理者");
    await expect(
      asGoogleAccount(email, () => app.dispatch("signInAppsScript", {})),
    ).rejects.toThrow(AUTH_ERROR_CODES.FORBIDDEN);
    PropertiesService.getScriptProperties().deleteProperty(
      bootstrapAdministratorIdProperty,
    );
    try {
      await expect(
        asGoogleAccount(email, () => app.dispatch("signInAppsScript", {})),
      ).rejects.toThrow(AUTH_ERROR_CODES.FORBIDDEN);
    } finally {
      await authorization.role.revoke(user.id, "管理者");
    }
  });

  it.each([
    ["listOrganizations", undefined],
    ["createOrganization", {}],
    ["renameOrganization", {}],
    ["changeOrganizationManager", {}],
    ["retireOrganization", {}],
    ["listEmployees", undefined],
    ["createEmployee", {}],
    ["updateEmployee", {}],
    ["transferEmployee", {}],
    ["retireEmployee", {}],
    ["transferPresidentPosition", {}],
  ] as const)(
    "enforces session and RPC permissions for %s",
    async (rpc, input) => {
      const { metadata } = await signIn();
      await expect(app.dispatch(rpc, input)).rejects.toThrow(
        AUTH_ERROR_CODES.UNAUTHORIZED,
      );
      await expect(app.dispatch(rpc, input, metadata)).rejects.toThrow(
        AUTH_ERROR_CODES.FORBIDDEN,
      );
    },
  );
});
