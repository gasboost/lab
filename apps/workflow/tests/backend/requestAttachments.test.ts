import { expect, it, vi } from "vitest";
import {
  SheetRequestRepository,
  SheetRequestWrites,
} from "../../src/backend/infrastructure/SheetRequestRepository";
import { db } from "../../src/backend/lib/db";
import { sheetGateway, spreadsheetId } from "../../src/backend/lib/sheets";
import { dispatch, field, step } from "../mocks/approvalRoute";
import { installDrive } from "../mocks/drive";
import { publish, requestFixture } from "../mocks/request";

function deferred() {
  let resolve: () => void = () => {
    throw new Error("Promise not initialized.");
  };
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it("uploads on selection, authorizes only saved references, and preserves saved files until the database write succeeds", async () => {
  const { applicant, manager, outsider } = await requestFixture();
  const drive = installDrive();
  const receipt = field("file", "領収書", {
    formats: [".pdf"],
    maxBytes: 4,
    maxCount: 2,
  });
  const { form } = await publish(
    { name: "領収書申請", fields: [receipt] },
    {
      description: "",
      steps: [step("責任者", [{ key: Utilities.getUuid(), kind: "manager" }])],
    },
    manager,
  );
  const { target } = await dispatch(
    "prepareRequest",
    { formId: form.id, applicantId: applicant.userId },
    applicant.metadata,
  );
  const upload = (name: string, content = "dGVzdA==") =>
    dispatch(
      "uploadRequestFile",
      {
        target,
        file: { name, type: "application/pdf", content },
      },
      applicant.metadata,
    );
  const original = await upload("receipt.pdf");
  expect(original).toMatchObject({
    name: "receipt.pdf",
    type: "application/pdf",
    size: 4,
    uploadedBy: applicant.userId,
  });
  expect(drive.files.has(original.id)).toBe(true);
  expect(await dispatch("listRequests", undefined, applicant.metadata)).toEqual(
    [],
  );
  await expect(
    dispatch(
      "uploadRequestFile",
      { target, file: { name: "x", type: "text/plain", content: "" } },
      outsider.metadata,
    ),
  ).rejects.toThrow("REQUEST_DRAFT_EXPIRED");
  const discarded = await upload("unused.pdf");
  await dispatch(
    "discardRequestFile",
    { target, fileId: discarded.id },
    applicant.metadata,
  );
  expect(drive.trash).toHaveBeenCalledWith(discarded.id);

  const input = { values: { [receipt.id]: [original.id] }, rows: {} };
  const saved = await dispatch(
    "saveRequestDraft",
    { target, input },
    applicant.metadata,
  );
  const editTarget = { id: saved.id, revision: saved.revision };
  expect(
    await dispatch(
      "downloadRequestFile",
      { id: saved.id, fileId: original.id },
      applicant.metadata,
    ),
  ).toEqual({ name: "receipt.pdf", content: "dGVzdA==" });
  await expect(
    dispatch(
      "downloadRequestFile",
      { id: saved.id, fileId: original.id },
      outsider.metadata,
    ),
  ).rejects.toThrow("REQUEST_NOT_FOUND");
  await expect(
    dispatch(
      "downloadRequestFile",
      { id: saved.id, fileId: discarded.id },
      applicant.metadata,
    ),
  ).rejects.toThrow("REQUEST_FILE_NOT_FOUND");
  await dispatch(
    "discardRequestFile",
    { target: editTarget, fileId: original.id },
    applicant.metadata,
  );
  expect(drive.files.get(original.id)?.isTrashed()).toBe(false);
  const invalid = await dispatch(
    "uploadRequestFile",
    {
      target: editTarget,
      file: { name: "not-pdf.txt", type: "text/plain", content: "dGVzdA==" },
    },
    applicant.metadata,
  );
  await expect(
    dispatch(
      "submitRequest",
      {
        target: editTarget,
        input: { values: { [receipt.id]: [invalid.id] }, rows: {} },
      },
      applicant.metadata,
    ),
  ).rejects.toThrow(/許可されていないファイル形式/);
  const failure = vi
    .spyOn(sheetGateway, "update")
    .mockImplementationOnce(() => {
      throw new Error("write failed");
    });
  try {
    await expect(
      dispatch(
        "saveRequestDraft",
        { target: editTarget, input: { values: {}, rows: {} } },
        applicant.metadata,
      ),
    ).rejects.toThrow();
  } finally {
    failure.mockRestore();
  }
  expect(drive.files.get(original.id)?.isTrashed()).toBe(false);
  expect(
    await dispatch("getRequest", { id: saved.id }, applicant.metadata),
  ).toMatchObject({ attachments: [original] });

  drive.trash.mockImplementationOnce(() => {
    const [written] = new SheetRequestRepository(db).find({
      id: saved.id,
      grants: [{ actor: applicant.userId, kind: "own" }],
    });
    expect(written?.state.attachments).toEqual([]);
    throw new Error("Drive cleanup failed");
  });
  const removed = await dispatch(
    "saveRequestDraft",
    { target: editTarget, input: { values: {}, rows: {} } },
    applicant.metadata,
  );
  expect(removed.cleanupFailed).toBe(true);
  expect(drive.files.get(original.id)?.isTrashed()).toBe(false);
  await expect(
    dispatch(
      "downloadRequestFile",
      { id: saved.id, fileId: original.id },
      applicant.metadata,
    ),
  ).rejects.toThrow("REQUEST_FILE_NOT_FOUND");

  const submitted = await dispatch(
    "submitRequest",
    {
      target: { id: saved.id, revision: removed.revision },
      input,
    },
    applicant.metadata,
  );
  expect(
    (await dispatch("getRequest", { id: saved.id }, applicant.metadata))
      .attachments,
  ).toEqual([original]);
  await expect(
    dispatch(
      "uploadRequestFile",
      {
        target: { id: saved.id, revision: submitted.revision },
        file: { name: "later.pdf", type: "application/pdf", content: "" },
      },
      applicant.metadata,
    ),
  ).rejects.toThrow("REQUEST_NOT_DRAFT");
});

it.each(["saveRequestDraft", "submitRequest"] as const)(
  "serializes overlapping %s RPCs without discarding the winning attachment or snapshot",
  async (rpc) => {
    const { applicant, manager } = await requestFixture();
    const drive = installDrive();
    const note = field("text", "用途");
    const receipt = field("file", "領収書");
    const definition = { name: "同時更新の申請", fields: [note, receipt] };
    const approvalStep = step(
      "用途を確認",
      [{ key: Utilities.getUuid(), kind: "manager" }],
      {
        conditions: [
          {
            key: Utilities.getUuid(),
            source: { kind: "field", id: note.id, type: "text" },
            operator: "eq",
            value: "先行",
          },
        ],
      },
    );
    const route = { description: "経路", steps: [approvalStep] };
    const { form } = await publish(definition, route, manager);
    const { target } = await dispatch(
      "prepareRequest",
      { formId: form.id, applicantId: applicant.userId },
      applicant.metadata,
    );
    const attachment = await dispatch(
      "uploadRequestFile",
      {
        target,
        file: {
          name: "receipt.pdf",
          type: "application/pdf",
          content: "dGVzdA==",
        },
      },
      applicant.metadata,
    );
    const saved = await dispatch(
      "saveRequestDraft",
      {
        target,
        input: { values: { [receipt.id]: [attachment.id] }, rows: {} },
      },
      applicant.metadata,
    );
    const draft = { id: saved.id, revision: saved.revision };
    const locked = deferred();
    const secondArrived = deferred();
    const firstFinished = deferred();
    const execute = SheetRequestWrites.prototype.execute;
    const lockKey = `${spreadsheetId}:requests`;
    const cache = CacheService.getScriptCache();
    let count = 0;
    let lockDuringContention: string | null = null;
    const writes = vi
      .spyOn(SheetRequestWrites.prototype, "execute")
      .mockImplementation(async function (
        this: SheetRequestWrites,
        definitions,
        work,
      ) {
        if (++count === 1) {
          try {
            return await execute.call(this, definitions, async () => {
              locked.resolve();
              await secondArrived.promise;
              return work();
            });
          } finally {
            firstFinished.resolve();
          }
        }
        // The fake lock polls synchronously. Yield only its contending caller
        // so the first RPC can finish on the same event loop.
        lockDuringContention = cache.get(lockKey);
        secondArrived.resolve();
        await firstFinished.promise;
        return execute.call(this, definitions, work);
      });
    const updates = vi.spyOn(sheetGateway, "update");
    try {
      const first = dispatch(
        rpc,
        {
          target: draft,
          input: {
            values: { [note.id]: "先行", [receipt.id]: [attachment.id] },
            rows: {},
          },
        },
        applicant.metadata,
      );
      await Promise.race([locked.promise, first]);
      const second = dispatch(
        rpc,
        {
          target: draft,
          input: { values: { [note.id]: "競合" }, rows: {} },
        },
        applicant.metadata,
      );
      const [winner, loser] = await Promise.allSettled([first, second]);
      expect(writes).toHaveBeenCalledTimes(2);
      expect(updates).toHaveBeenCalledTimes(1);
      expect(lockDuringContention).toEqual(expect.any(String));
      expect(cache.get(lockKey)).toBeNull();
      expect(winner).toMatchObject({ status: "fulfilled" });
      expect(loser).toMatchObject({
        status: "rejected",
        reason: expect.objectContaining({
          message: expect.stringContaining(
            rpc === "submitRequest" ? "REQUEST_NOT_DRAFT" : "STALE_REQUEST",
          ),
        }),
      });
      const result = await dispatch(
        "getRequest",
        { id: saved.id },
        applicant.metadata,
      );
      expect(result.input.values).toEqual({
        [note.id]: "先行",
        [receipt.id]: [attachment.id],
      });
      expect(result.attachments).toEqual([attachment]);
      expect(drive.trash).not.toHaveBeenCalled();
      if (rpc === "submitRequest") {
        expect(result.submission?.snapshot).toMatchObject({
          form: definition,
          route,
          evaluation: {
            steps: [
              {
                id: approvalStep.id,
                status: "ready",
                conditions: [{ value: "先行", matched: true }],
              },
            ],
          },
        });
      } else {
        expect(result.submission).toBeNull();
      }
    } finally {
      secondArrived.resolve();
      writes.mockRestore();
      updates.mockRestore();
    }
  },
);
