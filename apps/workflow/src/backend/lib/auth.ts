import { AppsScriptAuth, AppsScriptAuthorization } from "@gasboost/auth";
import {
  SheetOrmAuthorizationRepository,
  SheetOrmAuthRepository,
} from "@gasboost/auth-sheetorm";
import { bootstrapAdministratorRole, policy } from "../../shared/policy";
import { authorizationTables, authTables } from "../../shared/tables";
import { SheetEmployeeRepository } from "../infrastructure/SheetEmployeeRepository";
import { db } from "./db";
import { ManagementEligibility } from "./ManagementEligibility";

export const repository = new SheetOrmAuthRepository({
  db,
  schema: authTables.schema,
});
const authorizationRepository = new SheetOrmAuthorizationRepository({
  db,
  schema: authorizationTables.schema,
});
export const authorization = new AppsScriptAuthorization({
  policy,
  repository: authorizationRepository,
});
export const managementEligibility = new ManagementEligibility(
  new SheetEmployeeRepository(db),
  (userId) => authorizationRepository.role.findByUserId(userId),
  () => {
    const query = db
      .query(authorizationTables.role.name)
      .and("role", "=", [bootstrapAdministratorRole]);
    return db.find(query).map(({ userId }) => userId);
  },
);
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
      employeeId: await managementEligibility.resolve(user.id),
      permissions: await authorization.resolve(user.id),
    }),
  },
});
