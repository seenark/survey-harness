import { beforeEach, describe, expect, test } from "bun:test";

import { applyDraftOperations } from "./domain/forms";
import { baseUrl, setupForm } from "./public-test-support";
import { auth, db } from "./services";
import { createSignedInUser, resetDb } from "./test-support";

beforeEach(() => resetDb(db));

const QUESTIONS = [
  { id: "q_name", type: "text", title: "Name", required: true },
  {
    id: "q_doc",
    type: "file_upload",
    title: "Documents",
    allowedTypes: ["text/*"],
    maxSizeMb: 1,
    maxFiles: 1,
  },
];

type View = {
  versionNumber: number;
  newerVersionNumber: number | null;
  document: unknown;
  answers: Record<string, unknown>;
  sectionId: string | null;
};

async function published() {
  const s = await setupForm(QUESTIONS);
  await s.publishForm();
  /** A wording-only edit: a Compatible Version once published. */
  const relabel = async (title: string) => {
    const r = await applyDraftOperations(db, {
      workspaceId: s.workspace.id,
      formId: s.form.id,
      ops: [{ type: "update_item", id: "q_name", patch: { title } } as never],
      actor: { kind: "admin", label: "test" },
    });
    expect(r.ok).toBe(true);
  };
  const view = async (token: string) => {
    const res = await s.load(token);
    expect(res.status).toBe(200);
    return (await res.json()) as View;
  };
  const labelOf = (v: { document: unknown }): string | undefined => {
    const find = (node: unknown): string | undefined => {
      if (!node || typeof node !== "object") return undefined;
      const n = node as { id?: string; title?: string; sections?: unknown[]; items?: unknown[] };
      if (n.id === "q_name") return n.title;
      for (const child of [...(n.sections ?? []), ...(n.items ?? [])]) {
        const hit = find(child);
        if (hit !== undefined) return hit;
      }
      return undefined;
    };
    return find(v.document);
  };
  /** The Version number the admin's Responses table shows for each Response, newest first. */
  const recordedVersions = async () => {
    const res = await s.req(`/api/forms/${s.form.id}/responses`, undefined, s.cookie);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { rows: { cells: { text: string }[] }[] };
    return body.rows.map((r) => r.cells[0]!.text);
  };
  const saveWithSection = (token: string, answers: Record<string, unknown>) =>
    s.req(`/api/public/partials/${token}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answers, sectionId: "s_main" }),
    });
  return { ...s, relabel, view, labelOf, recordedVersions, saveWithSection };
}

describe("partial moves to a Compatible Version on resume", () => {
  test("a wording-only v2 moves the partial silently, keeping answers and Section", async () => {
    const s = await published();
    const { token } = await s.startPartial();
    expect((await s.saveWithSection(token, { q_name: "Ada" })).status).toBe(200);
    await s.relabel("Full name");
    await s.publishForm();

    const v = await s.view(token);
    expect(v.versionNumber).toBe(2);
    expect(v.newerVersionNumber).toBeNull();
    expect(s.labelOf(v)).toBe("Full name");
    expect(v.answers).toEqual({ q_name: "Ada" });
    expect(v.sectionId).toBe("s_main");

    expect((await s.submit(token)).status).toBe(201);
    expect(await s.recordedVersions()).toEqual(["2"]);
  });

  test("a structural v2 keeps the pin and reports the newer Version", async () => {
    const s = await published();
    const { token } = await s.startPartial();
    await s.save(token, { q_name: "Ada" });
    await s.add({ id: "q_extra", type: "text", title: "Extra" });
    await s.publishForm();

    const v = await s.view(token);
    expect(v.versionNumber).toBe(1);
    expect(v.newerVersionNumber).toBe(2);
    expect((await s.submit(token)).status).toBe(201);
    expect(await s.recordedVersions()).toEqual(["1"]);
  });

  test("a structural v3 after a wording-only v2 keeps the pin on v1", async () => {
    const s = await published();
    const { token } = await s.startPartial();
    await s.relabel("Full name");
    await s.publishForm();
    await s.add({ id: "q_extra", type: "text", title: "Extra" });
    await s.publishForm();

    const v = await s.view(token);
    expect(v.versionNumber).toBe(1);
    expect(v.newerVersionNumber).toBe(3);
  });

  test("a partial on the latest Version has no newer Version", async () => {
    const s = await published();
    const { token } = await s.startPartial();
    const v = await s.view(token);
    expect(v.versionNumber).toBe(1);
    expect(v.newerVersionNumber).toBeNull();
  });

  test("a Member resuming on another device gets the Compatible Version", async () => {
    const s = await published();
    const ada = await createSignedInUser(auth, { name: "Ada", email: "ada@member.test" });
    const post = (cookie: string, path: string) =>
      s.req(
        path,
        { method: "POST", headers: { "content-type": "application/json", origin: baseUrl } },
        cookie,
      );
    const start = await post(ada.cookie, `/api/public/forms/${s.form.slug}/partials`);
    const { token } = (await start.json()) as { token: string };
    await s.save(token, { q_name: "half" });
    await s.relabel("Full name");
    await s.publishForm();

    const res = await post(ada.cookie, `/api/me/forms/${s.form.slug}/resume`);
    expect(res.status).toBe(200);
    const resumed = (await res.json()) as View;
    expect(resumed.versionNumber).toBe(2);
    expect(s.labelOf(resumed)).toBe("Full name");
    expect(resumed.answers).toEqual({ q_name: "half" });
  });

  test("an attached file survives the move and is accepted on submit", async () => {
    const s = await published();
    const { token } = await s.startPartial();
    const body = "hello";
    const res = await s.requestUpload(token, {
      questionId: "q_doc",
      filename: "a.txt",
      contentType: "text/plain",
      size: body.length,
    });
    expect(res.status).toBe(200);
    const { fileId, uploadUrl } = (await res.json()) as { fileId: string; uploadUrl: string };
    const put = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "content-type": "text/plain" },
      body,
    });
    expect(put.ok).toBe(true);
    expect((await s.completeUpload(token, fileId)).status).toBe(200);
    await s.save(token, { q_name: "Ada", q_doc: [fileId] });

    await s.relabel("Full name");
    await s.publishForm();
    const v = await s.view(token);
    expect(v.versionNumber).toBe(2);
    expect(v.answers.q_doc).toEqual([fileId]);

    expect((await s.submit(token)).status).toBe(201);
    expect(await s.recordedVersions()).toEqual(["2"]);
  });

  test("saving does not move the partial", async () => {
    const s = await published();
    const { token } = await s.startPartial();
    await s.relabel("Full name");
    await s.publishForm();

    expect((await s.save(token, { q_name: "Ada" })).status).toBe(200);
    expect((await s.submit(token)).status).toBe(201);
    expect(await s.recordedVersions()).toEqual(["1"]);
  });
});
