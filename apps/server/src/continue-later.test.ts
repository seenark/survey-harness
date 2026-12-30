import { beforeEach, describe, expect, test } from "bun:test";

import { runCleanup } from "./jobs/cleanup";
import { baseUrl, setupForm } from "./public-test-support";
import { auth, db, storage } from "./services";
import { createSignedInUser, resetDb } from "./test-support";

beforeEach(() => resetDb(db));

const QUESTIONS = [
  { id: "q_name", type: "text", title: "Name", required: true },
  {
    id: "q_doc",
    type: "file_upload",
    title: "Documents",
    allowedTypes: ["text/plain"],
    maxSizeMb: 1,
    maxFiles: 2,
  },
];

type View = {
  answers: { q_name?: string; q_doc?: string[] };
  sectionId: string | null;
  files: { fileId: string; questionId: string; filename: string; size: number }[];
};

/** A published Form and a Partial response holding one uploaded file and its current Section. */
async function ready() {
  const s = await setupForm(QUESTIONS);
  await s.publishForm();
  const { token } = await s.startPartial();
  const requested = await s.requestUpload(token, {
    questionId: "q_doc",
    filename: "cv.txt",
    contentType: "text/plain",
    size: 3,
  });
  const { fileId, uploadUrl, contentType } = (await requested.json()) as {
    fileId: string;
    uploadUrl: string;
    contentType: string;
  };
  await fetch(uploadUrl, { method: "PUT", headers: { "content-type": contentType }, body: "abc" });
  expect((await s.completeUpload(token, fileId)).status).toBe(200);
  await s.req(`/api/public/partials/${token}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ answers: { q_name: "Ada", q_doc: [fileId] }, sectionId: "s_main" }),
  });
  const key = (await db.uploadedFile.findUniqueOrThrow({ where: { id: fileId } })).storageKey;
  const fork = async (from: string, cookie?: string) => {
    const res = await s.req(
      `/api/public/partials/${from}/fork`,
      { method: "POST", headers: { origin: baseUrl } },
      cookie,
    );
    expect(res.status).toBe(200);
    return ((await res.json()) as { token: string }).token;
  };
  const view = async (of: string) => (await (await s.load(of)).json()) as View;
  /** The cleanup job, late enough for every object to be old. */
  const cleanup = () => runCleanup({ db, storage, now: new Date(Date.now() + 2 * 3_600_000) });
  return { ...s, token, fileId, key, fork, view, cleanup };
}

describe("a copy made from a continue-later link", () => {
  test("has the answers, Section and files of the original under its own file ids", async () => {
    const s = await ready();
    const copy = await s.view(await s.fork(s.token));
    const [file] = copy.files;
    expect(copy.files).toHaveLength(1);
    expect(file!.fileId).not.toBe(s.fileId);
    expect(file).toMatchObject({ questionId: "q_doc", filename: "cv.txt", size: 3 });
    expect(copy.answers).toEqual({ q_name: "Ada", q_doc: [file!.fileId] });
    expect(copy.sectionId).toBe("s_main");
  });

  for (const first of ["original", "copy"] as const) {
    test(`deleting the file in the ${first} leaves the other's readable and accepted`, async () => {
      const s = await ready();
      const forked = await s.fork(s.token);
      const [deleting, keeping] = first === "original" ? [s.token, forked] : [forked, s.token];
      const fileOf = async (of: string) => (await s.view(of)).files[0]!.fileId;

      expect((await s.deleteUpload(deleting, await fileOf(deleting))).status).toBe(200);
      await s.cleanup();
      expect(await storage.size(s.key)).toBe(3);
      expect((await s.submit(keeping)).status).toBe(201);
      await s.cleanup();
      expect(await storage.size(s.key)).toBe(3);
    });

    test(`submitting the ${first} first leaves the other accepted`, async () => {
      const s = await ready();
      const forked = await s.fork(s.token);
      const order = first === "original" ? [s.token, forked] : [forked, s.token];
      for (const token of order) {
        expect((await s.submit(token)).status).toBe(201);
        await s.cleanup();
      }
      expect(await storage.size(s.key)).toBe(3);
    });
  }

  test("the object goes only after discard and expiry removed every record", async () => {
    const s = await ready();
    const forked = await s.fork(s.token);
    await s.req(`/api/public/partials/${s.token}`, { method: "DELETE" });
    await s.cleanup();
    expect(await storage.size(s.key)).toBe(3);
    expect((await s.view(forked)).files).toHaveLength(1);

    await db.partialResponse.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await s.cleanup();
    expect(await db.uploadedFile.count()).toBe(0);
    expect(await storage.size(s.key)).toBeNull();
  });

  test("a Member gets no copy of their own, and keeps at most one linked Partial response", async () => {
    const s = await ready();
    const bo = await createSignedInUser(auth, { name: "Bo", email: "bo@member.test" });
    const linked = () => db.partialResponse.count({ where: { memberUserId: bo.user.id } });

    const mine = await s.fork(s.token, bo.cookie);
    expect(await linked()).toBe(1);

    const count = await db.partialResponse.count();
    expect(await s.fork(mine, bo.cookie)).toBe(mine);
    expect(await db.partialResponse.count()).toBe(count);

    expect(await s.fork(s.token, bo.cookie)).not.toBe(mine);
    expect(await linked()).toBe(1);
    expect((await s.view(mine)).answers.q_name).toBe("Ada");
  });
});
