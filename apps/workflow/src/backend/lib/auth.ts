import { AppsScriptAuth, AppsScriptAuthorization } from "@gasboost/auth";
import {
  SheetOrmAuthorizationRepository,
  SheetOrmAuthRepository,
} from "@gasboost/auth-sheetorm";
import {
  bootstrapAdministratorRole,
  employeeRole,
  policy,
} from "../../shared/policy";
import { authorizationTables, authTables } from "../../shared/tables";
import { SheetEmployeeRepository } from "../infrastructure/SheetEmployeeRepository";
import { type DB, db } from "./db";
import { ManagementEligibility } from "./ManagementEligibility";

export const repository = new SheetOrmAuthRepository({
  db,
  schema: authTables.schema,
});
export function createAuthorizationServices(database: DB) {
  const authorizationRepository = new SheetOrmAuthorizationRepository({
    db: database,
    schema: authorizationTables.schema,
  });
  const employees = new SheetEmployeeRepository(database);
  const resolveRoles = async (userId: string) => {
    const roles = await authorizationRepository.role.findByUserId(userId);
    return employees.find({ userId }).some(({ status }) => status === "active")
      ? [...roles, employeeRole]
      : roles;
  };
  return {
    resolveRoles,
    authorization: new AppsScriptAuthorization({
      policy,
      repository: authorizationRepository,
    }),
    requestAuthorization: new AppsScriptAuthorization({
      policy,
      repository: {
        permission: authorizationRepository.permission,
        role: {
          assign: (userId, role) =>
            authorizationRepository.role.assign(userId, role),
          revoke: (userId, role) =>
            authorizationRepository.role.revoke(userId, role),
          findByUserId: resolveRoles,
        },
      },
    }),
    managementEligibility: new ManagementEligibility(
      new SheetEmployeeRepository(database),
      (userId) => authorizationRepository.role.findByUserId(userId),
      () => {
        const query = database
          .query(authorizationTables.role.name)
          .and("role", "=", [bootstrapAdministratorRole]);
        return database.find(query).map(({ userId }) => userId);
      },
    ),
  };
}

export const authorizationServices = createAuthorizationServices(db);
export const { authorization, requestAuthorization, managementEligibility } =
  authorizationServices;
export const auth = new AppsScriptAuth({
  repository,
  appsScript: { enabled: true, isSignupEnabled: false },
  runtime: {
    cacheService: CacheService,
    propertiesService: PropertiesService,
    session: Session,
    utilities: Utilities,
  },
  session: { storageType: "cache" },
  user: {
    data: async ({ user }) => ({
      isEmployee: await managementEligibility.resolve(user.id),
      permissions: await requestAuthorization.resolve(user.id),
    }),
  },
});
