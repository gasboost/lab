import { AuthorizationPolicy } from "@gasboost/auth/authorization";

export const officeManagement = { offices: ["manage"] } as const;
export const positionManagement = { positions: ["manage"] } as const;
export const organizationManagement = { organizations: ["manage"] } as const;
export const employeeManagement = { employees: ["manage"] } as const;
const masterManagement = {
  ...officeManagement,
  ...positionManagement,
  ...organizationManagement,
  ...employeeManagement,
};

export const bootstrapAdministratorRole = "管理者";

export const policy = new AuthorizationPolicy(masterManagement)
  .linkRole(bootstrapAdministratorRole, masterManagement)
  .linkRole("総務担当者", masterManagement);
