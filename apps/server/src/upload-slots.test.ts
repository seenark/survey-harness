import { beforeEach, describe, expect, test } from "bun:test";

import { setupForm } from "./public-test-support";
import { db } from "./services";
import { resetDb } from "./test-support";

beforeEach(() => resetDb(db));

async function ready() {
  const s = await setupForm([
    {
      id: "q_doc",
      type: "file_upload",
      title: "Document",
      allowedTypes: ["application/pdf"],
      maxSizeMb: 1,
      maxFiles: 1,
    },
  ]);
  await s.publishForm();
  const { token } = await s.startPartial();
  const ask = (input: { contentType?: string; size?: number } = {}) =>
    s.requestUpload(token, {
      questionId: "q_doc",
      filename: "a.pdf",
      contentType: "application/pdf",
      size: 3,
      ...input,
    });
  /** Request a slot and PUT the body, leaving the completion to the caller. */
  const sent = async () => {
    const res = await ask();
    expect(res.status).toBe(200);
    const { fileId, uploadUrl } = (await res.json()) as { fileId: string; uploadUrl: string };
    const put = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "content-type": "application/pdf" },
      body: "abc",
    });
    expect(put.ok).toBe(true);
    return fileId;
  };
  const complete = (fileId: string) => s.completeUpload(token, fileId);
  return { ask, sent, complete };
}

/** Moves a pending upload's slot into the past. */
const age = (fileId: string, minutes: number) =>
  db.uploadedFile.update({
    where: { id: fileId },
    data: { createdAt: new Date(Date.now() - minutes * 60_000) },
  });

const attached = () => db.uploadedFile.count({ where: { status: "attached" } });

describe("upload slots", () => {
  test("a pending upload older than 5 minutes no longer takes a slot", async () => {
    const s = await ready();
    const first = await s.sent();
    await age(first, 4);
    expect((await s.ask()).status).toBe(422);
    await age(first, 6);
    expect((await s.ask()).status).toBe(200);
  });

  test("a late completion cannot exceed the limit", async () => {
    const s = await ready();
    const late = await s.sent();
    await age(late, 6);
    const next = await s.sent();
    expect((await s.complete(next)).status).toBe(200);

    const res = await s.complete(late);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "count" });
    expect(await attached()).toBe(1);
  });

  test("parallel completions cannot exceed the limit", async () => {
    const s = await ready();
    const first = await s.sent();
    await age(first, 6);
    const second = await s.sent();

    const results = await Promise.all([s.complete(first), s.complete(second)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
    expect(await attached()).toBe(1);
  });

  test("a refused request names its reason", async () => {
    const s = await ready();
    const refused = async (input: { contentType?: string; size?: number }) =>
      (await s.ask(input)).json();

    expect(await refused({ contentType: "image/gif" })).toMatchObject({ code: "type" });
    expect(await refused({ size: 1024 * 1024 + 1 })).toMatchObject({ code: "size" });
    await s.sent();
    expect(await refused({})).toMatchObject({ code: "count" });
  });
});
