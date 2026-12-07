import { z } from "zod";
import type {
  RequestAccessConfig,
  RequestGrant,
} from "../application/requests";

const grant = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.enum(["all", "own", "creator"]) }),
  z.strictObject({
    kind: z.enum([
      "employee",
      "organization",
      "organizationTree",
      "office",
      "position",
    ]),
    value: z.uuid(),
  }),
]);
const grants = z.array(grant);
const configuration = z.object({
  roles: z.record(z.string(), z.record(z.string(), grants)).default({}),
  permissions: z.record(z.string(), grants).default({}),
});

export class AppsScriptRequestAccessConfig implements RequestAccessConfig {
  grants(roles: readonly string[], operation: string): RequestGrant[] {
    const raw = PropertiesService.getScriptProperties().getProperty(
      "WORKFLOW_REQUEST_SCOPES",
    );
    const configured = configuration.parse(raw ? JSON.parse(raw) : {});
    const scopes = roles.flatMap(
      (role) => configured.roles[role]?.[operation] ?? [],
    );
    const defaults: z.infer<typeof grants> =
      operation === "proxy" || operation === "replaceApprover"
        ? []
        : [{ kind: "own" }, { kind: "creator" }];
    return [...scopes, ...(configured.permissions[operation] ?? defaults)].map(
      (grant) => ({ ...grant, actor: "" }),
    );
  }
}
