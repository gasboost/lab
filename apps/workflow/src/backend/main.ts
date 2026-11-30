import { AppsScript, type InferAppsScript } from "@gasboost/app";
import {
  authErrorHandler,
  authentication,
  authorization,
  handlers,
} from "@gasboost/auth-app";
import {
  employeeManagement,
  officeManagement,
  organizationManagement,
  positionManagement,
} from "../shared/policy";
import { auth, authorization as authorizationService } from "./lib/auth";
import { bootstrap } from "./lib/bootstrap";
import { templateValue } from "./lib/templateValue";
import { diMiddleware } from "./presentation/diMiddleware";
import {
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

const organizationAuthorization = authorization(
  authorizationService,
  organizationManagement,
);
const employeeAuthorization = authorization(
  authorizationService,
  employeeManagement,
);

const officeAuthorization = authorization(
  authorizationService,
  officeManagement,
);
const positionAuthorization = authorization(
  authorizationService,
  positionManagement,
);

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
