import { beforeEach, describe, expect, test } from "bun:test";
import { getOrCreateWorkspace } from "@coforms/db/workspace";

import { createApp } from "./app";
import { applyDraftOperations, createForm } from "./domain/forms";
import { ENV } from "./env.server";
import { auth, db, storage } from "./services";
import { createSignedInUser, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
const app = createApp({ db, auth, storage, baseUrl });

beforeEach(() => resetDb(db));

async function setup() {
  const { user, cookie } = await createSignedInUser(auth, { name: "Ada", email: "a@example.com" });
  const workspace = await getOrCreateWorkspace(db, user.id);
  const form = await createForm(db, { workspaceId: workspace.id, title: "Survey" });
  const req = (path: string, init?: RequestInit) =>
    app.handle(new Request(`${baseUrl}${path}`, { ...init, headers: { origin: baseUrl, cookie } }));
  await db.testCase.create({ data: { formId: form.id, name: "smoke", answers: {}, expect: {} } });

  /** Adds the questions to the Draft and publishes it as the next Version. */
  const publish = async (...questions: Record<string, unknown>[]) => {
    const r = await applyDraftOperations(db, {
      workspaceId: workspace.id,
      formId: form.id,
      ops: questions.map((item) => ({ type: "add_item", parentId: "s_main", item }) as never),
      actor: { kind: "admin", label: "test" },
    });
    expect(r.ok).toBe(true);
    const res = await req(`/api/forms/${form.id}/publish`, { method: "POST" });
    expect(res.status).toBe(200);
  };
  const respond = async (answers: Record<string, unknown>, submittedAt: string) => {
    const version = await db.version.findFirstOrThrow({
      where: { formId: form.id },
      orderBy: { number: "desc" },
    });
    const { id } = await db.response.create({
      data: {
        formId: form.id,
        versionId: version.id,
        answers: answers as never,
        submittedAt: new Date(submittedAt),
      },
    });
    return id;
  };
  const page = async (query: string) =>
    (await (await req(`/api/forms/${form.id}/responses?${query}`)).json()) as any;
  return { form, req, publish, respond, page };
}

const name = { id: "q_name", type: "text", title: "Name" };

describe("responses paging", () => {
  test("a Response arriving between pages repeats no row, even with equal times", async () => {
    const s = await setup();
    await s.publish(name);
    const at = "2026-01-01T00:00:00.000Z";
    const ids = [await s.respond({}, at), await s.respond({}, at), await s.respond({}, at)];

    const first = await s.page("limit=2");
    await s.respond({}, "2026-01-02T00:00:00.000Z");
    const second = await s.page(`limit=2&cursor=${encodeURIComponent(first.nextCursor)}`);

    expect([...first.rows, ...second.rows].map((r: any) => r.id)).toEqual(ids.sort().reverse());
    expect(second.nextCursor).toBeNull();
  });

  test("a page after a new Version carries its own columns", async () => {
    const s = await setup();
    await s.publish(name);
    await s.respond({}, "2026-01-01T00:00:00.000Z");
    await s.respond({}, "2026-01-02T00:00:00.000Z");
    const first = await s.page("limit=1");

    await s.publish({ id: "q_new", type: "text", title: "New" });
    const second = await s.page(`limit=1&cursor=${encodeURIComponent(first.nextCursor)}`);

    expect(second.columns.map((c: any) => c.key)).toEqual([
      "version",
      "submittedAt",
      "q_name",
      "q_new",
    ]);
    expect(second.rows[0].cells).toHaveLength(second.columns.length);
  });

  test("refuses a cursor it did not make", async () => {
    const s = await setup();
    for (const cursor of ["", "50", "2026-13-01T00:00:00.000Z_a", "2026-01-01T00:00:00.000Z_"]) {
      const res = await s.req(`/api/forms/${s.form.id}/responses?cursor=${cursor}`);
      expect(res.status).toBe(400);
    }
  });

  test("consent and signatures carry what the screen needs", async () => {
    const s = await setup();
    await s.publish(
      { id: "q_agree", type: "consent", title: "Agree", label: "I agree" },
      { id: "q_drawn", type: "signature", title: "Drawn" },
      { id: "q_up", type: "signature", title: "Uploaded" },
    );
    const drawn = "data:image/svg+xml;base64,PHN2Zy8+";
    const id = await s.respond(
      { q_agree: false, q_drawn: drawn, q_up: "file_sig" },
      "2026-01-01T00:00:00.000Z",
    );

    const [row] = (await s.page("")).rows;
    expect(row.cells.slice(2)).toEqual([
      { text: "No", mark: "declined" },
      { text: "[signature]", mark: "signed" },
      { text: "[signature]", mark: "signed" },
    ]);
    const detail = (await (await s.req(`/api/forms/${s.form.id}/responses/${id}`)).json()) as any;
    expect(detail.answers.map((a: any) => a.signatureUrl)).toEqual([
      undefined,
      drawn,
      `/api/forms/${s.form.id}/files/file_sig`,
    ]);
  });
});
