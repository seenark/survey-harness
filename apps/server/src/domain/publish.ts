import type { Database } from "@survey-harness/db";

import type { Storage } from "../storage";

import { publish, publishWorkspace } from "../events";
import type { Actor } from "./forms";
import { recordActivity } from "./activity";
import { getDraftStatus, type Blocker } from "./status";

/** JSON with sorted object keys, so documents round-tripped through jsonb compare equal. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export type RequestPublishResult =
  | { ok: true; pendingId: string; blockers: Blocker[]; publishable: boolean }
  | { ok: false; kind: "not_found" };

/** Records that the AI asked to publish. Never publishes; the admin confirms on the preview page. */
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
 * Admin confirmation: re-checks the publish gate, then in one transaction snapshots the Draft as
 * Version n+1, confirms pending requests and discards the Form's try-mode TestResponses.
 * Publishing an unchanged Draft is a no-op that returns the current Version.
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

  const status = await getDraftStatus(db, formId);
  if (!status) return { ok: false, kind: "not_found" };
  if (!status.publishable) return { ok: false, kind: "blocked", blockers: status.blockers };

  const result = await db.$transaction(async (tx) => {
    // Serialises concurrent publishes of the same Form.
    const rows = await tx.$queryRaw<{ document: unknown }[]>`
      SELECT "document" FROM "draft" WHERE "formId" = ${formId} FOR UPDATE`;
    if (rows.length === 0) return null;
    const draftDocument = rows[0]!.document;

    const latest = await tx.version.findFirst({ where: { formId }, orderBy: { number: "desc" } });
    if (latest && stableStringify(latest.document) === stableStringify(draftDocument)) {
      return { version: latest.number, created: false, storageKeys: [] as string[] };
    }
    const number = (latest?.number ?? 0) + 1;
    const lastRevision = await tx.revision.aggregate({ where: { formId }, _max: { number: true } });
    await tx.version.create({
      data: {
        formId,
        number,
        document: draftDocument as object,
        revisionNumber: lastRevision._max.number ?? 0,
      },
    });
    await tx.pendingPublish.updateMany({
      where: { formId, status: "pending" },
      data: { status: "confirmed" },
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
    return { version: number, created: true, storageKeys: files.map((f) => f.storageKey) };
  });
  if (!result) return { ok: false, kind: "not_found" };
  if (result.created) {
    // Objects go after the commit; a failed delete leaves nothing referencing them.
    await Promise.all(result.storageKeys.map((key) => storage.delete(key)));
    publish(formId, { type: "publish_changed", status: "confirmed", version: result.version });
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
        select: { number: true, publishedAt: true, revisionNumber: true },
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
  const latest = await db.revision.aggregate({
    where: { formId: input.formId },
    _max: { number: true },
  });
  const live = form.versions[0] ?? null;
  return {
    pending: form.pendingPublishes[0] ?? null,
    versions: form.versions.map((v) => ({ number: v.number, publishedAt: v.publishedAt })),
    liveVersion: live?.number ?? null,
    draftDiffers: live === null || (latest._max.number ?? 0) !== live.revisionNumber,
    publicUrl: `${input.baseUrl}/f/${form.slug}`,
  };
}
