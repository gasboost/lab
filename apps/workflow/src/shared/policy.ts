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

export const policy = new AuthorizationPolicy(masterManagement)
  .linkRole(bootstrapAdministratorRole, masterManagement)
  .linkRole("総務担当者", masterManagement);
