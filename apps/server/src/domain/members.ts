import type { Database } from "@coforms/db";
import { publicImageUrl, stripRichText, type Form } from "@coforms/engine";

import { hashToken } from "./partials";
import { loadVersionDocument } from "./responses";

/** Plain title and public logo URL of a pinned Version document. */
function cardOf(document: Form) {
  const logoFile = document.logo
    ? document.images?.find((i) => i.id === document.logo!.image)?.fileId
    : undefined;
  return {
    formTitle: stripRichText(document.title),
    logoUrl: logoFile ? publicImageUrl(logoFile) : null,
  };
}

/**
 * Links the Response behind a claim token to the Member, once. An expired, used or wrong token
 * is the same refusal.
 */
export async function claimResponse(
  db: Database,
  userId: string,
  token: string,
  now: Date = new Date(),
): Promise<{ responseId: string } | null> {
  const response = await db.response.findFirst({
    where: {
      claimTokenHash: hashToken(token),
      claimExpiresAt: { gt: now },
      memberUserId: null,
    },
    select: { id: true },
  });
  if (!response) return null;
  const { count } = await db.response.updateMany({
    where: { id: response.id, memberUserId: null },
    data: { memberUserId: userId, claimTokenHash: null, claimExpiresAt: null },
  });
  return count === 1 ? { responseId: response.id } : null;
}

/** The Member's linked Responses, newest first. */
export async function listMemberResponses(
  db: Database,
  userId: string,
  { offset, limit }: { offset: number; limit: number },
) {
  const where = { memberUserId: userId };
  const [total, rows] = await Promise.all([
    db.response.count({ where }),
    db.response.findMany({
      where,
      orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      skip: offset,
      take: limit,
      select: {
        id: true,
        submittedAt: true,
        form: { select: { slug: true } },
        version: { select: { number: true, document: true } },
      },
    }),
  ]);
  return {
    total,
    items: rows.map((r) => ({
      id: r.id,
      slug: r.form.slug,
      versionNumber: r.version.number,
      submittedAt: r.submittedAt,
      ...cardOf(loadVersionDocument(r.version.document)),
    })),
  };
}

/** The Member's unsent PartialResponses, most recently touched first. */
export async function listMemberPartials(db: Database, userId: string, now: Date = new Date()) {
  const rows = await db.partialResponse.findMany({
    where: { memberUserId: userId, expiresAt: { gt: now } },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      updatedAt: true,
      form: { select: { slug: true } },
      version: { select: { number: true, document: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    slug: r.form.slug,
    versionNumber: r.version.number,
    updatedAt: r.updatedAt,
    ...cardOf(loadVersionDocument(r.version.document)),
  }));
}

/** One of the Member's Responses with its pinned Version document, or null when it is not theirs. */
export async function getMemberResponse(db: Database, userId: string, responseId: string) {
  const r = await db.response.findFirst({
    where: { id: responseId, memberUserId: userId },
    select: {
      id: true,
      submittedAt: true,
      answers: true,
      form: { select: { slug: true } },
      version: { select: { number: true, document: true } },
      uploadedFiles: {
        select: { id: true, questionId: true, filename: true, size: true, contentType: true },
      },
    },
  });
  if (!r) return null;
  const document = loadVersionDocument(r.version.document);
  return {
    id: r.id,
    slug: r.form.slug,
    versionNumber: r.version.number,
    submittedAt: r.submittedAt,
    ...cardOf(document),
    document,
    answers: (r.answers ?? {}) as Record<string, unknown>,
    files: r.uploadedFiles.map((f) => ({
      fileId: f.id,
      questionId: f.questionId,
      filename: f.filename,
      size: f.size,
      contentType: f.contentType,
      url: `/api/me/files/${f.id}`,
    })),
  };
}

/** Storage key and filename of a file on one of the Member's Responses, or null. */
export const getMemberFile = (db: Database, userId: string, fileId: string) =>
  db.uploadedFile.findFirst({
    where: { id: fileId, response: { memberUserId: userId } },
    select: { storageKey: true, filename: true },
  });
