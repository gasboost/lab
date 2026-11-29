import { AUTH_METADATA_KEY } from "@gasboost/auth-client/metadata";
import {
  InMemoryContext,
  InMemorySession,
  OAuthScope,
  SecurityPolicy,
} from "@gasboost/fake-core";
import { afterEach, expect, vi } from "vitest";
import { auth, authorization } from "../../src/backend/lib/auth";
import { positionSchemaKey } from "../../src/backend/lib/migratePositionSheet";
import app from "../../src/backend/main";

const sessions: string[] = [];

afterEach(async () => {
  await Promise.all(sessions.splice(0).map((id) => auth.signOut.execute(id)));
  const properties = PropertiesService.getScriptProperties();
  properties.deleteProperty("APP_STATE");
  properties.deleteProperty(positionSchemaKey);
});

export async function signIn(role?: "bootstrap" | "総務担当者") {
  const email = `${Utilities.getUuid()}@example.test`;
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
  try {
    const effectiveUser = vi
      .spyOn(Session, "getEffectiveUser")
      .mockImplementation(() => identity.getEffectiveUser());
    try {
      if (role === "bootstrap") {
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
      } else {
        const user = await auth.registration.appsScript({
          name: "テスト利用者",
          email,
        });
        if (role) await authorization.role.assign(user.id, role);
      }
      const { user, session } = await auth.signIn.appsScript({});
      sessions.push(session.id);
      return {
        userId: user.id,
        metadata: { [AUTH_METADATA_KEY]: { token: session.id } },
      };
    } finally {
      effectiveUser.mockRestore();
    }
  } finally {
    activeUser.mockRestore();
  }
}
