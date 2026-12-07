import { randomUUID } from "node:crypto";

import type { Database } from "@survey-harness/db";
import { walkQuestions, type Form, type Question } from "@survey-harness/engine";

import type { Storage } from "../storage";
import { loadPartial } from "./partials";

type FileUploadQuestion = Extract<Question, { type: "file_upload" }>;

const MB = 1024 * 1024;

function findFileQuestion(form: Form, questionId: string): FileUploadQuestion | null {
  const found: FileUploadQuestion[] = [];
  walkQuestions(form, (q) => {
    if (q.id === questionId && q.type === "file_upload") found.push(q);
  });
  return found[0] ?? null;
}

/** `.pdf` matches the file name's extension, `image/*` a MIME prefix, `image/png` a MIME type. */
function isAllowedType(allowed: readonly string[], filename: string, contentType: string): boolean {
  const name = filename.toLowerCase();
  const mime = contentType.toLowerCase();
  return allowed.some((raw) => {
    const t = raw.toLowerCase();
    if (t.startsWith(".")) return name.endsWith(t);
    if (t.endsWith("/*")) return mime.startsWith(t.slice(0, -1));
    return mime === t;
  });
}

export type RequestUploadResult =
  | { ok: true; fileId: string; uploadUrl: string }
  | { ok: false; kind: "not_found" | "expired" }
  | { ok: false; kind: "invalid"; message: string };

/** Registers a pending upload after checking the question's type, size and count limits. */
export async function requestUpload(
  db: Database,
  storage: Storage,
  token: string,
  input: { questionId: string; filename: string; contentType: string; size: number },
): Promise<RequestUploadResult> {
  const loaded = await loadPartial(db, token);
  if (!loaded.ok) return loaded;
  const { partial } = loaded;

  const q = findFileQuestion(partial.document, input.questionId);
  if (!q) return { ok: false, kind: "invalid", message: "This question does not accept files" };
  if (!isAllowedType(q.allowedTypes, input.filename, input.contentType)) {
    return {
      ok: false,
      kind: "invalid",
      message: `This file type is not allowed. Allowed: ${q.allowedTypes.join(", ")}`,
    };
  }
  if (!Number.isInteger(input.size) || input.size <= 0) {
    return { ok: false, kind: "invalid", message: "The file is empty" };
  }
  if (input.size > q.maxSizeMb * MB) {
    return { ok: false, kind: "invalid", message: `The file is larger than ${q.maxSizeMb} MB` };
  }
  const attached = await db.uploadedFile.count({
    where: { partialResponseId: partial.id, questionId: q.id, status: "attached" },
  });
  if (attached >= q.maxFiles) {
    return { ok: false, kind: "invalid", message: `Upload at most ${q.maxFiles} file(s)` };
  }

  const fileId = randomUUID();
  const storageKey = `uploads/${partial.formId}/${fileId}`;
  await db.uploadedFile.create({
    data: {
      id: fileId,
      storageKey,
      filename: input.filename,
      contentType: input.contentType,
      size: input.size,
      questionId: q.id,
      partialResponseId: partial.id,
    },
  });
  return { ok: true, fileId, uploadUrl: storage.presignPut(storageKey, input.contentType) };
}

export type CompleteUploadResult =
  | { ok: true; fileId: string; filename: string; size: number }
  | { ok: false; kind: "not_found" | "expired" }
  | { ok: false; kind: "invalid"; message: string };

/** Confirms the browser's PUT arrived with the declared size, then attaches the file. */
export async function completeUpload(
  db: Database,
  storage: Storage,
  token: string,
  fileId: string,
): Promise<CompleteUploadResult> {
  const loaded = await loadPartial(db, token);
  if (!loaded.ok) return loaded;
  const { partial } = loaded;
  const file = await db.uploadedFile.findFirst({
    where: { id: fileId, partialResponseId: partial.id },
  });
  if (!file) return { ok: false, kind: "not_found" };
  if (file.status === "attached") {
    return { ok: true, fileId: file.id, filename: file.filename, size: file.size };
  }

  const reject = async (message: string): Promise<CompleteUploadResult> => {
    await storage.delete(file.storageKey);
    await db.uploadedFile.delete({ where: { id: file.id } });
    return { ok: false, kind: "invalid", message };
  };

  const actual = await storage.size(file.storageKey);
  if (actual === null) return { ok: false, kind: "invalid", message: "The upload did not arrive" };
  const q = findFileQuestion(partial.document, file.questionId);
  if (!q || actual > q.maxSizeMb * MB) return reject(`The file is larger than ${q?.maxSizeMb} MB`);
  if (actual !== file.size) return reject("The uploaded file does not match its declared size");
  const attached = await db.uploadedFile.count({
    where: { partialResponseId: partial.id, questionId: q.id, status: "attached" },
  });
  if (attached >= q.maxFiles) return reject(`Upload at most ${q.maxFiles} file(s)`);

  await db.uploadedFile.update({ where: { id: file.id }, data: { status: "attached" } });
  return { ok: true, fileId: file.id, filename: file.filename, size: file.size };
}

/** Removes a file (pending or attached) from the PartialResponse, including its stored object. */
export async function deleteUpload(
  db: Database,
  storage: Storage,
  token: string,
  fileId: string,
): Promise<{ ok: true } | { ok: false; kind: "not_found" | "expired" }> {
  const loaded = await loadPartial(db, token);
  if (!loaded.ok) return loaded;
  const file = await db.uploadedFile.findFirst({
    where: { id: fileId, partialResponseId: loaded.partial.id },
  });
  if (!file) return { ok: false, kind: "not_found" };
  await storage.delete(file.storageKey);
  await db.uploadedFile.deleteMany({ where: { id: file.id } });
  return { ok: true };
}
