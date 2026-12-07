import { expect, it } from "vitest";
import { Request } from "../../src/backend/domain/Request";
import { SheetRequestRepository } from "../../src/backend/infrastructure/SheetRequestRepository";
import { createDB } from "../../src/backend/lib/db";
import { id } from "../mocks/approvalRoute";
import { requestFixture } from "../mocks/request";

it("enforces scope on SheetORM reads, inserts, updates, and deletes", async () => {
  const { applicant, manager, outsider, fixture } = await requestFixture();
  const repository = new SheetRequestRepository(createDB());
  const now = new Date().toISOString();
  const request = new Request(
    id(),
    id(),
    applicant.userId,
    manager.userId,
    now,
    {
      title: "代理申請",
      updatedAt: now,
      revision: id(),
      input: { values: {}, rows: {} },
      attachments: [],
      submission: null,
      cancellation: null,
    },
  );
  const own = { actor: applicant.userId, kind: "own" };
  const creator = { actor: manager.userId, kind: "creator" };
  const wrongActor = { actor: outsider.userId, kind: "creator" };
  const readAs = (...grants: Parameters<typeof repository.find>[0]["grants"]) =>
    repository.find({ id: request.id, grants });

  expect(() => repository.save(request, own, true)).toThrow(
    /RLS denied insert/,
  );
  repository.save(request, creator, true);
  expect(readAs(own, creator)).toHaveLength(1);
  expect(readAs()).toEqual([]);
  expect(readAs(wrongActor)).toEqual([]);
  expect(
    readAs({ ...wrongActor, kind: "organization", value: fixture.section.id }),
  ).toHaveLength(1);
  expect(
    readAs({ ...wrongActor, kind: "organization", value: fixture.finance.id }),
  ).toEqual([]);
  expect(
    readAs({ ...wrongActor, kind: "employee", value: applicant.userId }),
  ).toHaveLength(1);
  expect(
    readAs({ ...wrongActor, kind: "office", value: fixture.office.id }),
  ).toHaveLength(1);
  expect(
    readAs({ ...wrongActor, kind: "position", value: fixture.clerk.id }),
  ).toHaveLength(1);
  expect(() => repository.save(request, wrongActor)).toThrow(
    /RLS denied update/,
  );
  expect(() => repository.delete(request, wrongActor)).toThrow(
    /RLS denied delete/,
  );
  repository.delete(request, own);
  expect(readAs(own)).toEqual([]);
});

it("confines approval candidates to pending assignees and restricts approved updates to one row", async () => {
  const { applicant, manager, outsider } = await requestFixture();
  const repository = new SheetRequestRepository(createDB());
  const now = new Date().toISOString();
  const request = new Request(
    id(),
    id(),
    applicant.userId,
    applicant.userId,
    now,
    {
      title: "既存の提出済み申請",
      updatedAt: now,
      revision: id(),
      input: { values: {}, rows: {} },
      attachments: [],
      submission: null,
      cancellation: null,
    },
  );
  const step = id();
  const master = { id: id(), name: "所属" };
  request.submit(applicant.userId, id(), now, request.state.input, [], {
    form: { name: "既存の提出済み申請", fields: [] },
    route: { description: "", steps: [] },
    evaluation: {
      status: "ready",
      steps: [
        {
          id: step,
          name: "確認",
          approval: "and",
          status: "ready",
          error: null,
          conditions: [],
          approvers: [
            { id: manager.userId, name: "承認担当", isApplicant: false },
          ],
        },
      ],
    },
    applicant: {
      id: applicant.userId,
      name: "申請者",
      organization: master,
      office: master,
      position: master,
    },
    referenceNames: {},
  });
  const state = request.state;
  if (!state.submission) throw new Error("Missing submission.");
  // Simulate data saved before submission tokens and history were introduced.
  delete state.submission.id;
  const legacy = new Request(
    request.id,
    request.formId,
    request.applicantId,
    request.createdBy,
    now,
    { ...state, history: undefined },
  );
  repository.save(legacy, { actor: applicant.userId, kind: "own" }, true);
  const candidates = (actor: string) =>
    repository.find({ grants: [{ kind: "approvalCandidate", actor }] });
  expect(candidates(outsider.userId)).toEqual([]);
  expect(candidates(applicant.userId)).toEqual([]);
  const [restored] = candidates(manager.userId);
  const target = restored?.approvalTarget(manager.userId);
  if (!restored || !target) throw new Error("Expected legacy approval.");
  expect(target.submissionId).toBe(now);
  expect(restored.state.history).toBeUndefined();
  restored.decide("approve", manager.userId, target, id(), now);
  expect(() =>
    repository.save(restored, {
      actor: manager.userId,
      kind: "approvalCandidate",
    }),
  ).toThrow(/RLS denied update/);
  expect(() =>
    repository.save(restored, {
      actor: manager.userId,
      kind: "approvalWrite",
      value: id(),
    }),
  ).toThrow(/RLS denied update/);
  repository.save(restored, {
    actor: manager.userId,
    kind: "approvalWrite",
    value: request.id,
  });
  expect(candidates(manager.userId)).toEqual([]);
  const [saved] = repository.find({
    id: request.id,
    grants: [{ actor: applicant.userId, kind: "own" }],
  });
  expect(saved?.approval).toBe("approved");
  expect(saved?.state.history).toMatchObject([
    { action: "approve", actor: manager.userId, at: now },
  ]);
});
