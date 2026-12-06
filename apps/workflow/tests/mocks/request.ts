import { afterEach } from "vitest";
import { employeeTable } from "../../src/backend/infrastructure/employeeTable";
import { requestTable } from "../../src/backend/infrastructure/requestTable";
import { db } from "../../src/backend/lib/db";
import type { ApprovalRouteDefinition } from "../../src/shared/approvalRoute";
import type { RequestFormDefinition } from "../../src/shared/requestForm";
import { dispatch, expenseFixture, saveExpenseFixture } from "./approvalRoute";
import { signIn } from "./signIn";

export async function requestFixture() {
  const manager = await signIn("総務担当者");
  const applicant = await signIn();
  const outsider = await signIn();
  const fixture = expenseFixture();
  saveExpenseFixture(fixture);
  db.table(employeeTable.name).update(
    [manager, applicant, outsider].map(({ userId }) => {
      const current = db.find(
        db.query(employeeTable.name).and("userId", "=", [userId]),
      )[0];
      if (!current) throw new Error("Missing fixture employee");
      return {
        ...current,
        officeId: fixture.office.id,
        positionId: fixture.clerk.id,
        organizationId:
          userId === applicant.userId ? fixture.section.id : fixture.finance.id,
      };
    }),
  );
  return { manager, applicant, outsider, fixture };
}

export async function publish(
  definition: RequestFormDefinition,
  route: ApprovalRouteDefinition,
  manager: Awaited<ReturnType<typeof signIn>>,
) {
  const form = await dispatch(
    "createRequestForm",
    definition,
    manager.metadata,
  );
  const draft = await dispatch(
    "createApprovalRoute",
    { formId: form.id },
    manager.metadata,
  );
  const edited = await dispatch(
    "editApprovalRoute",
    { ...draft, definition: route },
    manager.metadata,
  );
  const publishedRoute = await dispatch(
    "publishApprovalRoute",
    edited,
    manager.metadata,
  );
  const publishedForm = await dispatch(
    "publishRequestForm",
    form,
    manager.metadata,
  );
  return { form: publishedForm, route: publishedRoute };
}

afterEach(() => {
  db.setPrincipal({ kind: "all" });
  try {
    const table = db.table(requestTable.name);
    const keys = table.find().map(({ id }) => id);
    if (keys.length) table.delete(keys);
  } finally {
    db.setPrincipal({});
  }
  PropertiesService.getScriptProperties().deleteProperty(
    "WORKFLOW_REQUEST_SCOPES",
  );
});

export function deferred() {
  let resolve: () => void = () => {
    throw new Error("Promise not initialized.");
  };
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
