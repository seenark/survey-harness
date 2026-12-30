import { beforeEach, describe, expect, test } from "bun:test";

import { runCleanup } from "./jobs/cleanup";
import { setupForm } from "./public-test-support";
import { db, storage } from "./services";
import { auth } from "./services";
import { createSignedInUser, issueMcpAccessToken, resetDb } from "./test-support";
import { createApp } from "./app";
import { ENV } from "./env.server";

beforeEach(() => resetDb(db));

const DAY = 86_400_000;

async function seedFile(
  formId: string,
  name: string,
  data: Record<string, unknown>,
): Promise<string> {
  const key = `uploads/${formId}/${name}`;
  await storage.write(key, new TextEncoder().encode(name), "text/plain");
  await db.uploadedFile.create({
    data: {
      storageKey: key,
      filename: `${name}.txt`,
      contentType: "text/plain",
      size: name.length,
      questionId: "q_name",
      ...data,
    } as never,
  });
  return key;
}

describe("runCleanup", () => {
  test("removes expired partials, stale pending uploads and orphans; keeps live files", async () => {
    const s = await setupForm([{ id: "q_name", type: "text", title: "Name", required: true }]);
    await s.publishForm();
    const live = await s.startPartial();
    const dead = await s.startPartial();
    const version = await db.version.findFirstOrThrow({ where: { formId: s.form.id } });
    const livePartial = await db.partialResponse.findFirstOrThrow({
      where: { tokenHash: { not: "" } },
      orderBy: { updatedAt: "asc" },
    });
    const deadPartial = await db.partialResponse.findFirstOrThrow({
      orderBy: { updatedAt: "desc" },
    });
    await db.partialResponse.update({
      where: { id: deadPartial.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const response = await db.response.create({
      data: { formId: s.form.id, versionId: version.id, answers: {} },
    });

    const keys = {
      liveAttached: await seedFile(s.form.id, "live-attached", {
        status: "attached",
        partialResponseId: livePartial.id,
      }),
      livePendingFresh: await seedFile(s.form.id, "live-pending", {
        status: "pending",
        partialResponseId: livePartial.id,
      }),
      pendingStale: await seedFile(s.form.id, "pending-stale", {
        status: "pending",
        partialResponseId: livePartial.id,
        createdAt: new Date(Date.now() - 2 * DAY),
      }),
      ofExpired: await seedFile(s.form.id, "of-expired", {
        status: "attached",
        partialResponseId: deadPartial.id,
      }),
      orphan: await seedFile(s.form.id, "orphan", { status: "attached" }),
      onResponse: await seedFile(s.form.id, "on-response", {
        status: "attached",
        responseId: response.id,
      }),
    };

    const run = () => runCleanup({ db, storage, now: new Date(Date.now() + 2 * 3_600_000) });
    await run();

    const exists = async (k: string) => (await storage.size(k)) !== null;
    expect(await exists(keys.liveAttached)).toBe(true);
    expect(await exists(keys.livePendingFresh)).toBe(true);
    expect(await exists(keys.onResponse)).toBe(true);
    expect(await exists(keys.pendingStale)).toBe(false);
    expect(await exists(keys.ofExpired)).toBe(false);
    expect(await exists(keys.orphan)).toBe(false);
    expect(await db.uploadedFile.count()).toBe(3);
    expect(await db.partialResponse.count()).toBe(1);
    expect((await s.load(live.token)).status).toBe(200);
    expect((await s.load(dead.token)).status).toBe(404);

    // Idempotent.
    await run();
    expect(await db.uploadedFile.count()).toBe(3);
    expect(await db.partialResponse.count()).toBe(1);
  });

  test("removes old objects without a row, keeps old ones with a row and fresh strays", async () => {
    const s = await setupForm([{ id: "q_name", type: "text", title: "Name", required: true }]);
    const enc = (x: string) => new TextEncoder().encode(x);
    const kept = await seedFile(s.form.id, "has-row", { status: "attached", responseId: null });
    await db.uploadedFile.updateMany({ data: { status: "pending", partialResponseId: null } });
    const stray = `uploads/${s.form.id}/replayed`;
    await storage.write(stray, enc("stray"), "text/plain");
    await storage.write(`logos/orphan-image`, enc("logo"), "text/plain");

    // Fresh: within the grace hour nothing is touched.
    await runCleanup({ db, storage, now: new Date() });
    expect(await storage.size(stray)).not.toBeNull();

    await db.uploadedFile.updateMany({ data: { createdAt: new Date() } });
    await runCleanup({ db, storage, now: new Date(Date.now() + 2 * 3_600_000) });
    expect(await storage.size(stray)).toBeNull();
    expect(await storage.size(kept)).not.toBeNull();
    expect(await storage.size("logos/orphan-image")).toBeNull();
  });

  test("drops CIMD clients nobody consented to after 24 h; keeps consented and fresh ones", async () => {
    const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
    const app = createApp({ db, auth, storage, baseUrl });
    const ada = await createSignedInUser(auth, { name: "Ada", email: "ada@example.com" });
    const { clientId: consented } = await issueMcpAccessToken(app, db, {
      cookie: ada.cookie,
      clientName: "Claude",
      baseUrl,
    });
    const stray = (clientId: string, createdAt: Date) =>
      db.oauthClient.create({
        data: { id: crypto.randomUUID(), clientId, name: clientId, redirectUris: [], createdAt },
      });
    await stray("old-stray", new Date(Date.now() - 2 * DAY));
    await stray("fresh-stray", new Date());
    await db.oauthClient.update({
      where: { clientId: consented },
      data: { createdAt: new Date(Date.now() - 2 * DAY) },
    });

    await runCleanup({ db, storage, now: new Date() });
    const left = (await db.oauthClient.findMany({ select: { clientId: true } })).map(
      (c) => c.clientId,
    );
    expect(left.sort()).toEqual([consented, "fresh-stray"].sort());
  });
});
