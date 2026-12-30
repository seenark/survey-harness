import { beforeEach, describe, expect, test } from "bun:test";

import { hashToken } from "./domain/partials";
import { auth, db } from "./services";
import { baseUrl, setupForm } from "./public-test-support";
import { createSignedInUser, resetDb } from "./test-support";

beforeEach(() => resetDb(db));

const QUESTIONS = [
  { id: "q_name", type: "text", title: "Name", required: true },
  { id: "q_note", type: "text", title: "Note" },
];

describe("resume", () => {
  test("a saved partial comes back by token with its answers and pinned Version", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const started = await s.startPartial();
    expect(started.versionNumber).toBe(1);
    expect(started.document.title).toBe("Survey");

    const saved = await s.save(started.token, { q_name: "Ada", q_unknown: "dropped" });
    expect(saved.status).toBe(200);

    const res = await s.load(started.token);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      slug: string;
      versionNumber: number;
      answers: Record<string, unknown>;
      files: unknown[];
    };
    expect(body.slug).toBe(s.form.slug);
    expect(body.versionNumber).toBe(1);
    expect(body.answers).toEqual({ q_name: "Ada" });
    expect(body.files).toEqual([]);
  });

  test("only a hash of the token is stored", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    const row = await db.partialResponse.findFirstOrThrow();
    expect(row.tokenHash).not.toBe(token);
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(token.length).toBeGreaterThanOrEqual(43);
  });

  test("a save merges into the saved answers, and null clears one", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    const answers = async () =>
      ((await (await s.load(token)).json()) as { answers: unknown }).answers;

    await s.save(token, { q_name: "Ada" });
    await s.save(token, { q_note: "hi" });
    expect(await answers()).toEqual({ q_name: "Ada", q_note: "hi" });
    await s.save(token, { q_name: null });
    expect(await answers()).toEqual({ q_note: "hi" });
  });

  test("the size limit is on the merged answers", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    const half = "x".repeat(600 * 1024);
    expect((await s.save(token, { q_name: half })).status).toBe(200);
    expect((await s.save(token, { q_note: half })).status).toBe(413);
  });

  /** Holds the row as a writer does, starts `request` behind it, then applies `data`. */
  async function behindWriter(
    request: () => Promise<Response>,
    data: { answers?: object; tokenHash?: string },
  ) {
    let pending!: Promise<Response>;
    await db.$transaction(async (tx) => {
      const row = await tx.partialResponse.findFirstOrThrow();
      await tx.$queryRaw`SELECT "id" FROM "partialResponse" WHERE "id" = ${row.id} FOR UPDATE`;
      pending = request();
      await Bun.sleep(200);
      await tx.partialResponse.update({ where: { id: row.id }, data });
    });
    return pending;
  }

  test("a save waits for the one before it and keeps its answers", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    const res = await behindWriter(() => s.save(token, { q_note: "second" }), {
      answers: { q_name: "first" },
    });
    expect(res.status).toBe(200);
    expect((await db.partialResponse.findFirstOrThrow()).answers).toEqual({
      q_name: "first",
      q_note: "second",
    });
  });

  test("a save whose token is replaced while it waits writes nothing", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    const res = await behindWriter(() => s.save(token, { q_name: "stale" }), {
      tokenHash: "0".repeat(64),
    });
    expect(res.status).toBe(404);
    expect((await db.partialResponse.findFirstOrThrow()).answers).toEqual({});
  });

  test("a copy and a submit wait for the save in flight", async () => {
    for (const action of ["fork", "submit"] as const) {
      const s = await setupForm(QUESTIONS);
      await s.publishForm();
      const { token } = await s.startPartial();
      await s.save(token, { q_name: "old" });
      const res = await behindWriter(
        () => s.req(`/api/public/partials/${token}/${action}`, { method: "POST" }),
        { answers: { q_name: "new" } },
      );
      expect(res.ok).toBe(true);
      const stored =
        action === "submit"
          ? await db.response.findFirstOrThrow()
          : await db.partialResponse.findFirstOrThrow({
              where: { tokenHash: { not: hashToken(token) } },
            });
      expect(stored.answers).toEqual({ q_name: "new" });
      await resetDb(db);
    }
  });

  test("unknown token is 404", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    expect((await s.load("nope")).status).toBe(404);
    expect((await s.save("nope", {})).status).toBe(404);
    expect((await s.submit("nope")).status).toBe(404);
  });

  test("a partial stays on its Version after a newer one is published", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    await s.add({ id: "q_extra", type: "text", title: "Extra", required: true });
    await s.publishForm();

    const body = (await (await s.load(token)).json()) as { versionNumber: number };
    expect(body.versionNumber).toBe(1);
    await s.save(token, { q_name: "Ada" });
    expect((await s.submit(token)).status).toBe(201);

    const fresh = await s.startPartial();
    expect(fresh.versionNumber).toBe(2);
  });

  test("saving extends the expiry to 30 days from now", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    await db.partialResponse.updateMany({ data: { expiresAt: new Date(Date.now() + 60_000) } });
    await s.save(token, { q_name: "Ada" });
    const row = await db.partialResponse.findFirstOrThrow();
    const days = (row.expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
  });

  test("an expired partial is 410 for load, save and submit", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    await s.save(token, { q_name: "Ada" });
    await db.partialResponse.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await s.load(token)).status).toBe(410);
    expect((await s.save(token, { q_name: "B" })).status).toBe(410);
    expect((await s.submit(token)).status).toBe(410);
    expect(await db.response.count()).toBe(0);
  });

  test("submit stores cleaned answers, deletes the partial, and the token stops working", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    await s.save(token, { q_name: "Ada", q_note: "" });
    const res = await s.submit(token);
    expect(res.status).toBe(201);
    const { responseId } = (await res.json()) as { responseId: string };
    const stored = await db.response.findUniqueOrThrow({ where: { id: responseId } });
    expect(stored.answers).toEqual({ q_name: "Ada" });
    expect(await db.partialResponse.count()).toBe(0);
    expect((await s.load(token)).status).toBe(404);
    expect((await s.submit(token)).status).toBe(404);
  });

  test("submit with missing required answers is 422 and keeps the partial", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    const res = await s.submit(token);
    expect(res.status).toBe(422);
    const { errors } = (await res.json()) as { errors: { questionId: string }[] };
    expect(errors.map((e) => e.questionId)).toContain("q_name");
    expect((await s.load(token)).status).toBe(200);
    expect(await db.response.count()).toBe(0);
  });

  test("oversized answers are 413 on save and submit", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    expect((await s.save(token, { q_name: "x".repeat(1100 * 1024) })).status).toBe(413);
    expect((await s.load(token).then((r) => r.json())) as { answers: object }).toMatchObject({
      answers: {},
    });
    await db.partialResponse.updateMany({ data: { answers: { q_name: "x".repeat(1100 * 1024) } } });
    expect((await s.submit(token)).status).toBe(413);
    expect(await db.response.count()).toBe(0);
  });

  test("fork copies answers to a new token pinned to the same Version, independent of the old one", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    await s.save(token, { q_name: "Ada" });
    await s.add({ id: "q_extra", type: "text", title: "Extra" });
    await s.publishForm();

    const res = await s.req(`/api/public/partials/${token}/fork`, { method: "POST" });
    expect(res.status).toBe(200);
    const { token: forked } = (await res.json()) as { token: string };
    expect(forked).not.toBe(token);

    const view = (await (await s.load(forked)).json()) as {
      answers: Record<string, unknown>;
      versionNumber: number;
    };
    expect(view.answers).toEqual({ q_name: "Ada" });
    expect(view.versionNumber).toBe(1);

    await s.save(token, { q_name: "Mallory" });
    const after = (await (await s.load(forked)).json()) as { answers: Record<string, unknown> };
    expect(after.answers).toEqual({ q_name: "Ada" });

    expect((await s.req(`/api/public/partials/nope/fork`, { method: "POST" })).status).toBe(404);
  });

  test("discard is 204, deletes the partial and its files, and the token stops working", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    await s.save(token, { q_name: "Ada" });
    const discard = (t: string) => s.req(`/api/public/partials/${t}`, { method: "DELETE" });
    expect((await discard(token)).status).toBe(204);
    expect(await db.partialResponse.count()).toBe(0);
    expect(await db.uploadedFile.count()).toBe(0);
    expect((await s.load(token)).status).toBe(404);
    expect((await discard(token)).status).toBe(404);
    expect((await discard("nope")).status).toBe(404);
  });

  test("discarding an expired partial is 410 and keeps it", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    await db.partialResponse.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await s.req(`/api/public/partials/${token}`, { method: "DELETE" });
    expect(res.status).toBe(410);
    expect(await db.partialResponse.count()).toBe(1);
  });

  test("a Member who discards starts fresh: new token, empty answers, only that partial listed", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const ada = await createSignedInUser(auth, { name: "Ada", email: "ada@member.test" });
    const headers = { "content-type": "application/json", origin: baseUrl };
    const start = async () =>
      (await (
        await s.req(
          `/api/public/forms/${s.form.slug}/partials`,
          { method: "POST", headers },
          ada.cookie,
        )
      ).json()) as { token: string; answers: Record<string, unknown> };

    const first = await start();
    await s.save(first.token, { q_name: "Ada" });
    const res = await s.req(
      `/api/public/partials/${first.token}`,
      { method: "DELETE", headers: { origin: baseUrl } },
      ada.cookie,
    );
    expect(res.status).toBe(204);

    const fresh = await start();
    expect(fresh.token).not.toBe(first.token);
    expect(fresh.answers).toEqual({});
    expect((await s.load(first.token)).status).toBe(404);

    const list = (await (await s.req("/api/me/partials", {}, ada.cookie)).json()) as unknown[];
    expect(list).toHaveLength(1);
    expect(await db.partialResponse.count()).toBe(1);
  });
});
