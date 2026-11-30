import { AUTH_METADATA_KEY } from "@gasboost/auth-client/metadata";
import {
  InMemoryContext,
  InMemorySession,
  OAuthScope,
  SecurityPolicy,
} from "@gasboost/fake-core";
import { afterEach, expect, vi } from "vitest";
import { Employee } from "../../src/backend/domain/Employee";
import { employeeTable } from "../../src/backend/infrastructure/employeeTable";
import { auth, authorization } from "../../src/backend/lib/auth";
import { db } from "../../src/backend/lib/db";
import { container } from "../../src/backend/lib/di";
import { bootstrapAdministratorIdProperty } from "../../src/backend/lib/ManagementEligibility";
import app from "../../src/backend/main";

const sessions: string[] = [];
const fixtureEmployeeIds: string[] = [];
const fixtureAdministrators: string[] = [];

afterEach(async () => {
  await Promise.all(sessions.splice(0).map((id) => auth.signOut.execute(id)));
  if (fixtureEmployeeIds.length)
    db.table(employeeTable.name).delete(fixtureEmployeeIds.splice(0));
  await Promise.all(
    fixtureAdministrators
      .splice(0)
      .map((id) => authorization.role.revoke(id, "管理者")),
  );
  const properties = PropertiesService.getScriptProperties();
  properties.deleteProperty("APP_STATE");
  properties.deleteProperty(bootstrapAdministratorIdProperty);
});

export async function asGoogleAccount<T>(
  email: string,
  action: () => Promise<T>,
) {
  const identity = new InMemorySession(
    new InMemoryContext(
      email,
      email,
      { type: "WEB_APP", executeAs: "USER" },
      new SecurityPolicy([OAuthScope.USERINFO_EMAIL]),
      "ja",
      "Asia/Tokyo",
    ),
  );
  const activeUser = vi
    .spyOn(Session, "getActiveUser")
    .mockImplementation(() => identity.getActiveUser());
  const effectiveUser = vi
    .spyOn(Session, "getEffectiveUser")
    .mockImplementation(() => identity.getEffectiveUser());
  try {
    return await action();
  } finally {
    effectiveUser.mockRestore();
    activeUser.mockRestore();
  }
}

export async function signInExisting(email: string) {
  const { user, session } = await asGoogleAccount(email, () =>
    auth.signIn.appsScript({}),
  );
  sessions.push(session.id);
  return {
    user,
    userId: user.id,
    sessionId: session.id,
    metadata: { [AUTH_METADATA_KEY]: { token: session.id } },
  };
}

export async function signIn(role?: "bootstrap" | "総務担当者") {
  const email = `${Utilities.getUuid()}@example.test`;
  if (role === "bootstrap") {
    await asGoogleAccount(email, async () => {
      const token = Utilities.getUuid();
      PropertiesService.getScriptProperties().setProperty(
        "APP_STATE",
        JSON.stringify({
          initialized: false,
          bootstrap: {
            token,
            email,
            expiresAt: Date.now() + 60_000,
            attempts: 0,
            notified: true,
          },
        }),
      );
      const initialized = await app.dispatch("initializeApp", { token });
      expect(JSON.parse(initialized.contents)).toEqual({ initialized: true });
    });
  } else {
    const user = await auth.registration.appsScript({
      name: "テスト利用者",
      email,
    });
    if (role) await authorization.role.assign(user.id, role);
    // Existing master tests need an authenticated actor independent of the records they manage.
    const id = Utilities.getUuid();
    container.resolve("employeeRepository").save(
      new Employee(
        id,
        user.id,
        { employeeNumber: id, name: "テスト利用者", email },
        {
          organizationId: Utilities.getUuid(),
          officeId: Utilities.getUuid(),
          positionId: Utilities.getUuid(),
        },
      ),
    );
    fixtureEmployeeIds.push(id);
  }
  const result = await signInExisting(email);
  if (role === "bootstrap") fixtureAdministrators.push(result.userId);
  return { ...result, email };
}
