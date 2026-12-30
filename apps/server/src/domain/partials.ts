import { createHash, randomBytes, randomUUID } from "node:crypto";

import type { Database } from "@coforms/db";
import {
  cleanSubmission,
  isCompatibleVersion,
  walkQuestions,
  type CleanSubmission,
  type Form,
  type SubmissionError,
} from "@coforms/engine";

import { publishWorkspace } from "../events";
import { loadVersionDocument } from "./responses";

type AnswersInput = Parameters<Database["response"]["create"]>[0]["data"]["answers"];

export const PARTIAL_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Serialized answers beyond this are refused on save and submit. */
export const MAX_ANSWERS_BYTES = 1024 * 1024;
const answersTooLarge = (answers: unknown) =>
  Buffer.byteLength(JSON.stringify(answers)) > MAX_ANSWERS_BYTES;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export type PartialFile = { fileId: string; questionId: string; filename: string; size: number };

export type LoadedPartial = {
  id: string;
  formId: string;
  versionId: string;
  slug: string;
  versionNumber: number;
  document: Form;
  answers: Record<string, unknown>;
  sectionId: string | null;
  memberUserId: string | null;
};

export type LoadPartialResult =
  | { ok: true; partial: LoadedPartial }
  | { ok: false; kind: "not_found" | "expired" };

/** Resolves a resume token to its PartialResponse and pinned Version document. */
export async function loadPartial(
  db: Pick<Database, "partialResponse">,
  token: string,
  now: Date = new Date(),
): Promise<LoadPartialResult> {
  const row = await db.partialResponse.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { version: true, form: { select: { slug: true } } },
  });
  if (!row) return { ok: false, kind: "not_found" };
  if (row.expiresAt <= now) return { ok: false, kind: "expired" };
  return {
    ok: true,
    partial: {
      id: row.id,
      formId: row.formId,
      versionId: row.versionId,
      slug: row.form.slug,
      versionNumber: row.version.number,
      document: loadVersionDocument(row.version.document),
      answers: (row.answers ?? {}) as Record<string, unknown>,
      sectionId: row.currentSectionId,
      memberUserId: row.memberUserId,
    },
  };
}

/**
 * {@link loadPartial} with the row locked until the transaction ends. Save, fork, submit and discard
 * all take this lock before anything else, so none of them reads answers another is changing. A
 * token replaced while waiting for the lock is `not_found`.
 */
async function lockPartial(
  tx: Pick<Database, "partialResponse" | "$queryRaw">,
  token: string,
  now: Date,
) {
  await tx.$queryRaw`SELECT "id" FROM "partialResponse" WHERE "tokenHash" = ${hashToken(token)} FOR UPDATE`;
  return loadPartial(tx, token, now);
}

/** What a resume sees of the pinned Version after {@link repinToLatest}. */
type Repinned = { versionNumber: number; document: Form; newerVersionNumber: number | null };

/**
 * The one step run whenever a PartialResponse is loaded for resume. Moves it to the Form's latest
 * Version when that is a Compatible Version of the pinned one, changing only `versionId`; when the
 * latest Version is newer but not compatible, the pin stays and its number is reported.
 */
async function repinToLatest(
  db: Database,
  partial: Pick<LoadedPartial, "id" | "formId" | "versionId" | "versionNumber" | "document">,
): Promise<Repinned> {
  const latest = await db.version.findFirst({
    where: { formId: partial.formId },
    orderBy: { number: "desc" },
  });
  const stay = { versionNumber: partial.versionNumber, document: partial.document };
  if (!latest || latest.id === partial.versionId) return { ...stay, newerVersionNumber: null };
  const latestDocument = loadVersionDocument(latest.document);
  if (!isCompatibleVersion(partial.document, latestDocument)) {
    return { ...stay, newerVersionNumber: latest.number };
  }
  // Guarded so concurrent resumes converge on the same Version.
  await db.partialResponse.updateMany({
    where: { id: partial.id, versionId: partial.versionId },
    data: { versionId: latest.id },
  });
  return { versionNumber: latest.number, document: latestDocument, newerVersionNumber: null };
}

/** Claim tokens stay valid for this long after submit. */
export const CLAIM_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * A signed-in Member's unexpired PartialResponse for the Form, for resuming on any device. Only
 * its hash is stored, so `token` is kept when it is already that PartialResponse's token and
 * replaced otherwise. Null when the Member has none.
 */
export async function resumeMemberPartial(
  db: Database,
  slug: string,
  member: { userId: string; token?: string },
  now: Date = new Date(),
) {
  const existing = await db.partialResponse.findFirst({
    where: { memberUserId: member.userId, form: { slug }, expiresAt: { gt: now } },
    orderBy: { updatedAt: "desc" },
    include: { version: true },
  });
  if (!existing) return null;
  const keep = member.token !== undefined && hashToken(member.token) === existing.tokenHash;
  const token = keep ? member.token! : randomBytes(32).toString("base64url");
  if (!keep) {
    await db.partialResponse.update({
      where: { id: existing.id },
      data: { tokenHash: hashToken(token) },
    });
  }
  const { versionNumber, document } = await repinToLatest(db, {
    id: existing.id,
    formId: existing.formId,
    versionId: existing.versionId,
    versionNumber: existing.version.number,
    document: loadVersionDocument(existing.version.document),
  });
  return {
    token,
    versionNumber,
    document,
    sectionId: existing.currentSectionId,
    answers: (existing.answers ?? {}) as Record<string, unknown>,
  };
}

/**
 * Starts a PartialResponse pinned to the latest Version, linked to the signed-in Member if any
 * (who instead resumes their existing one); null when the Form was never published.
 */
export async function createPartial(
  db: Database,
  slug: string,
  member?: { userId: string; token?: string },
  now: Date = new Date(),
) {
  const resumed = member && (await resumeMemberPartial(db, slug, member, now));
  if (resumed) return resumed;
  const version = await db.version.findFirst({
    where: { form: { slug } },
    orderBy: { number: "desc" },
  });
  if (!version) return null;
  const token = randomBytes(32).toString("base64url");
  await db.partialResponse.create({
    data: {
      formId: version.formId,
      versionId: version.id,
      tokenHash: hashToken(token),
      answers: {},
      memberUserId: member?.userId,
      expiresAt: new Date(now.getTime() + PARTIAL_TTL_MS),
    },
  });
  return {
    token,
    versionNumber: version.number,
    document: loadVersionDocument(version.document),
    sectionId: null,
    answers: {} as Record<string, unknown>,
  };
}

/**
 * Copies a PartialResponse (answers, current Section, attached files; same Version, new expiry) so a
 * respondent who arrived through a shared `?resume=` link continues on a token only they hold. A
 * Member opening their own gets `token` back and nothing is copied. The copied file rows have new
 * ids, which the copied answers use, and point at the same stored objects. A signed-in Member's copy
 * is linked to them unless they already have a PartialResponse of this Form: that one stays theirs.
 */
export async function forkPartial(
  db: Database,
  token: string,
  memberUserId?: string,
  now: Date = new Date(),
): Promise<{ ok: true; token: string } | { ok: false; kind: "not_found" | "expired" }> {
  const forked = randomBytes(32).toString("base64url");
  return db.$transaction(async (tx) => {
    const loaded = await lockPartial(tx, token, now);
    if (!loaded.ok) return loaded;
    const { partial: source } = loaded;
    const { id, formId, document } = source;
    if (memberUserId && source.memberUserId === memberUserId) return { ok: true, token } as const;
    // `deleteUpload` does not take the Partial response's lock. This holds off every delete of these
    // rows until the copy's rows exist: an object the cleanup job finds without a row can never
    // gain one.
    const files = await tx.$queryRaw<
      {
        id: string;
        questionId: string;
        filename: string;
        contentType: string;
        size: number;
        storageKey: string;
      }[]
    >`SELECT "id", "questionId", "filename", "contentType", "size", "storageKey" FROM "uploadedFile"
      WHERE "partialResponseId" = ${id} AND "status" = 'attached' FOR KEY SHARE`;

    const newIds = new Map(files.map((f) => [f.id, randomUUID()]));
    const answers = { ...source.answers };
    walkQuestions(document, (q) => {
      if (!Object.hasOwn(answers, q.id)) return;
      const value = answers[q.id];
      if (q.type === "file_upload") {
        const ids = Array.isArray(value)
          ? value.flatMap((old) => newIds.get(old as string) ?? [])
          : [];
        if (ids.length > 0) answers[q.id] = ids;
        else delete answers[q.id];
      } else if (
        q.type === "signature" &&
        typeof value === "string" &&
        !value.startsWith("data:")
      ) {
        const copy = newIds.get(value);
        if (copy) answers[q.id] = copy;
        else delete answers[q.id];
      }
    });

    const linked =
      memberUserId &&
      !(await tx.partialResponse.findFirst({
        where: { memberUserId, formId, expiresAt: { gt: now } },
        select: { id: true },
      }));
    await tx.partialResponse.create({
      data: {
        formId,
        versionId: source.versionId,
        tokenHash: hashToken(forked),
        answers: answers as unknown as AnswersInput,
        currentSectionId: source.sectionId,
        memberUserId: linked ? memberUserId : null,
        expiresAt: new Date(now.getTime() + PARTIAL_TTL_MS),
        uploadedFiles: {
          create: files.map((f) => ({ ...f, id: newIds.get(f.id)!, status: "attached" as const })),
        },
      },
    });
    return { ok: true, token: forked } as const;
  });
}

export type PartialView = {
  slug: string;
  versionNumber: number;
  /** The latest Version's number when it is newer and not a Compatible Version; else null. */
  newerVersionNumber: number | null;
  document: Form;
  answers: Record<string, unknown>;
  sectionId: string | null;
  files: PartialFile[];
};

export async function getPartial(
  db: Database,
  token: string,
  now?: Date,
): Promise<{ ok: true; view: PartialView } | { ok: false; kind: "not_found" | "expired" }> {
  const loaded = await loadPartial(db, token, now);
  if (!loaded.ok) return loaded;
  const { partial } = loaded;
  const { versionNumber, document, newerVersionNumber } = await repinToLatest(db, partial);
  const files = await db.uploadedFile.findMany({
    where: { partialResponseId: partial.id, status: "attached" },
    orderBy: { createdAt: "asc" },
    select: { id: true, questionId: true, filename: true, size: true },
  });
  return {
    ok: true,
    view: {
      slug: partial.slug,
      versionNumber,
      newerVersionNumber,
      document,
      answers: partial.answers,
      sectionId: partial.sectionId,
      files: files.map((f) => ({
        fileId: f.id,
        questionId: f.questionId,
        filename: f.filename,
        size: f.size,
      })),
    },
  };
}

/**
 * Discards a PartialResponse on request, whatever Version it is pinned to. Its file rows go with
 * it; stored objects no other row points at are left for the cleanup job.
 */
export async function discardPartial(
  db: Database,
  token: string,
  now: Date = new Date(),
): Promise<{ ok: true } | { ok: false; kind: "not_found" | "expired" }> {
  return db.$transaction(async (tx) => {
    const loaded = await lockPartial(tx, token, now);
    if (!loaded.ok) return loaded;
    // Deleting the PartialResponse also deletes its file rows.
    await tx.partialResponse.delete({ where: { id: loaded.partial.id } });
    return { ok: true } as const;
  });
}

/**
 * Merges `changes` into the saved answers and extends the expiry: each question named takes the new
 * value (`null` clears it), the others stay. Unknown questions are dropped, values not validated,
 * and the size limit is on the merged answers. `sectionId`, when given, is the Section the
 * respondent is on; it must be a Section of the pinned Version.
 */
export async function savePartial(
  db: Database,
  token: string,
  changes: Record<string, unknown>,
  sectionId?: string,
  now: Date = new Date(),
): Promise<
  { ok: true } | { ok: false; kind: "not_found" | "expired" | "too_large" | "bad_section" }
> {
  return db.$transaction(async (tx) => {
    const loaded = await lockPartial(tx, token, now);
    if (!loaded.ok) return loaded;
    const { partial } = loaded;
    if (sectionId !== undefined && !partial.document.sections.some((s) => s.id === sectionId)) {
      return { ok: false, kind: "bad_section" } as const;
    }
    const known = new Set<string>();
    walkQuestions(partial.document, (q) => known.add(q.id));
    const answers = { ...partial.answers };
    for (const [id, value] of Object.entries(changes)) {
      if (!known.has(id)) continue;
      if (value === null) delete answers[id];
      else answers[id] = value;
    }
    if (answersTooLarge(answers)) return { ok: false, kind: "too_large" } as const;
    await tx.partialResponse.update({
      where: { id: partial.id },
      data: {
        answers: answers as unknown as AnswersInput,
        ...(sectionId === undefined ? {} : { currentSectionId: sectionId }),
        expiresAt: new Date(now.getTime() + PARTIAL_TTL_MS),
      },
    });
    return { ok: true } as const;
  });
}

export type SubmitPartialResult =
  | { ok: true; responseId: string; claimToken: string; claimExpiresAt: Date }
  | { ok: false; kind: "not_found" | "expired" | "too_large" }
  | { ok: false; kind: "invalid"; errors: SubmissionError[] };

/** The refusal of a submission as one list of per-question messages (the wire format of 422 replies). */
export function submissionErrors(
  refused: Extract<CleanSubmission, { ok: false }>,
): SubmissionError[] {
  return [
    ...refused.missing.map((questionId) => ({
      questionId,
      message: "This question is required",
      code: "required" as const,
    })),
    ...refused.invalid,
  ];
}

/**
 * Validates the saved answers against the pinned Version and stores the cleaned result as a
 * Response. File answers must be files attached to this PartialResponse for that question; those
 * files move to the Response and the other rows are deleted with the PartialResponse.
 */
export async function submitPartial(
  db: Database,
  token: string,
  /** The signed-in Member submitting, linked unless the partial already belongs to one. */
  memberUserId?: string,
  now: Date = new Date(),
): Promise<SubmitPartialResult> {
  let formId = "";
  const result = await db.$transaction(async (tx): Promise<SubmitPartialResult> => {
    const loaded = await lockPartial(tx, token, now);
    if (!loaded.ok) return loaded;
    const { partial } = loaded;
    formId = partial.formId;

    if (answersTooLarge(partial.answers)) return { ok: false, kind: "too_large" };
    const cleaned = cleanSubmission(partial.document, partial.answers);
    if (!cleaned.ok) return { ok: false, kind: "invalid", errors: submissionErrors(cleaned) };

    const files = await tx.uploadedFile.findMany({
      where: { partialResponseId: partial.id },
      select: { id: true, questionId: true, status: true },
    });
    const attachedTo = new Map(
      files.filter((f) => f.status === "attached").map((f) => [f.id, f.questionId]),
    );
    const errors: SubmissionError[] = [];
    const used = new Set<string>();
    walkQuestions(partial.document, (q) => {
      if (q.type !== "file_upload") return;
      const value = cleaned.answers[q.id];
      if (!Array.isArray(value)) return;
      for (const id of value as string[]) {
        if (attachedTo.get(id) === q.id) used.add(id);
        else
          errors.push({
            questionId: q.id,
            message: "An uploaded file is missing. Upload it again",
            code: "invalid",
          });
      }
    });
    if (errors.length > 0) return { ok: false, kind: "invalid", errors };

    const claimToken = randomBytes(32).toString("base64url");
    const claimExpiresAt = new Date(now.getTime() + CLAIM_TTL_MS);
    const response = await tx.response.create({
      data: {
        formId: partial.formId,
        versionId: partial.versionId,
        // AnswerValue is JSON-serialisable; Prisma's input type cannot see through the record.
        answers: cleaned.answers as unknown as AnswersInput,
        memberUserId: partial.memberUserId ?? memberUserId,
        claimTokenHash: hashToken(claimToken),
        claimExpiresAt,
      },
      select: { id: true },
    });
    await tx.uploadedFile.updateMany({
      where: { id: { in: [...used] }, partialResponseId: partial.id },
      data: { responseId: response.id, partialResponseId: null },
    });
    // Deleting the PartialResponse also deletes its remaining (unused or pending) file rows.
    await tx.partialResponse.delete({ where: { id: partial.id } });
    return { ok: true, responseId: response.id, claimToken, claimExpiresAt };
  });
  if (!result.ok) return result;
  const form = await db.form.findUnique({
    where: { id: formId },
    select: { workspaceId: true },
  });
  if (form) publishWorkspace(form.workspaceId, { type: "response_submitted", formId });
  return result;
}
