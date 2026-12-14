import type { Database } from "@coforms/db";

import { imageKey } from "../domain/branding";
import type { Storage } from "../storage";

const PENDING_UPLOAD_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** An object younger than this may belong to an upload whose row is still being created. */
const ORPHAN_OBJECT_MIN_AGE_MS = 60 * 60 * 1000;
const UPLOAD_PREFIX = "uploads/";
const IMAGE_PREFIX = imageKey("");

export type CleanupResult = { partials: number; files: number };

/** Deletes the stored objects, then the rows, so a failed run is retried on the next one. */
async function deleteFiles(
  db: Database,
  storage: Storage,
  files: { id: string; storageKey: string }[],
) {
  await Promise.all(files.map((f) => storage.delete(f.storageKey)));
  await db.uploadedFile.deleteMany({ where: { id: { in: files.map((f) => f.id) } } });
}

/**
 * Housekeeping: expired PartialResponses with their files, uploads that never completed within
 * 24 h, attached files that belong to no PartialResponse, Response or TestResponse, and objects
 * under `uploads/` with no UploadedFile row older than 1 h (a replayed or abandoned presigned PUT).
 * CIMD OAuth clients with no consent or refresh token are dropped after 24 h.
 * Image files are kept while the Draft, any Revision or any Version lists them in `images`.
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
  const expired = await db.partialResponse.findMany({
    where: { expiresAt: { lte: now } },
    select: { id: true, uploadedFiles: { select: { id: true, storageKey: true } } },
  });
  const expiredFiles = expired.flatMap((p) => p.uploadedFiles);
  await deleteFiles(db, storage, expiredFiles);
  await db.partialResponse.deleteMany({ where: { id: { in: expired.map((p) => p.id) } } });

  const stale = await db.uploadedFile.findMany({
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
    select: { id: true, storageKey: true },
  });
  await deleteFiles(db, storage, stale);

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

  return {
    partials: expired.length,
    files: expiredFiles.length + stale.length + orphans + images,
  };
}
