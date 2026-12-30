import { randomUUID } from "node:crypto";

import type { Database } from "@coforms/db";
import { walkQuestions, type Form, type Question } from "@coforms/engine";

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

export const OCTET_STREAM = "application/octet-stream";
/** How long a presigned PUT stays valid; replays after it are refused by the store. */
export const UPLOAD_URL_TTL_SECONDS = 60;
/** A pending upload only holds a maxFiles slot this long. */
export const PENDING_SLOT_TTL_MS = 5 * 60 * 1000;

/** Types a browser would render or execute from our origin: markup (HTML, XML, SVG) and scripts. */
const ACTIVE_MIME = /\+xml$|^(text|application)\/(x?html|xml|(x-)?javascript|ecmascript)$/;

const baseMime = (contentType: string) => contentType.split(";")[0]!.trim().toLowerCase();

/**
 * Decides whether the file is allowed and which Content-Type it is stored with. `image/png` matches
 * the declared MIME type and `image/*` a MIME prefix, but never active content such as
 * `image/svg+xml`. `.pdf` matches the file name only, so the declared type is untrusted and the
 * object is stored as `application/octet-stream`.
 */
export function resolveUploadType(
  allowed: readonly string[],
  filename: string,
  contentType: string,
): string | null {
  const name = filename.toLowerCase();
  const mime = baseMime(contentType);
  const mimeOk =
    !ACTIVE_MIME.test(mime) &&
    allowed.some((raw) => {
      const t = raw.toLowerCase();
      if (t.startsWith(".")) return false;
      return t.endsWith("/*") ? mime.startsWith(t.slice(0, -1)) : mime === t;
    });
  if (mimeOk) return mime;
  const extOk = allowed.some((raw) => raw.startsWith(".") && name.endsWith(raw.toLowerCase()));
  return extOk ? OCTET_STREAM : null;
}

type Refused = {
  ok: false;
  kind: "invalid";
  message: string;
  /** Lets the respondent's page say why in the Form's language. */
  code?: "type" | "size" | "count" | "empty";
};

export type RequestUploadResult =
  | { ok: true; fileId: string; uploadUrl: string; contentType: string }
  | { ok: false; kind: "not_found" | "expired" }
  | Refused;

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
  const storedType = resolveUploadType(q.allowedTypes, input.filename, input.contentType);
  if (!storedType) {
    return {
      ok: false,
      kind: "invalid",
      code: "type",
      message: `This file type is not allowed. Allowed: ${q.allowedTypes.join(", ")}`,
    };
  }
  if (!Number.isInteger(input.size) || input.size <= 0) {
    return { ok: false, kind: "invalid", code: "empty", message: "The file is empty" };
  }
  if (input.size > q.maxSizeMb * MB) {
    const message = `The file is larger than ${q.maxSizeMb} MB`;
    return { ok: false, kind: "invalid", code: "size", message };
  }
  // Pending uploads hold a slot too, so repeated requests cannot pile up objects past maxFiles.
  const taken = await db.uploadedFile.count({
    where: {
      partialResponseId: partial.id,
      questionId: q.id,
      OR: [
        { status: "attached" },
        { status: "pending", createdAt: { gt: new Date(Date.now() - PENDING_SLOT_TTL_MS) } },
      ],
    },
  });
  if (taken >= q.maxFiles) {
    const message = `Upload at most ${q.maxFiles} file(s)`;
    return { ok: false, kind: "invalid", code: "count", message };
  }

  const fileId = randomUUID();
  const storageKey = `uploads/${partial.formId}/${fileId}`;
  await db.uploadedFile.create({
    data: {
      id: fileId,
      storageKey,
      filename: input.filename,
      contentType: storedType,
      size: input.size,
      questionId: q.id,
      partialResponseId: partial.id,
    },
  });
  return {
    ok: true,
    fileId,
    contentType: storedType,
    uploadUrl: storage.presignPut(storageKey, storedType, UPLOAD_URL_TTL_SECONDS),
  };
}

export type CompleteUploadResult =
  | { ok: true; fileId: string; filename: string; size: number }
  | { ok: false; kind: "not_found" | "expired" }
  | Refused;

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

  const reject = async (message: string, code?: Refused["code"]): Promise<CompleteUploadResult> => {
    await storage.delete(file.storageKey);
    await db.uploadedFile.deleteMany({ where: { id: file.id } });
    return { ok: false, kind: "invalid", message, code };
  };

  const stored = await storage.stat(file.storageKey);
  if (stored === null) return { ok: false, kind: "invalid", message: "The upload did not arrive" };
  const actual = stored.size;
  // The PUT's Content-Type header is not part of the signature; refuse a body stored as anything
  // other than the type we issued the URL for.
  if (baseMime(stored.type) !== file.contentType) {
    return reject("The uploaded file does not match its declared type", "type");
  }
  const q = findFileQuestion(partial.document, file.questionId);
  if (!q || actual > q.maxSizeMb * MB) {
    return reject(`The file is larger than ${q?.maxSizeMb} MB`, "size");
  }
  if (actual !== file.size) return reject("The uploaded file does not match its declared size");

  // Completions of one PartialResponse queue on its row, so no two can both take the last place.
  const outcome = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "partialResponse" WHERE "id" = ${partial.id} FOR UPDATE`;
    const others = await tx.uploadedFile.count({
      where: {
        partialResponseId: partial.id,
        questionId: q.id,
        status: "attached",
        id: { not: file.id },
      },
    });
    if (others >= q.maxFiles) return "full";
    const { count } = await tx.uploadedFile.updateMany({
      where: { id: file.id, partialResponseId: partial.id },
      data: { status: "attached" },
    });
    return count === 0 ? "gone" : "attached";
  });
  if (outcome === "full") return reject(`Upload at most ${q.maxFiles} file(s)`, "count");
  if (outcome === "gone") return { ok: false, kind: "not_found" };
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
