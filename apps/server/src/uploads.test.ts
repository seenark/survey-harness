import { beforeEach, describe, expect, test } from "bun:test";

import { runCleanup } from "./jobs/cleanup";
import { db, storage } from "./services";
import { setupForm } from "./public-test-support";
import { resetDb } from "./test-support";

/** The cleanup job, late enough for every object to be old. */
const cleanup = () => runCleanup({ db, storage, now: new Date(Date.now() + 2 * 3_600_000) });

beforeEach(() => resetDb(db));

const QUESTIONS = [
  { id: "q_name", type: "text", title: "Name", required: true },
  {
    id: "q_doc",
    type: "file_upload",
    title: "Documents",
    allowedTypes: ["application/pdf", ".png", "text/*"],
    maxSizeMb: 1,
    maxFiles: 2,
  },
];

async function ready() {
  const s = await setupForm(QUESTIONS);
  await s.publishForm();
  const { token } = await s.startPartial();
  return { ...s, token };
}

type Requested = { fileId: string; uploadUrl: string; contentType: string };

async function putObject(url: string, contentType: string, body: string) {
  const res = await fetch(url, { method: "PUT", headers: { "content-type": contentType }, body });
  expect(res.ok).toBe(true);
}

/** Request, PUT to the presigned URL, complete. */
async function uploadFile(
  s: Awaited<ReturnType<typeof ready>>,
  filename: string,
  contentType: string,
  body: string,
) {
  const res = await s.requestUpload(s.token, {
    questionId: "q_doc",
    filename,
    contentType,
    size: body.length,
  });
  expect(res.status).toBe(200);
  const requested = (await res.json()) as Requested;
  await putObject(requested.uploadUrl, requested.contentType, body);
  const done = await s.completeUpload(s.token, requested.fileId);
  return { requested, done };
}

describe("upload requests", () => {
  test("rejects a wrong type, an oversized file, a non-upload question and an empty file", async () => {
    const s = await ready();
    const base = {
      questionId: "q_doc",
      filename: "a.pdf",
      contentType: "application/pdf",
      size: 10,
    };
    expect(
      (await s.requestUpload(s.token, { ...base, contentType: "image/gif", filename: "a.gif" }))
        .status,
    ).toBe(422);
    expect((await s.requestUpload(s.token, { ...base, size: 1024 * 1024 + 1 })).status).toBe(422);
    expect((await s.requestUpload(s.token, { ...base, questionId: "q_name" })).status).toBe(422);
    expect((await s.requestUpload(s.token, { ...base, questionId: "q_missing" })).status).toBe(422);
    expect((await s.requestUpload(s.token, { ...base, size: 0 })).status).toBe(422);
    expect(await db.uploadedFile.count()).toBe(0);
  });

  test("accepts MIME type, MIME wildcard and extension matches", async () => {
    const s = await ready();
    const ok = async (filename: string, contentType: string) => {
      // A fresh partial each time: pending uploads hold maxFiles slots.
      const { token } = await s.startPartial();
      return s.requestUpload(token, { questionId: "q_doc", filename, contentType, size: 5 });
    };
    expect((await ok("a.pdf", "application/pdf")).status).toBe(200);
    expect((await ok("A.PNG", "application/octet-stream")).status).toBe(200);
    expect((await ok("a.txt", "text/plain")).status).toBe(200);
  });

  test("rejects a request past maxFiles, counting attached files", async () => {
    const s = await ready();
    expect((await uploadFile(s, "a.pdf", "application/pdf", "one")).done.status).toBe(200);
    expect((await uploadFile(s, "b.pdf", "application/pdf", "two")).done.status).toBe(200);
    const third = await s.requestUpload(s.token, {
      questionId: "q_doc",
      filename: "c.pdf",
      contentType: "application/pdf",
      size: 3,
    });
    expect(third.status).toBe(422);
  });

  test("pending uploads count toward maxFiles", async () => {
    const s = await ready();
    const ask = (filename: string) =>
      s.requestUpload(s.token, {
        questionId: "q_doc",
        filename,
        contentType: "application/pdf",
        size: 3,
      });
    expect((await ask("a.pdf")).status).toBe(200);
    expect((await ask("b.pdf")).status).toBe(200);
    expect((await ask("c.pdf")).status).toBe(422);
    expect(await db.uploadedFile.count()).toBe(2);
  });

  test("active content never keeps its declared type", async () => {
    const s = await setupForm([
      {
        id: "q_img",
        type: "file_upload",
        title: "Images",
        allowedTypes: ["image/*"],
        maxSizeMb: 1,
        maxFiles: 5,
      },
      {
        id: "q_pdf",
        type: "file_upload",
        title: "Pdf",
        allowedTypes: [".pdf"],
        maxSizeMb: 1,
        maxFiles: 5,
      },
    ]);
    await s.publishForm();
    const { token } = await s.startPartial();
    const ask = (questionId: string, filename: string, contentType: string) =>
      s.requestUpload(token, { questionId, filename, contentType, size: 5 });

    expect((await ask("q_img", "x.svg", "image/svg+xml")).status).toBe(422);
    expect((await ask("q_img", "x.xml", "application/xhtml+xml")).status).toBe(422);
    const png = await ask("q_img", "x.png", "image/png");
    expect(png.status).toBe(200);
    expect(((await png.json()) as Requested).contentType).toBe("image/png");

    const html = await ask("q_pdf", "x.pdf", "text/html");
    expect(html.status).toBe(200);
    const body = (await html.json()) as Requested;
    expect(body.contentType).toBe("application/octet-stream");
    expect(new URL(body.uploadUrl).searchParams.get("response-content-type")).toBe(
      "application/octet-stream",
    );
    expect(new URL(body.uploadUrl).searchParams.get("X-Amz-Expires")).toBe("60");
    const row = await db.uploadedFile.findUniqueOrThrow({ where: { id: body.fileId } });
    expect(row.contentType).toBe("application/octet-stream");
  });

  test("a body stored under another Content-Type than issued is rejected on complete", async () => {
    const s = await ready();
    const res = await s.requestUpload(s.token, {
      questionId: "q_doc",
      filename: "a.png",
      contentType: "text/html",
      size: 4,
    });
    const { fileId, uploadUrl } = (await res.json()) as Requested;
    await putObject(uploadUrl, "text/html", "<b/>");
    expect((await s.completeUpload(s.token, fileId)).status).toBe(422);
    expect(await storage.size(`uploads/${s.form.id}/${fileId}`)).toBeNull();
  });

  test("unknown or expired tokens cannot request uploads", async () => {
    const s = await ready();
    const body = {
      questionId: "q_doc",
      filename: "a.pdf",
      contentType: "application/pdf",
      size: 3,
    };
    expect((await s.requestUpload("nope", body)).status).toBe(404);
    await db.partialResponse.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await s.requestUpload(s.token, body)).status).toBe(410);
  });
});

describe("upload flow", () => {
  test("presigned PUT, complete, survives resume, and moves to the Response on submit", async () => {
    const s = await ready();
    const { requested, done } = await uploadFile(s, "cv.pdf", "application/pdf", "pdf-bytes");
    expect(done.status).toBe(200);
    expect(await done.json()).toEqual({ fileId: requested.fileId, filename: "cv.pdf", size: 9 });

    const row = await db.uploadedFile.findUniqueOrThrow({ where: { id: requested.fileId } });
    expect(row.status).toBe("attached");
    expect(row.storageKey).toBe(`uploads/${s.form.id}/${requested.fileId}`);
    expect(await storage.size(row.storageKey)).toBe(9);

    await s.save(s.token, { q_name: "Ada", q_doc: [requested.fileId] });
    const resumed = (await (await s.load(s.token)).json()) as {
      answers: Record<string, unknown>;
      files: { fileId: string; questionId: string; filename: string; size: number }[];
    };
    expect(resumed.answers.q_doc).toEqual([requested.fileId]);
    expect(resumed.files).toEqual([
      { fileId: requested.fileId, questionId: "q_doc", filename: "cv.pdf", size: 9 },
    ]);

    const res = await s.submit(s.token);
    expect(res.status).toBe(201);
    const { responseId } = (await res.json()) as { responseId: string };
    const stored = await db.response.findUniqueOrThrow({ where: { id: responseId } });
    expect(stored.answers).toEqual({ q_name: "Ada", q_doc: [requested.fileId] });
    const moved = await db.uploadedFile.findUniqueOrThrow({ where: { id: requested.fileId } });
    expect(moved.responseId).toBe(responseId);
    expect(moved.partialResponseId).toBeNull();
    expect(await storage.size(row.storageKey)).toBe(9);
  });

  test("complete without a PUT is rejected and the file stays pending", async () => {
    const s = await ready();
    const res = await s.requestUpload(s.token, {
      questionId: "q_doc",
      filename: "a.pdf",
      contentType: "application/pdf",
      size: 4,
    });
    const { fileId } = (await res.json()) as Requested;
    expect((await s.completeUpload(s.token, fileId)).status).toBe(422);
    const row = await db.uploadedFile.findUniqueOrThrow({ where: { id: fileId } });
    expect(row.status).toBe("pending");
  });

  test("a body that differs from the declared size is rejected and its object deleted", async () => {
    const s = await ready();
    const res = await s.requestUpload(s.token, {
      questionId: "q_doc",
      filename: "a.pdf",
      contentType: "application/pdf",
      size: 4,
    });
    const { fileId, uploadUrl } = (await res.json()) as Requested;
    await putObject(uploadUrl, "application/pdf", "much longer than declared");
    const key = `uploads/${s.form.id}/${fileId}`;
    expect(await storage.size(key)).not.toBeNull();
    expect((await s.completeUpload(s.token, fileId)).status).toBe(422);
    expect(await storage.size(key)).toBeNull();
    expect(await db.uploadedFile.count()).toBe(0);
  });

  test("submit rejects file ids that are not attached to this partial for that question", async () => {
    const s = await ready();
    const other = await s.startPartial();
    const mine = await uploadFile(s, "a.pdf", "application/pdf", "abc");
    expect(mine.done.status).toBe(200);

    await s.save(other.token, { q_name: "Bob", q_doc: [mine.requested.fileId] });
    const stolen = await s.submit(other.token);
    expect(stolen.status).toBe(422);
    expect(
      ((await stolen.json()) as { errors: { questionId: string }[] }).errors[0]?.questionId,
    ).toBe("q_doc");

    await s.save(other.token, { q_name: "Bob", q_doc: ["does-not-exist"] });
    expect((await s.submit(other.token)).status).toBe(422);
    expect(await db.response.count()).toBe(0);
  });

  test("deleting an upload removes the row; the cleanup job removes the object", async () => {
    const s = await ready();
    const { requested } = await uploadFile(s, "a.pdf", "application/pdf", "abc");
    const key = `uploads/${s.form.id}/${requested.fileId}`;
    expect((await s.deleteUpload(s.token, requested.fileId)).status).toBe(200);
    await cleanup();
    expect(await storage.size(key)).toBeNull();
    expect(await db.uploadedFile.count()).toBe(0);
    expect((await s.deleteUpload(s.token, requested.fileId)).status).toBe(404);
  });

  test("files not used by the submitted answers are deleted with the partial", async () => {
    const s = await ready();
    const { requested } = await uploadFile(s, "a.pdf", "application/pdf", "abc");
    const key = `uploads/${s.form.id}/${requested.fileId}`;
    await s.save(s.token, { q_name: "Ada" });
    expect((await s.submit(s.token)).status).toBe(201);
    await cleanup();
    expect(await storage.size(key)).toBeNull();
    expect(await db.uploadedFile.count()).toBe(0);
  });

  test("publishing discards try-mode files, and the cleanup job removes their objects", async () => {
    const s = await ready();
    const test = await db.testResponse.create({ data: { formId: s.form.id, answers: {} } });
    const key = `uploads/${s.form.id}/try-file`;
    await storage.write(key, new TextEncoder().encode("x"), "text/plain");
    await db.uploadedFile.create({
      data: {
        storageKey: key,
        filename: "x.txt",
        contentType: "text/plain",
        size: 1,
        questionId: "q_doc",
        status: "attached",
        testResponseId: test.id,
      },
    });
    await s.add({ id: "q_more", type: "text", title: "More" });
    await s.publishForm();
    await cleanup();
    expect(await storage.size(key)).toBeNull();
    expect(await db.uploadedFile.count()).toBe(0);
  });
});
