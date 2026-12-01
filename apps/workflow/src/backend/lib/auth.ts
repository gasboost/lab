import { AppsScriptAuth, AppsScriptAuthorization } from "@gasboost/auth";
import {
  SheetOrmAuthorizationRepository,
  SheetOrmAuthRepository,
} from "@gasboost/auth-sheetorm";
import { bootstrapAdministratorRole, policy } from "../../shared/policy";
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
  return {
    authorization: new AppsScriptAuthorization({
      policy,
      repository: authorizationRepository,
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
export const { authorization, managementEligibility } = authorizationServices;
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
      permissions: await authorization.resolve(user.id),
    }),
  },
});
