import type { Database } from "@coforms/db";

import type { Storage } from "../storage";

import { publish, publishWorkspace } from "../events";
import { recordActivity } from "./activity";
import { draftSummaries, type Actor } from "./forms";
import { getDraftStatus, type Blocker } from "./status";

export type RequestPublishResult =
  | { ok: true; pendingId: string; blockers: Blocker[]; publishable: boolean }
  | { ok: false; kind: "not_found" };

/** Records that the AI asked to publish. Never publishes; the admin confirms on the Form's page. */
export async function requestPublish(
  db: Database,
  input: { workspaceId: string; formId: string; actor: Actor },
): Promise<RequestPublishResult> {
  const { workspaceId, formId, actor } = input;
  const owned = await db.form.findFirst({
    where: { id: formId, workspaceId },
    select: { id: true },
  });
  if (!owned) return { ok: false, kind: "not_found" };

  const existing = await db.pendingPublish.findFirst({
    where: { formId, status: "pending" },
    orderBy: { createdAt: "desc" },
  });
  const pending =
    existing ??
    (await db.pendingPublish.create({ data: { formId, requestedByLabel: actor.label } }));
  if (!existing) {
    await recordActivity(db, formId, "publish_requested");
    publish(formId, { type: "publish_changed", status: "pending" });
  }
  const status = await getDraftStatus(db, formId);
  return {
    ok: true,
    pendingId: pending.id,
    blockers: status?.blockers ?? [],
    publishable: status?.publishable ?? false,
  };
}

export type ConfirmPublishResult =
  | { ok: true; version: number; created: boolean }
  | { ok: false; kind: "not_found" }
  | { ok: false; kind: "blocked"; blockers: Blocker[] };

/**
 * Admin confirmation, in one transaction: locks the Draft row, checks the publish gate on it,
 * snapshots it as Version n+1, confirms pending requests and discards the Form's try-mode
 * TestResponses. Publishing a Draft equal to the live Version creates nothing, confirms pending
 * requests and returns the current Version.
 */
export async function confirmPublish(
  db: Database,
  storage: Storage,
  input: { workspaceId: string; formId: string },
): Promise<ConfirmPublishResult> {
  const { workspaceId, formId } = input;
  const owned = await db.form.findFirst({
    where: { id: formId, workspaceId },
    select: { id: true },
  });
  if (!owned) return { ok: false, kind: "not_found" };

  const result = await db.$transaction(async (tx) => {
    // Same lock as every Draft write, so what the gate reads is what gets published.
    const rows = await tx.$queryRaw<{ document: unknown }[]>`
      SELECT "document" FROM "draft" WHERE "formId" = ${formId} FOR UPDATE`;
    if (rows.length === 0) return { ok: false, kind: "not_found" } as const;
    const status = (await getDraftStatus(tx, formId))!;
    if (!status.publishable) {
      return { ok: false, kind: "blocked", blockers: status.blockers } as const;
    }

    const latest = await tx.version.findFirst({
      where: { formId },
      orderBy: { number: "desc" },
      select: { number: true },
    });
    const { count } = await tx.pendingPublish.updateMany({
      where: { formId, status: "pending" },
      data: { status: "confirmed" },
    });
    const settled = count > 0;
    if (!(await draftSummaries(tx, [formId])).get(formId)!.draftDiffers) {
      const storageKeys: string[] = [];
      return { ok: true, version: latest!.number, created: false, settled, storageKeys } as const;
    }
    const number = (latest?.number ?? 0) + 1;
    const lastRevision = await tx.revision.aggregate({ where: { formId }, _max: { number: true } });
    await tx.version.create({
      data: {
        formId,
        number,
        document: rows[0]!.document as object,
        revisionNumber: lastRevision._max.number ?? 0,
      },
    });
    const files = await tx.uploadedFile.findMany({
      where: { testResponse: { formId } },
      select: { storageKey: true },
    });
    await tx.uploadedFile.deleteMany({ where: { testResponse: { formId } } });
    await tx.testResponse.deleteMany({ where: { formId } });
    await tx.activityEntry.create({
      data: { formId, kind: "published", params: { version: number } },
    });
    const storageKeys = files.map((f) => f.storageKey);
    return { ok: true, version: number, created: true, settled, storageKeys } as const;
  });
  if (!result.ok) return result;
  // Objects go after the commit; a failed delete leaves nothing referencing them.
  await Promise.all(result.storageKeys.map((key) => storage.delete(key)));
  if (result.created || result.settled) {
    publish(formId, { type: "publish_changed", status: "confirmed", version: result.version });
  }
  if (result.created) {
    publishWorkspace(workspaceId, { type: "published", formId });
    publish(formId, { type: "activity", kind: "published", params: { version: result.version } });
  }
  return { ok: true, version: result.version, created: result.created };
}

/** Cancels the pending publish request(s); true when something was pending. */
export async function cancelPublish(
  db: Database,
  input: { workspaceId: string; formId: string },
): Promise<{ ok: true } | { ok: false; kind: "not_found" }> {
  const { workspaceId, formId } = input;
  const owned = await db.form.findFirst({
    where: { id: formId, workspaceId },
    select: { id: true },
  });
  if (!owned) return { ok: false, kind: "not_found" };
  const { count } = await db.pendingPublish.updateMany({
    where: { formId, status: "pending" },
    data: { status: "cancelled" },
  });
  if (count > 0) {
    await recordActivity(db, formId, "publish_cancelled");
    publish(formId, { type: "publish_changed", status: "cancelled" });
  }
  return { ok: true };
}

export async function getPublication(
  db: Database,
  input: { workspaceId: string; formId: string; baseUrl: string },
) {
  const form = await db.form.findFirst({
    where: { id: input.formId, workspaceId: input.workspaceId },
    select: {
      slug: true,
      versions: {
        orderBy: { number: "desc" },
        select: { number: true, publishedAt: true },
      },
      pendingPublishes: {
        where: { status: "pending" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, requestedByLabel: true, createdAt: true },
      },
    },
  });
  if (!form) return null;
  const summary = (await draftSummaries(db, [input.formId])).get(input.formId)!;
  const live = form.versions[0] ?? null;
  return {
    pending: form.pendingPublishes[0] ?? null,
    versions: form.versions.map((v) => ({ number: v.number, publishedAt: v.publishedAt })),
    liveVersion: live?.number ?? null,
    draftDiffers: summary.draftDiffers,
    publicUrl: `${input.baseUrl}/f/${form.slug}`,
  };
}
