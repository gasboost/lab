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
