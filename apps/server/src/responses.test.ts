import { beforeEach, describe, expect, test } from "bun:test";
import { getOrCreateWorkspace } from "@coforms/db/workspace";
import ExcelJS from "exceljs";

import { createApp } from "./app";
import { applyDraftOperations, createForm } from "./domain/forms";
import { ENV } from "./env.server";
import { auth, db, storage } from "./services";
import { createSignedInUser, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
const app = createApp({ db, auth, storage, baseUrl });

beforeEach(() => resetDb(db));

async function setup(email = "a@example.com") {
  const signedIn = await createSignedInUser(auth, { name: "Ada", email });
  const workspace = await getOrCreateWorkspace(db, signedIn.user.id);
  const form = await createForm(db, { workspaceId: workspace.id, title: "Survey" });
  const op = async (op: Record<string, unknown>) => {
    const r = await applyDraftOperations(db, {
      workspaceId: workspace.id,
      formId: form.id,
      ops: [op as never],
      actor: { kind: "admin", label: "test" },
    });
    expect(r.ok).toBe(true);
  };
  const add = (question: Record<string, unknown>) =>
    op({ type: "add_item", parentId: "s_main", item: question });
  const req = (path: string, cookie: string | null = signedIn.cookie, init?: RequestInit) =>
    app.handle(
      new Request(`${baseUrl}${path}`, {
        ...init,
        redirect: "manual",
        headers: { origin: baseUrl, ...(cookie ? { cookie } : {}) },
      }),
    );
  const publish = async () => {
    // Publishing needs at least one passing test case.
    if ((await db.testCase.count({ where: { formId: form.id } })) === 0) {
      await db.testCase.create({
        data: { formId: form.id, name: "smoke", answers: {}, expect: {} },
      });
    }
    const res = await req(`/api/forms/${form.id}/publish`, signedIn.cookie, { method: "POST" });
    expect(res.status).toBe(200);
  };
  return { signedIn, workspace, form, op, add, req, publish };
}

/** v1 has Name, Colour, Old, Tags, Grid, Agree, Sig, Files; v2 drops Old and adds New. */
/** Stores a Response straight in the DB, pinned to a published Version. */
async function submitResponse(
  database: typeof db,
  input: { slug: string; versionNumber: number; answers: Record<string, unknown> },
) {
  const version = await database.version.findFirstOrThrow({
    where: { number: input.versionNumber, form: { slug: input.slug } },
  });
  const response = await database.response.create({
    data: {
      formId: version.formId,
      versionId: version.id,
      answers: input.answers as never,
    },
  });
  return { ok: true as const, responseId: response.id };
}

async function twoVersions() {
  const s = await setup();
  await s.add({ id: "q_name", type: "text", title: "Name" });
  await s.add({
    id: "q_color",
    type: "single_choice",
    title: "Colour",
    options: [
      { value: "red", label: "Red" },
      { value: "blue", label: "Blue" },
    ],
  });
  await s.add({ id: "q_old", type: "text", title: "Old question" });
  await s.add({
    id: "q_tags",
    type: "multi_choice",
    title: "Tags",
    options: [
      { value: "a", label: "Alpha" },
      { value: "b", label: "Beta" },
    ],
  });
  await s.add({
    id: "q_grid",
    type: "matrix",
    title: "Grid",
    rows: [
      { value: "r1", label: "Row one" },
      { value: "r2", label: "Row two" },
    ],
    columns: [
      { value: "c1", label: "Good" },
      { value: "c2", label: "Bad" },
    ],
  });
  await s.add({ id: "q_agree", type: "consent", title: "Agree", label: "I agree" });
  await s.add({ id: "q_sig", type: "signature", title: "Sign" });
  await s.add({
    id: "q_files",
    type: "file_upload",
    title: "Files",
    allowedTypes: [".pdf"],
    maxSizeMb: 5,
    maxFiles: 3,
  });
  await s.publish();

  const fileId = "file_one_abc";
  const r1 = await submitResponse(db, {
    slug: s.form.slug,
    versionNumber: 1,
    answers: {
      q_name: "Somchai",
      q_color: "red",
      q_old: "legacy",
      q_tags: ["a", "b"],
      q_grid: { r1: "c1", r2: "c2" },
      q_agree: true,
      q_sig: fileId + "_sig",
      q_files: [fileId],
    },
  });
  expect(r1.ok).toBe(true);
  if (!r1.ok) throw new Error("unreachable");
  await db.uploadedFile.create({
    data: {
      id: fileId,
      storageKey: `test/${s.form.id}/${fileId}`,
      filename: "cv.pdf",
      contentType: "application/pdf",
      size: 3,
      questionId: "q_files",
      status: "attached",
      responseId: r1.responseId,
    },
  });

  // v2: delete q_old, relabel red, retitle q_name in Thai, add q_new.
  await s.op({ type: "delete_item", id: "q_old" });
  await s.op({
    type: "update_item",
    id: "q_color",
    patch: {
      options: [
        { value: "red", label: "Crimson" },
        { value: "blue", label: "Blue" },
      ],
    },
  });
  await s.op({ type: "update_item", id: "q_name", patch: { title: "ชื่อ" } });
  await s.add({ id: "q_new", type: "text", title: "New question" });
  await s.publish();
  const r2 = await submitResponse(db, {
    slug: s.form.slug,
    versionNumber: 2,
    answers: { q_name: 'สมชาย, "ใจดี"', q_color: "blue", q_new: "hello" },
  });
  expect(r2.ok).toBe(true);
  return { ...s, fileId, r1, r2 };
}

describe("responses table", () => {
  test("merges columns across Versions, shows labels, leaves blanks", async () => {
    const s = await twoVersions();
    // A TestResponse must never show up.
    await db.testResponse.create({ data: { formId: s.form.id, answers: { q_name: "tester" } } });

    const res = await s.req(`/api/forms/${s.form.id}/responses`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.total).toBe(2);
    expect(body.columns.map((c: any) => c.label)).toEqual([
      "Version",
      "Submitted at",
      "ชื่อ",
      "Colour",
      "Tags",
      "Grid",
      "Agree",
      "Sign",
      "Files",
      "New question",
      "Old question",
    ]);
    const [newest, oldest] = body.rows;
    const text = (row: any) => row.cells.map((c: any) => c.text);
    expect(text(newest).slice(0, 1).concat(text(newest).slice(2))).toEqual([
      "2",
      'สมชาย, "ใจดี"',
      "Blue",
      "",
      "",
      "",
      "",
      "",
      "hello",
      "",
    ]);
    // v1 respondent chose "red", shown with the label from the newest Version.
    expect(text(oldest).slice(0, 1).concat(text(oldest).slice(2))).toEqual([
      "1",
      "Somchai",
      "Crimson",
      "Alpha, Beta",
      "Row one: Good; Row two: Bad",
      "Yes",
      "[signature]",
      "cv.pdf",
      "",
      "legacy",
    ]);
    expect(oldest.cells[8].files).toEqual([{ fileId: s.fileId, filename: "cv.pdf" }]);

    // Stored data stays values.
    const stored = await db.response.findUniqueOrThrow({ where: { id: s.r1.responseId } });
    expect((stored.answers as any).q_color).toBe("red");

    const first = (await (await s.req(`/api/forms/${s.form.id}/responses?limit=1`)).json()) as any;
    const paged = (await (
      await s.req(`/api/forms/${s.form.id}/responses?limit=1&cursor=${first.nextCursor}`)
    ).json()) as any;
    expect(paged.total).toBe(2);
    expect(paged.nextCursor).toBeNull();
    expect(paged.rows).toHaveLength(1);
    expect(paged.rows[0].id).toBe(s.r1.responseId);
  });

  test("CSV has a BOM, header row and round-trips Thai and quoted text", async () => {
    const s = await twoVersions();
    const res = await s.req(`/api/forms/${s.form.id}/responses.csv`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain(`${s.form.slug}`);
    expect(res.headers.get("content-disposition")).toContain("attachment");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes.slice(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]));
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    const lines = text.slice(1).split("\r\n");
    expect(lines[0]).toBe(
      "Version,Submitted at,ชื่อ,Colour,Tags,Grid,Agree,Sign,Files,New question,Old question",
    );
    expect(text).toContain('"สมชาย, ""ใจดี"""');
  });

  test("xlsx parses back with the same header and rows", async () => {
    const s = await twoVersions();
    const res = await s.req(`/api/forms/${s.form.id}/responses.xlsx`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain(`${s.form.slug}`);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await res.arrayBuffer());
    const sheet = workbook.worksheets[0]!;
    const header = (sheet.getRow(1).values as unknown[]).slice(1);
    expect(header).toEqual([
      "Version",
      "Submitted at",
      "ชื่อ",
      "Colour",
      "Tags",
      "Grid",
      "Agree",
      "Sign",
      "Files",
      "New question",
      "Old question",
    ]);
    expect(sheet.rowCount).toBe(3);
    expect(sheet.getRow(2).getCell(3).value).toBe('สมชาย, "ใจดี"');
  });

  test("exports neutralise spreadsheet formulas in CSV and xlsx", async () => {
    const s = await setup();
    await s.add({ id: "q_name", type: "text", title: "Name" });
    await s.publish();
    const formula = '=HYPERLINK("http://x","y")';
    await submitResponse(db, {
      slug: s.form.slug,
      versionNumber: 1,
      answers: { q_name: formula },
    });

    const csv = await (await s.req(`/api/forms/${s.form.id}/responses.csv`)).text();
    expect(csv).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(csv).not.toMatch(/(^|,)"?=HYPERLINK/m);

    const res = await s.req(`/api/forms/${s.form.id}/responses.xlsx`);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await res.arrayBuffer());
    expect(workbook.worksheets[0]!.getRow(2).getCell(3).value).toBe(`'${formula}`);
  });

  test("file links redirect only for admin's own Responses' files", async () => {
    const s = await twoVersions();
    const path = `/api/forms/${s.form.id}/files/${s.fileId}`;

    const ok = await s.req(path);
    expect(ok.status).toBe(302);
    expect(ok.headers.get("location")).toContain(`test/${s.form.id}/${s.fileId}`);
    const link = new URL(ok.headers.get("location")!);
    expect(link.searchParams.get("response-content-disposition")).toStartWith("attachment;");
    expect(link.searchParams.get("response-content-disposition")).toContain("cv.pdf");
    expect(link.searchParams.get("response-content-type")).toBe("application/octet-stream");

    expect((await s.req(path, null)).status).toBe(401);

    const other = await createSignedInUser(auth, { name: "Eve", email: "e@example.com" });
    await getOrCreateWorkspace(db, other.user.id);
    expect((await s.req(path, other.cookie)).status).toBe(404);
    expect((await s.req(`/api/forms/${s.form.id}/responses`, other.cookie)).status).toBe(404);
    expect((await s.req(`/api/forms/${s.form.id}/responses.csv`, other.cookie)).status).toBe(404);

    // A file of a TestResponse is not served.
    const test = await db.testResponse.create({ data: { formId: s.form.id, answers: {} } });
    await db.uploadedFile.create({
      data: {
        id: "file_test_xyz",
        storageKey: `test/${s.form.id}/file_test_xyz`,
        filename: "t.pdf",
        contentType: "application/pdf",
        size: 1,
        questionId: "q_files",
        status: "attached",
        testResponseId: test.id,
      },
    });
    expect((await s.req(`/api/forms/${s.form.id}/files/file_test_xyz`)).status).toBe(404);

    // A file of another form's Response is not served under this form.
    const o = await setup("o@example.com");
    expect((await o.req(`/api/forms/${o.form.id}/files/${s.fileId}`)).status).toBe(404);
  });

  test("single Response: Form order, newest labels, files, workspace-scoped", async () => {
    const s = await twoVersions();
    const res = await s.req(`/api/forms/${s.form.id}/responses/${s.r1.responseId}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body).toMatchObject({ id: s.r1.responseId, version: 1 });
    expect(body.answers.map((a: any) => a.questionId)).toEqual([
      "q_name",
      "q_color",
      "q_old",
      "q_tags",
      "q_grid",
      "q_agree",
      "q_sig",
      "q_files",
    ]);
    const byId = Object.fromEntries(body.answers.map((a: any) => [a.questionId, a]));
    expect(byId.q_name).toMatchObject({
      title: "ชื่อ",
      sectionTitle: "Main",
      depth: 0,
      text: "Somchai",
    });
    expect(byId.q_color.text).toBe("Crimson");
    expect(byId.q_files.files).toEqual([
      {
        fileId: s.fileId,
        filename: "cv.pdf",
        contentType: "application/pdf",
        url: `/api/forms/${s.form.id}/files/${s.fileId}`,
      },
    ]);
    expect(byId.q_name.files).toBeUndefined();

    const other = await createSignedInUser(auth, { name: "Eve", email: "e@example.com" });
    await getOrCreateWorkspace(db, other.user.id);
    const path = `/api/forms/${s.form.id}/responses/${s.r1.responseId}`;
    expect((await s.req(path, other.cookie)).status).toBe(404);
    expect((await s.req(path, null)).status).toBe(401);
    expect((await s.req(`/api/forms/${s.form.id}/responses/nope`)).status).toBe(404);
    const o = await setup("o@example.com");
    expect((await o.req(`/api/forms/${o.form.id}/responses/${s.r1.responseId}`)).status).toBe(404);
  });

  test("forms list: live Version, draftDiffers, response count, latest activity", async () => {
    const s = await setup();
    const list = async () =>
      ((await (await s.req("/api/forms")).json()) as { forms: any[] }).forms[0];
    await s.add({ id: "q_name", type: "text", title: "Name" });
    expect(await list()).toMatchObject({
      id: s.form.id,
      liveVersion: null,
      draftDiffers: true,
      responseCount: 0,
      latestActivity: { kind: "add_item", message: "added q_name" },
    });

    await s.publish();
    expect(await list()).toMatchObject({
      liveVersion: 1,
      draftDiffers: false,
      latestActivity: { kind: "published" },
    });
    await submitResponse(db, { slug: s.form.slug, versionNumber: 1, answers: { q_name: "x" } });
    expect((await list()).responseCount).toBe(1);

    await s.add({ id: "q_two", type: "text", title: "Two" });
    expect(await list()).toMatchObject({ liveVersion: 1, draftDiffers: true });
  });

  test("a form with no responses has an empty table", async () => {
    const s = await setup();
    const body = (await (await s.req(`/api/forms/${s.form.id}/responses`)).json()) as any;
    expect(body.total).toBe(0);
    expect(body.rows).toEqual([]);
  });
});
