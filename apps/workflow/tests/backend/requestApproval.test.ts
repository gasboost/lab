import { expect, it } from "vitest";
import {
  Request,
  type SubmissionSnapshot,
} from "../../src/backend/domain/Request";
import { id } from "../mocks/approvalRoute";

it("skips the applicant individually, satisfies OR, and keeps subsequent AND approvers waiting", () => {
  const applicant = id();
  const approver = id();
  const next = id();
  const at = "2026-01-02T00:00:00Z";
  const own = { id: applicant, name: "申請者", isApplicant: true };
  const other = { id: approver, name: "承認者", isApplicant: false };
  const later = { id: next, name: "次の承認者", isApplicant: false };
  const master = { id: id(), name: "所属" };
  const snapshot: SubmissionSnapshot = {
    form: { name: "申請", fields: [] },
    route: { description: "", steps: [] },
    evaluation: {
      status: "ready",
      steps: [
        {
          id: id(),
          name: "OR",
          approval: "or",
          status: "ready",
          error: null,
          conditions: [],
          approvers: [other, own],
        },
        {
          id: id(),
          name: "AND",
          approval: "and",
          status: "ready",
          error: null,
          conditions: [],
          approvers: [own, other],
        },
        {
          id: id(),
          name: "後段",
          approval: "and",
          status: "ready",
          error: null,
          conditions: [],
          approvers: [later],
        },
      ],
    },
    applicant: {
      id: applicant,
      name: "申請者",
      organization: master,
      office: master,
      position: master,
    },
    referenceNames: {},
  };
  const draft = () =>
    new Request(id(), id(), applicant, applicant, at, {
      title: "申請",
      revision: id(),
      updatedAt: at,
      input: { values: {}, rows: {} },
      attachments: [],
      submission: null,
      cancellation: null,
    });

  const request = draft();
  request.submit(applicant, id(), at, { values: {}, rows: {} }, [], snapshot);
  expect(request.approval).toBe("pending");
  expect(request.state.submission?.steps).toMatchObject([
    {
      status: "skipped",
      approvers: [
        { id: approver, status: "skipped", reason: "orSatisfied" },
        { id: applicant, status: "skipped", reason: "applicant" },
      ],
    },
    {
      status: "pending",
      approvers: [
        { id: applicant, status: "skipped", reason: "applicant" },
        { id: approver, status: "pending" },
      ],
    },
    { status: "waiting", approvers: [{ id: next, status: "waiting" }] },
  ]);
  expect(request.state.submission?.snapshot).toEqual(snapshot);
  expect(() =>
    request.submit(applicant, id(), at, { values: {}, rows: {} }, [], snapshot),
  ).toThrow("下書きのみ");
  const automatic = draft();
  automatic.submit(applicant, id(), at, { values: {}, rows: {} }, [], {
    ...snapshot,
    evaluation: {
      status: "ready",
      steps: snapshot.evaluation.steps.slice(0, 1),
    },
  });
  expect(automatic.approval).toBe("approved");
  expect(() =>
    automatic.cancel(applicant, automatic.state.revision, id(), at),
  ).toThrow("承認完了前");
});
