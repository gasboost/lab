import { AppsScriptBootstrap } from "@gasboost/bootstrap";
import { bootstrapAdministratorRole } from "../../shared/policy";
import { auth, authorization, repository } from "./auth";
import { db } from "./db";
import { bootstrapAdministratorIdProperty } from "./ManagementEligibility";

export const bootstrap = new AppsScriptBootstrap({
  db,
  administrator: { role: bootstrapAdministratorRole },
  auth,
  authorization,
  authRepository: repository,
  afterInitialize: ({ id }) => {
    PropertiesService.getScriptProperties().setProperty(
      bootstrapAdministratorIdProperty,
      id,
    );
  },
});
