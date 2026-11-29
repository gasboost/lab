import { AuthorizationPolicy } from "@gasboost/auth/authorization";

export const officeManagement = { offices: ["manage"] } as const;
export const positionManagement = { positions: ["manage"] } as const;
const masterManagement = { ...officeManagement, ...positionManagement };

export const bootstrapAdministratorRole = "管理者";

export const policy = new AuthorizationPolicy(masterManagement)
  .linkRole(bootstrapAdministratorRole, masterManagement)
  .linkRole("総務担当者", masterManagement);
