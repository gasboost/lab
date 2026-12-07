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
  approvalRoutePermissions,
  employeeManagement,
  officeManagement,
  organizationManagement,
  type policy,
  positionManagement,
  requestFormPermissions,
  requestPermissions,
} from "../shared/policy";
import { authorizationTables } from "../shared/tables";
import { approvalRouteTable } from "./infrastructure/approvalRouteTable";
import { employeeTable } from "./infrastructure/employeeTable";
import { officeTable } from "./infrastructure/officeTable";
import { organizationTable } from "./infrastructure/organizationTable";
import { positionTable } from "./infrastructure/positionTable";
import { requestFormTable } from "./infrastructure/requestFormTable";
import { requestTable } from "./infrastructure/requestTable";
import { auth, createAuthorizationServices } from "./lib/auth";
import { bootstrap } from "./lib/bootstrap";
import { createDB, type DB } from "./lib/db";
import { templateValue } from "./lib/templateValue";
import {
  createApprovalRoute,
  deleteApprovalRoute,
  duplicateApprovalRoute,
  editApprovalRoute,
  getApprovalRoute,
  listApprovalRoutes,
  previewApprovalRoute,
  publishApprovalRoute,
  republishApprovalRoute,
  retireApprovalRoute,
  simulateApprovalRoute,
} from "./presentation/ApprovalRouteRpc";
import { diMiddleware } from "./presentation/diMiddleware";
import {
  type ManagementState,
  managementErrors,
  requireManagementAccess,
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
  createRequestForm,
  deleteRequestForm,
  duplicateRequestForm,
  editRequestForm,
  getRequestForm,
  listRequestFormAudienceOptions,
  listRequestForms,
  previewRequestForm,
  publishRequestForm,
  republishRequestForm,
  retireRequestForm,
} from "./presentation/RequestFormRpc";
import * as requestRpc from "./presentation/RequestRpc";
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

const managementTables = [
  authorizationTables.role.name,
  authorizationTables.permission.name,
  employeeTable.name,
] as const;

const preloadManagement =
  (
    ...tables: Parameters<DB["preload"]>[0]
  ): AppsScriptMiddleware<ManagementState> =>
  async (context, next) => {
    const db = createDB();
    const scope = context.state.get("container").createScope();
    scope.register({
      db: asValue(db),
      authorizationServices: asValue(createAuthorizationServices(db)),
    });
    context.state.set("container", scope);
    try {
      db.preload([...managementTables, ...tables]);
      return await next();
    } finally {
      db.clearPreload();
    }
  };

const preloadStaffing = preloadManagement(
  organizationTable.name,
  officeTable.name,
  positionTable.name,
);
const preloadForm = preloadManagement(requestFormTable.name);
const preloadFormList = preloadManagement(
  requestFormTable.name,
  positionTable.name,
);
const preloadFormWrite = preloadManagement();
const preloadRoute = preloadManagement(approvalRouteTable.name);
const preloadRouteList = preloadManagement(
  approvalRouteTable.name,
  requestFormTable.name,
);
const preloadRouteDetail = preloadManagement(
  approvalRouteTable.name,
  requestFormTable.name,
  organizationTable.name,
  officeTable.name,
  positionTable.name,
);

const preloadRequestList = preloadManagement(
  requestTable.name,
  organizationTable.name,
);
const preloadRequestForms = preloadManagement(
  approvalRouteTable.name,
  requestFormTable.name,
  organizationTable.name,
);
const preloadRequestMasters = preloadManagement(
  approvalRouteTable.name,
  requestFormTable.name,
  organizationTable.name,
  officeTable.name,
  positionTable.name,
);
const preloadRequestDetail = preloadManagement(
  requestTable.name,
  approvalRouteTable.name,
  requestFormTable.name,
  organizationTable.name,
  officeTable.name,
  positionTable.name,
);

const managementAuthorization =
  (
    requirement: Parameters<typeof policy.can>[1],
  ): AppsScriptMiddleware<ManagementState> =>
  (context, next) => {
    const services = context.state
      .get("container")
      .resolve("authorizationServices");
    return authorization(services.authorization, requirement)(context, next);
  };

const requestAuthorization =
  (
    requirement: Parameters<typeof policy.can>[1],
  ): AppsScriptMiddleware<ManagementState> =>
  (context, next) => {
    const services = context.state
      .get("container")
      .resolve("authorizationServices");
    return authorization(services.requestAuthorization, requirement)(
      context,
      next,
    );
  };

const requestFormAudienceAuthorization: AppsScriptMiddleware<
  ManagementState
> = async (context, next) => {
  const { authorization: service } = context.state
    .get("container")
    .resolve("authorizationServices");
  const requirement = (await service.can(
    context.state.get("session").userId,
    requestFormPermissions.edit,
  ))
    ? requestFormPermissions.edit
    : requestFormPermissions.create;
  return authorization(service, requirement)(context, next);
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
  .use(managementErrors)
  .call("listRequests", requestRpc.listRequests, [
    preloadRequestList,
    requestAuthorization(requestPermissions.list),
  ])
  .call("listPendingApprovals", requestRpc.listPendingApprovals, [
    preloadRequestList,
    requestAuthorization(requestPermissions.approvalList),
  ])
  .call("approveRequest", requestRpc.approveRequest, [
    preloadFormWrite,
    requestAuthorization(requestPermissions.approve),
  ])
  .call("rejectRequest", requestRpc.rejectRequest, [
    preloadFormWrite,
    requestAuthorization(requestPermissions.reject),
  ])
  .call("returnRequest", requestRpc.returnRequest, [
    preloadFormWrite,
    requestAuthorization(requestPermissions.return),
  ])
  .call("replaceRequestApprover", requestRpc.replaceRequestApprover, [
    preloadFormWrite,
    requestAuthorization(requestPermissions.replaceApprover),
  ])
  .call("listAvailableRequestForms", requestRpc.listAvailableRequestForms, [
    preloadRequestForms,
    requestAuthorization(requestPermissions.create),
  ])
  .call("prepareRequest", requestRpc.prepareRequest, [
    preloadRequestMasters,
    requestAuthorization(requestPermissions.create),
  ])
  .call("getRequest", requestRpc.getRequest, [
    preloadRequestDetail,
    requestRpc.authorizeRequestDetail,
  ])
  .call("saveRequestDraft", requestRpc.saveRequestDraft, [
    preloadFormWrite,
    requestRpc.authorizeDraftTarget,
  ])
  .call("submitRequest", requestRpc.submitRequest, [
    preloadFormWrite,
    requestAuthorization(requestPermissions.submit),
  ])
  .call("deleteRequestDraft", requestRpc.deleteRequestDraft, [
    preloadFormWrite,
    requestAuthorization(requestPermissions.delete),
  ])
  .call("cancelRequest", requestRpc.cancelRequest, [
    preloadFormWrite,
    requestAuthorization(requestPermissions.cancel),
  ])
  .call("uploadRequestFile", requestRpc.uploadRequestFile, [
    preloadFormWrite,
    requestRpc.authorizeDraftTarget,
  ])
  .call("discardRequestFile", requestRpc.discardRequestFile, [
    preloadFormWrite,
    requestRpc.authorizeDraftTarget,
  ])
  .call("downloadRequestFile", requestRpc.downloadRequestFile, [
    preloadRequestList,
    requestRpc.authorizeRequestDetail,
  ])
  .call("listApprovalRoutes", listApprovalRoutes, [
    preloadRouteList,
    managementAuthorization(approvalRoutePermissions.list),
    requireManagementAccess,
  ])
  .call("getApprovalRoute", getApprovalRoute, [
    preloadRouteDetail,
    managementAuthorization(approvalRoutePermissions.read),
    requireManagementAccess,
  ])
  .call("createApprovalRoute", createApprovalRoute, [
    preloadFormWrite,
    managementAuthorization(approvalRoutePermissions.create),
    requireManagementAccess,
  ])
  .call("editApprovalRoute", editApprovalRoute, [
    preloadFormWrite,
    managementAuthorization(approvalRoutePermissions.edit),
    requireManagementAccess,
  ])
  .call("duplicateApprovalRoute", duplicateApprovalRoute, [
    preloadFormWrite,
    managementAuthorization(approvalRoutePermissions.duplicate),
    requireManagementAccess,
  ])
  .call("publishApprovalRoute", publishApprovalRoute, [
    preloadRoute,
    managementAuthorization(approvalRoutePermissions.publish),
    requireManagementAccess,
  ])
  .call("retireApprovalRoute", retireApprovalRoute, [
    preloadFormWrite,
    managementAuthorization(approvalRoutePermissions.retire),
    requireManagementAccess,
  ])
  .call("republishApprovalRoute", republishApprovalRoute, [
    preloadRoute,
    managementAuthorization(approvalRoutePermissions.republish),
    requireManagementAccess,
  ])
  .call("deleteApprovalRoute", deleteApprovalRoute, [
    preloadFormWrite,
    managementAuthorization(approvalRoutePermissions.delete),
    requireManagementAccess,
  ])
  .call("previewApprovalRoute", previewApprovalRoute, [
    preloadRouteDetail,
    managementAuthorization(approvalRoutePermissions.preview),
    requireManagementAccess,
  ])
  .call("simulateApprovalRoute", simulateApprovalRoute, [
    preloadRouteDetail,
    managementAuthorization(approvalRoutePermissions.simulate),
    requireManagementAccess,
  ])
  .call("listRequestFormAudienceOptions", listRequestFormAudienceOptions, [
    preloadStaffing,
    requestFormAudienceAuthorization,
    requireManagementAccess,
  ])
  .call("listRequestForms", listRequestForms, [
    preloadFormList,
    managementAuthorization(requestFormPermissions.list),
    requireManagementAccess,
  ])
  .call("getRequestForm", getRequestForm, [
    preloadForm,
    managementAuthorization(requestFormPermissions.read),
    requireManagementAccess,
  ])
  .call("createRequestForm", createRequestForm, [
    preloadFormWrite,
    managementAuthorization(requestFormPermissions.create),
    requireManagementAccess,
  ])
  .call("editRequestForm", editRequestForm, [
    preloadFormWrite,
    managementAuthorization(requestFormPermissions.edit),
    requireManagementAccess,
  ])
  .call("duplicateRequestForm", duplicateRequestForm, [
    preloadFormWrite,
    managementAuthorization(requestFormPermissions.duplicate),
    requireManagementAccess,
  ])
  .call("publishRequestForm", publishRequestForm, [
    preloadForm,
    managementAuthorization(requestFormPermissions.publish),
    requireManagementAccess,
  ])
  .call("republishRequestForm", republishRequestForm, [
    preloadForm,
    managementAuthorization(requestFormPermissions.republish),
    requireManagementAccess,
  ])
  .call("retireRequestForm", retireRequestForm, [
    preloadFormWrite,
    managementAuthorization(requestFormPermissions.retire),
    requireManagementAccess,
  ])
  .call("deleteRequestForm", deleteRequestForm, [
    preloadFormWrite,
    managementAuthorization(requestFormPermissions.delete),
    requireManagementAccess,
  ])
  .call("previewRequestForm", previewRequestForm, [
    preloadStaffing,
    managementAuthorization(requestFormPermissions.preview),
    requireManagementAccess,
  ])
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
