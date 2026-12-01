import {
  AppsScript,
  type AppsScriptMiddleware,
  type InferAppsScript,
} from "@gasboost/app";
import {
  authErrorHandler,
  authentication,
  authorization,
  handlers,
} from "@gasboost/auth-app";
import { asValue } from "awilix";
import {
  employeeManagement,
  officeManagement,
  organizationManagement,
  positionManagement,
} from "../shared/policy";
import { authorizationTables } from "../shared/tables";
import { employeeTable } from "./infrastructure/employeeTable";
import { officeTable } from "./infrastructure/officeTable";
import { organizationTable } from "./infrastructure/organizationTable";
import { positionTable } from "./infrastructure/positionTable";
import { auth, createAuthorizationServices } from "./lib/auth";
import { bootstrap } from "./lib/bootstrap";
import { createDB } from "./lib/db";
import { templateValue } from "./lib/templateValue";
import { diMiddleware } from "./presentation/diMiddleware";
import {
  type ManagementState,
  requireManagementAccess,
  staffingErrors,
} from "./presentation/managementMiddleware";
import {
  createOffice,
  listOffices,
  renameOffice,
  retireOffice,
} from "./presentation/OfficeRpc";
import {
  createPosition,
  listPositions,
  renamePosition,
  retirePosition,
} from "./presentation/PositionRpc";
import {
  authorizeManagerDeparture,
  changeOrganizationManager,
  createEmployee,
  createOrganization,
  listEmployees,
  listOrganizations,
  renameOrganization,
  retireEmployee,
  retireOrganization,
  transferEmployee,
  transferPresidentPosition,
  updateEmployee,
} from "./presentation/StaffingRpc";

const preloadStaffing: AppsScriptMiddleware<ManagementState> = async (
  context,
  next,
) => {
  const db = createDB();
  const scope = context.state.get("container").createScope();
  scope.register({
    db: asValue(db),
    authorizationServices: asValue(createAuthorizationServices(db)),
  });
  context.state.set("container", scope);
  try {
    db.preload([
      authorizationTables.role.name,
      authorizationTables.permission.name,
      employeeTable.name,
      organizationTable.name,
      officeTable.name,
      positionTable.name,
    ]);
    return await next();
  } finally {
    db.clearPreload();
  }
};

const managementAuthorization =
  (
    requirement:
      | typeof organizationManagement
      | typeof employeeManagement
      | typeof officeManagement
      | typeof positionManagement,
  ): AppsScriptMiddleware<ManagementState> =>
  (context, next) => {
    const services = context.state
      .get("container")
      .resolve("authorizationServices");
    return authorization(services.authorization, requirement)(context, next);
  };

const organizationAuthorization = managementAuthorization(
  organizationManagement,
);
const employeeAuthorization = managementAuthorization(employeeManagement);
const officeAuthorization = managementAuthorization(officeManagement);
const positionAuthorization = managementAuthorization(positionManagement);

const app = new AppsScript()
  .get((request) => {
    // GAS template evaluation can normalize U+0085 in the bundled script.
    const html = HtmlService.createHtmlOutputFromFile("index").getContent();
    return HtmlService.createHtmlOutput(
      html.replace("<?!= __BOOTSTRAP__ ?>", () =>
        templateValue(bootstrap.handle(request)),
      ),
    ).setTitle("GAS BOOST");
  })
  .calls(bootstrap.handlers())
  .use(authErrorHandler())
  .calls(handlers(auth))
  .use(authentication(auth))
  .use(diMiddleware)
  .use(staffingErrors)
  .call("listOffices", listOffices, [
    officeAuthorization,
    requireManagementAccess,
  ])
  .call("createOffice", createOffice, [
    officeAuthorization,
    requireManagementAccess,
  ])
  .call("renameOffice", renameOffice, [
    officeAuthorization,
    requireManagementAccess,
  ])
  .call("retireOffice", retireOffice, [
    officeAuthorization,
    requireManagementAccess,
  ])
  .call("listPositions", listPositions, [
    positionAuthorization,
    requireManagementAccess,
  ])
  .call("createPosition", createPosition, [
    positionAuthorization,
    requireManagementAccess,
  ])
  .call("renamePosition", renamePosition, [
    positionAuthorization,
    requireManagementAccess,
  ])
  .call("retirePosition", retirePosition, [
    positionAuthorization,
    requireManagementAccess,
  ])
  .call("listOrganizations", listOrganizations, [
    preloadStaffing,
    organizationAuthorization,
    requireManagementAccess,
  ])
  .call("createOrganization", createOrganization, [
    organizationAuthorization,
    employeeAuthorization,
    requireManagementAccess,
  ])
  .call("renameOrganization", renameOrganization, [
    organizationAuthorization,
    requireManagementAccess,
  ])
  .call("changeOrganizationManager", changeOrganizationManager, [
    organizationAuthorization,
    requireManagementAccess,
  ])
  .call("retireOrganization", retireOrganization, [
    organizationAuthorization,
    authorizeManagerDeparture,
    requireManagementAccess,
  ])
  .call("listEmployees", listEmployees, [
    preloadStaffing,
    employeeAuthorization,
    requireManagementAccess,
  ])
  .call("createEmployee", createEmployee, [
    employeeAuthorization,
    requireManagementAccess,
  ])
  .call("updateEmployee", updateEmployee, [
    employeeAuthorization,
    requireManagementAccess,
  ])
  .call("transferEmployee", transferEmployee, [
    employeeAuthorization,
    requireManagementAccess,
  ])
  .call("retireEmployee", retireEmployee, [
    employeeAuthorization,
    requireManagementAccess,
  ])
  .call("transferPresidentPosition", transferPresidentPosition, [
    employeeAuthorization,
    requireManagementAccess,
  ]);

export default app;
export type AppType = InferAppsScript<typeof app>;
