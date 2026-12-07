import type { Database } from "@survey-harness/db";

import type { Storage } from "../storage";

const PENDING_UPLOAD_MAX_AGE_MS = 24 * 60 * 60 * 1000;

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
 * 24 h, and attached files that belong to no PartialResponse, Response or TestResponse.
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

  return { partials: expired.length, files: expiredFiles.length + stale.length };
}
