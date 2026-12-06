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
  const target = request.approvalTarget(approver);
  if (!target) throw new Error("Expected pending approver.");
  expect(request.approvalTarget(applicant)).toBeNull();
  expect(request.approvalTarget(next)).toBeNull();
  request.decide("approve", approver, target, id(), at);
  const following = request.approvalTarget(next);
  if (!following) throw new Error("Expected next step to start.");
  expect(() => request.decide("approve", approver, target, id(), at)).toThrow(
    "承認対象が更新",
  );
  request.decide("reject", next, following, id(), at, "要件に合わない");
  expect(request.approval).toBe("rejected");
  expect(request.approvalTarget(next)).toBeNull();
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

it("isolates nested state supplied to and read from the aggregate", () => {
  const applicant = id();
  const formId = id();
  const group = id();
  const child = id();
  const rowId = id();
  const fileId = "drive-file";
  const referenceField = id();
  const master = { id: id(), name: "営業部" };
  const at = "2026-01-02T00:00:00Z";
  const attachment = {
    id: fileId,
    name: "領収書.pdf",
    type: "application/pdf",
    size: 32,
    uploadedBy: applicant,
    uploadedAt: at,
  };
  const form: SubmissionSnapshot["form"] = {
    name: "経費申請",
    fields: [
      {
        id: group,
        type: "repeat",
        label: "明細",
        description: "",
        required: false,
        children: [
          {
            id: child,
            type: "file",
            label: "添付",
            description: "",
            required: false,
            formats: [".pdf"],
          },
        ],
      },
    ],
  };
  const input = {
    values: {},
    rows: { [group]: [{ id: rowId, values: { [child]: [fileId] } }] },
  };
  const state = {
    title: form.name,
    revision: id(),
    updatedAt: at,
    input,
    attachments: [attachment],
    cancellation: null,
    submission: null,
  };
  const request = new Request(id(), formId, applicant, applicant, at, state);
  const original = request.state;
  input.rows[group][0]?.values[child].push("constructor");
  attachment.name = "書き換え";
  expect(request.state).toEqual(original);

  const editedInput = {
    values: {},
    rows: { [group]: [{ id: rowId, values: { [child]: [fileId] } }] },
  };
  const editedFiles = original.attachments;
  request.edit(
    request.state.revision,
    id(),
    at,
    form,
    editedInput,
    editedFiles,
  );
  const edited = request.state;
  editedInput.rows[group][0]?.values[child].push("edit");
  editedFiles.pop();
  expect(request.state).toEqual(edited);

  const stepId = id();
  const approver = id();
  const snapshot: SubmissionSnapshot = {
    form,
    route: {
      description: "経理確認",
      steps: [
        {
          id: stepId,
          name: "経理",
          description: "",
          approval: "and",
          conditionJoin: "and",
          conditions: [],
          approvers: [{ key: id(), kind: "employee", id: approver }],
        },
      ],
    },
    evaluation: {
      status: "ready",
      steps: [
        {
          id: stepId,
          name: "経理",
          approval: "and",
          status: "ready",
          error: null,
          conditions: [],
          approvers: [{ id: approver, name: "経理担当", isApplicant: false }],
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
    referenceNames: { [referenceField]: { [master.id]: master.name } },
  };
  request.submit(
    applicant,
    id(),
    at,
    edited.input,
    edited.attachments,
    snapshot,
  );
  const submitted = request.state;

  snapshot.form.name = "提出後のフォーム更新";
  snapshot.form.fields.length = 0;
  snapshot.route.steps[0]?.approvers.pop();
  snapshot.evaluation.steps[0]?.approvers.pop();
  snapshot.applicant.organization.name = "提出後の所属更新";
  snapshot.referenceNames[referenceField][master.id] = "提出後の参照名更新";
  edited.input.rows[group].pop();
  edited.attachments.pop();

  const view = request.state;
  view.attachments.pop();
  view.input.rows[group].pop();
  const submission = view.submission;
  if (!submission) throw new Error("Expected a saved submission.");
  submission.snapshot.form.name = "取得結果の変更";
  submission.snapshot.route.steps.pop();
  submission.snapshot.evaluation.steps.pop();
  submission.steps[0]?.approvers.pop();
  expect(request.state).toEqual(submitted);
  expect(request.approval).toBe("pending");

  const restored = new Request(
    request.id,
    formId,
    applicant,
    applicant,
    at,
    view,
  );
  view.submission?.steps.pop();
  expect(restored.state.submission?.steps).toHaveLength(1);
});
