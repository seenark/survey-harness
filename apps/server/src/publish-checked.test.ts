import { beforeEach, describe, expect, test } from "bun:test";

import { applyDraftOperations } from "./domain/forms";
import { deleteTestCase, upsertTestCase } from "./domain/test-cases";
import { mcpClient } from "./mcp/test-client";
import { app, baseUrl, setupForm } from "./public-test-support";
import { db } from "./services";
import { issueMcpAccessToken, resetDb } from "./test-support";

beforeEach(() => resetDb(db));

async function setup() {
  const s = await setupForm([{ id: "q_name", type: "text", title: "Name" }]);
  const formId = s.form.id;
  const post = () =>
    s.req(
      `/api/forms/${formId}/publish`,
      { method: "POST", headers: { origin: baseUrl } },
      s.cookie,
    );
  const get = async (path: string) =>
    (await (await s.req(path, undefined, s.cookie)).json()) as {
      draftDiffers: boolean;
      pending: unknown;
      forms: { title: string; draftDiffers: boolean }[];
    };
  const edit = async (ops: unknown[]) => {
    const r = await applyDraftOperations(db, {
      workspaceId: s.workspace.id,
      formId,
      ops: ops as never,
      actor: { kind: "admin", label: "test" },
    });
    expect(r.ok).toBe(true);
  };
  return { ...s, formId, post, get, edit };
}

/** Resolves once some statement in this database is waiting for a lock. */
async function lockWaiter() {
  for (;;) {
    const [row] = await db.$queryRaw<{ waiting: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'
      ) AS "waiting"`;
    if (row!.waiting) return;
    // Another connection's lock wait has no signal to await, so poll the database for it.
    await Bun.sleep(10);
  }
}

describe("what goes live is what was checked", () => {
  test("an error committed while publish waits for the Draft refuses the publish", async () => {
    const s = await setup();
    const { response } = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "formId" FROM "draft" WHERE "formId" = ${s.formId} FOR UPDATE`;
      // Wrapped so that the transaction does not wait for the request it is blocking.
      const request = { response: s.post() };
      await lockWaiter();
      const draft = await tx.draft.findUniqueOrThrow({ where: { formId: s.formId } });
      const document = draft.document as { sections: { items: object[] }[] };
      document.sections[0]!.items.push({
        id: "q_bad",
        type: "text",
        title: "Bad",
        show_if: "q_missing == 'x'",
      });
      await tx.draft.update({ where: { formId: s.formId }, data: { document } });
      return request;
    });

    const res = await response;
    expect(res.status).toBe(409);
    const body = (await res.json()) as { blockers: { code: string }[] };
    expect(body.blockers.map((b) => b.code)).toContain("validation_errors");
    expect(await db.version.count({ where: { formId: s.formId } })).toBe(0);
  });

  test("a test case saved while a rename holds the Draft is checked against the new ids", async () => {
    const s = await setup();
    const { result } = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "formId" FROM "draft" WHERE "formId" = ${s.formId} FOR UPDATE`;
      const request = {
        result: upsertTestCase(db, {
          workspaceId: s.workspace.id,
          formId: s.formId,
          testCase: { name: "late", answers: { q_name: "Ada" }, expect: {} },
        }),
      };
      // A request that does not wait for the lock finishes first and fails the assertions below.
      await Promise.race([lockWaiter(), request.result]);
      const draft = await tx.draft.findUniqueOrThrow({ where: { formId: s.formId } });
      const document = draft.document as { sections: { items: { id: string }[] }[] };
      document.sections[0]!.items[0]!.id = "q_full_name";
      await tx.draft.update({ where: { formId: s.formId }, data: { document } });
      return request;
    });

    expect(await result).toMatchObject({ ok: false, kind: "invalid" });
    expect(await db.testCase.count({ where: { formId: s.formId, name: "late" } })).toBe(0);
  });

  test("a test case is not deleted while publish holds the Draft", async () => {
    const s = await setup();
    const { result } = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "formId" FROM "draft" WHERE "formId" = ${s.formId} FOR UPDATE`;
      const request = {
        result: deleteTestCase(db, {
          workspaceId: s.workspace.id,
          formId: s.formId,
          name: "smoke",
        }),
      };
      await Promise.race([lockWaiter(), request.result]);
      expect(await tx.testCase.count({ where: { formId: s.formId } })).toBe(1);
      return request;
    });

    expect((await result).ok).toBe(true);
    expect(await db.testCase.count({ where: { formId: s.formId } })).toBe(0);
  });

  test("an edit and its reversal leave nothing to publish, and publishing settles the request", async () => {
    const s = await setup();
    await s.publishForm();
    await s.edit([
      { type: "add_item", parentId: "s_main", item: { id: "q_tmp", type: "text", title: "Tmp" } },
    ]);
    expect((await s.get(`/api/forms/${s.formId}/publication`)).draftDiffers).toBe(true);
    await s.edit([{ type: "delete_item", id: "q_tmp" }]);

    expect((await s.get(`/api/forms/${s.formId}/publication`)).draftDiffers).toBe(false);
    expect((await s.get("/api/forms")).forms[0]!.draftDiffers).toBe(false);

    await db.pendingPublish.create({ data: { formId: s.formId, requestedByLabel: "AI" } });
    const res = await s.post();
    expect(await res.json()).toEqual({ version: 1 });
    expect(await db.version.count({ where: { formId: s.formId } })).toBe(1);
    expect((await s.get(`/api/forms/${s.formId}/publication`)).pending).toBeNull();
  });

  test("the Forms list and list_forms show and search the Draft's title", async () => {
    const s = await setup();
    await s.edit([{ type: "set_form", title: "Renamed" }]);
    expect((await s.get("/api/forms")).forms[0]!.title).toBe("Renamed");

    const { accessToken } = await issueMcpAccessToken(app, db, {
      cookie: s.cookie,
      clientName: "Ada's AI",
      baseUrl,
    });
    const client = mcpClient(app, baseUrl, accessToken);
    const found = (await client.call("list_forms", { query: "renam" })).data.forms;
    expect(found).toMatchObject([{ formId: s.formId, title: "Renamed", draftChanged: true }]);
    expect((await client.call("list_forms", { query: "Survey" })).data.forms).toEqual([]);
  });
});
