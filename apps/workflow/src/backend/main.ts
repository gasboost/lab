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
import { officeManagement, positionManagement } from "../shared/policy";
import { auth, authorization as authorizationService } from "./lib/auth";
import { bootstrap } from "./lib/bootstrap";
import { migratePositionSheet } from "./lib/migratePositionSheet";
import { templateValue } from "./lib/templateValue";
import { diMiddleware } from "./presentation/diMiddleware";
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

const ensurePositionSchema: AppsScriptMiddleware = (_context, next) => {
  migratePositionSheet();
  return next();
};

const officeMiddleware = [
  authorization(authorizationService, officeManagement),
  ensurePositionSchema,
] as const;
const positionMiddleware = [
  authorization(authorizationService, positionManagement),
  ensurePositionSchema,
] as const;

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
  .call("listOffices", listOffices, officeMiddleware)
  .call("createOffice", createOffice, officeMiddleware)
  .call("renameOffice", renameOffice, officeMiddleware)
  .call("retireOffice", retireOffice, officeMiddleware)
  .call("listPositions", listPositions, positionMiddleware)
  .call("createPosition", createPosition, positionMiddleware)
  .call("renamePosition", renamePosition, positionMiddleware)
  .call("retirePosition", retirePosition, positionMiddleware);

export default app;
export type AppType = InferAppsScript<typeof app>;
