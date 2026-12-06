import { AuthorizationPolicy } from "@gasboost/auth/authorization";

export const officeManagement = { offices: ["manage"] } as const;
export const positionManagement = { positions: ["manage"] } as const;
export const organizationManagement = { organizations: ["manage"] } as const;
export const employeeManagement = { employees: ["manage"] } as const;
export const requestFormPermissions = {
  list: { requestForms: ["list"] },
  read: { requestForms: ["read"] },
  create: { requestForms: ["create"] },
  edit: { requestForms: ["edit"] },
  duplicate: { requestForms: ["duplicate"] },
  publish: { requestForms: ["publish"] },
  republish: { requestForms: ["republish"] },
  retire: { requestForms: ["retire"] },
  delete: { requestForms: ["delete"] },
  preview: { requestForms: ["preview"] },
} as const;
export const approvalRoutePermissions = {
  list: { approvalRoutes: ["list"] },
  read: { approvalRoutes: ["read"] },
  create: { approvalRoutes: ["create"] },
  edit: { approvalRoutes: ["edit"] },
  duplicate: { approvalRoutes: ["duplicate"] },
  publish: { approvalRoutes: ["publish"] },
  retire: { approvalRoutes: ["retire"] },
  republish: { approvalRoutes: ["republish"] },
  delete: { approvalRoutes: ["delete"] },
  preview: { approvalRoutes: ["preview"] },
  simulate: { approvalRoutes: ["simulate"] },
} as const;
export const requestPermissions = {
  list: { requests: ["list"] },
  read: { requests: ["read"] },
  create: { requests: ["create"] },
  edit: { requests: ["edit"] },
  delete: { requests: ["delete"] },
  submit: { requests: ["submit"] },
  proxy: { requests: ["proxy"] },
  cancel: { requests: ["cancel"] },
  approvalList: { requests: ["approvalList"] },
  approvalRead: { requests: ["approvalRead"] },
  approve: { requests: ["approve"] },
  reject: { requests: ["reject"] },
  return: { requests: ["return"] },
  replaceApprover: { requests: ["replaceApprover"] },
} as const;
export type RequestOperation = keyof typeof requestPermissions;
export const employeeRole = "社員";
const employeeRequests = {
  requests: [
    "list",
    "read",
    "create",
    "edit",
    "delete",
    "submit",
    "cancel",
    "approvalList",
    "approvalRead",
    "approve",
    "reject",
    "return",
  ],
} as const;
const allRequests = {
  requests: [...employeeRequests.requests, "proxy", "replaceApprover"],
} as const;

const masterManagement = {
  ...officeManagement,
  ...positionManagement,
  ...organizationManagement,
  ...employeeManagement,
  approvalRoutes: Object.values(approvalRoutePermissions).map(
    ({ approvalRoutes: [operation] }) => operation,
  ),
  requestForms: [
    "list",
    "read",
    "create",
    "edit",
    "duplicate",
    "publish",
    "republish",
    "retire",
    "delete",
    "preview",
  ],
};

export const bootstrapAdministratorRole = "管理者";

export const policy = new AuthorizationPolicy({
  ...masterManagement,
  ...allRequests,
})
  .linkRole(bootstrapAdministratorRole, { ...masterManagement, ...allRequests })
  .linkRole("総務担当者", { ...masterManagement, ...allRequests })
  .linkRole(employeeRole, employeeRequests);
