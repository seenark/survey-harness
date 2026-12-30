import type { Database } from "@coforms/db";

import { imageKey } from "../domain/branding";
import type { Storage } from "../storage";

const PENDING_UPLOAD_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** An object younger than this may belong to an upload whose row is still being created. */
const ORPHAN_OBJECT_MIN_AGE_MS = 60 * 60 * 1000;
const UPLOAD_PREFIX = "uploads/";
const IMAGE_PREFIX = imageKey("");

export type CleanupResult = { partials: number; files: number };

/**
 * Housekeeping: expired PartialResponses with their file rows, rows of uploads that never completed
 * within 24 h or of attached files that belong to no PartialResponse, Response or TestResponse, and
 * objects under `uploads/` older than 1 h that no row points at. This is the only place that deletes
 * an attached file's object, since copies of a Partial response share it.
 * CIMD OAuth clients with no consent or refresh token are dropped after 24 h.
 * Image files are kept while the Draft, any Revision or any Version lists them in `images`.
 * `files` counts the objects deleted.
 */
export async function runCleanup({
  db,
  storage,
  now = new Date(),
}: {
  db: Database;
  storage: Storage;
  now?: Date;
}): Promise<CleanupResult> {
  const { count: partials } = await db.partialResponse.deleteMany({
    where: { expiresAt: { lte: now } },
  });
  await db.uploadedFile.deleteMany({
    where: {
      OR: [
        {
          status: "pending",
          createdAt: { lt: new Date(now.getTime() - PENDING_UPLOAD_MAX_AGE_MS) },
        },
        {
          status: "attached",
          partialResponseId: null,
          responseId: null,
          testResponseId: null,
        },
      ],
    },
  });

  const cutoff = now.getTime() - ORPHAN_OBJECT_MIN_AGE_MS;
  const old = (await storage.list(UPLOAD_PREFIX)).filter((o) => o.lastModified.getTime() < cutoff);
  let orphans = 0;
  for (let i = 0; i < old.length; i += 1000) {
    const batch = old.slice(i, i + 1000);
    const known = new Set(
      (
        await db.uploadedFile.findMany({
          where: { storageKey: { in: batch.map((o) => o.key) } },
          select: { storageKey: true },
        })
      ).map((f) => f.storageKey),
    );
    // Safe to delete after the query: rows are only copied from rows, so none can appear now.
    const gone = batch.filter((o) => !known.has(o.key));
    await Promise.all(gone.map((o) => storage.delete(o.key)));
    orphans += gone.length;
  }

  const oldImages = (await storage.list(IMAGE_PREFIX)).filter(
    (o) => o.lastModified.getTime() < cutoff,
  );
  let images = 0;
  if (oldImages.length > 0) {
    const referenced = new Set(
      (
        await db.$queryRaw<{ fileId: string }[]>`
          SELECT DISTINCT i ->> 'fileId' AS "fileId" FROM (
            SELECT "document" FROM "draft"
            UNION ALL SELECT "document" FROM "revision"
            UNION ALL SELECT "document" FROM "version"
          ) d, jsonb_array_elements(COALESCE(d."document" -> 'images', '[]'::jsonb)) i`
      ).map((r) => imageKey(r.fileId)),
    );
    const gone = oldImages.filter((o) => !referenced.has(o.key));
    await Promise.all(gone.map((o) => storage.delete(o.key)));
    images = gone.length;
  }

  // Anonymous /oauth2/authorize calls persist a CIMD client row before login; drop the ones nobody
  // ever consented to or got a refresh token for.
  await db.oauthClient.deleteMany({
    where: {
      userId: null,
      createdAt: { lt: new Date(now.getTime() - PENDING_UPLOAD_MAX_AGE_MS) },
      oauthconsents: { none: {} },
      oauthrefreshtokens: { none: {} },
    },
  });

  return { partials, files: orphans + images };
}
