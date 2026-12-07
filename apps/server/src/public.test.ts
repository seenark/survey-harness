import { beforeEach, describe, expect, test } from "bun:test";
import { getOrCreateWorkspace } from "@survey-harness/db/workspace";

import { createApp } from "./app";
import { applyDraftOperation, createForm } from "./domain/forms";
import { ENV } from "./env.server";
import { auth, db } from "./services";
import { createSignedInUser, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
const app = createApp({ db, auth, baseUrl });

beforeEach(() => resetDb(db));

async function setup() {
  const signedIn = await createSignedInUser(auth, { name: "Ada", email: "a@example.com" });
  const workspace = await getOrCreateWorkspace(db, signedIn.user.id);
  const form = await createForm(db, { workspaceId: workspace.id, title: "Car survey" });
  const add = async (parentId: string, question: Record<string, unknown>) => {
    const r = await applyDraftOperation(db, {
      workspaceId: workspace.id,
      formId: form.id,
      op: { type: "add_question", parentId, question } as never,
      actor: { kind: "admin", label: "test" },
    });
    expect(r.ok).toBe(true);
  };
  await add("s_main", { id: "q_name", type: "text", title: "Name", required: true });
  await add("s_main", {
    id: "q_has_car",
    type: "single_choice",
    title: "Own a car?",
    required: true,
    options: [
      { value: "yes", label: "Yes" },
      { value: "no", label: "No" },
    ],
  });
  await add("s_main", {
    id: "q_car",
    type: "text",
    title: "Which car?",
    show_if: "q_has_car == 'yes'",
  });
  await db.testCase.createMany({
    data: [
      {
        formId: form.id,
        name: "owner",
        answers: { q_has_car: "yes" },
        expect: { visible: ["q_car"] },
      },
      {
        formId: form.id,
        name: "non owner",
        answers: { q_has_car: "no" },
        expect: { hidden: ["q_car"] },
      },
    ],
  });
  const req = (path: string, init?: RequestInit, cookie: string | null = signedIn.cookie) =>
    app.handle(
      new Request(`${baseUrl}${path}`, {
        ...init,
        headers: { ...(cookie ? { cookie } : {}), ...(init?.headers as object) },
      }),
    );
  const publishForm = async () => {
    const res = await req(`/api/forms/${form.id}/publish`, { method: "POST" });
    expect(res.status).toBe(200);
  };
  const submit = (body: unknown) =>
    req(
      `/api/public/forms/${form.slug}/responses`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
      null,
    );
  return { workspace, form, add, req, publishForm, submit };
}

describe("public form", () => {
  test("404 until published, then serves the latest Version without sign-in", async () => {
    const s = await setup();
    expect((await s.req(`/api/public/forms/${s.form.slug}`, undefined, null)).status).toBe(404);
    expect((await s.submit({ versionNumber: 1, answers: {} })).status).toBe(404);
    await s.publishForm();
    const res = await s.req(`/api/public/forms/${s.form.slug}`, undefined, null);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.versionNumber).toBe(1);
    expect(body.document.title).toBe("Car survey");
    expect((await s.req("/api/public/forms/nope", undefined, null)).status).toBe(404);
  });

  test("submit drops hidden answers and stores ids and values", async () => {
    const s = await setup();
    await s.publishForm();
    const res = await s.submit({
      versionNumber: 1,
      answers: { q_name: "Ada", q_has_car: "no", q_car: "Tesla", q_unknown: "x" },
    });
    expect(res.status).toBe(201);
    const { responseId } = (await res.json()) as any;
    const stored = await db.response.findUniqueOrThrow({ where: { id: responseId } });
    expect(stored.answers).toEqual({ q_name: "Ada", q_has_car: "no" });
    expect(stored.formId).toBe(s.form.id);
  });

  test("missing required and tampered option values give 422 and store nothing", async () => {
    const s = await setup();
    await s.publishForm();
    const missing = await s.submit({ versionNumber: 1, answers: { q_has_car: "yes" } });
    expect(missing.status).toBe(422);
    expect(((await missing.json()) as any).errors.map((e: any) => e.questionId)).toContain(
      "q_name",
    );
    const tampered = await s.submit({
      versionNumber: 1,
      answers: { q_name: "A", q_has_car: "maybe" },
    });
    expect(tampered.status).toBe(422);
    expect(((await tampered.json()) as any).errors[0].questionId).toBe("q_has_car");
    expect(await db.response.count()).toBe(0);
  });

  test("editing then publishing makes v2 on the same slug; submits pinned to v1 validate against v1", async () => {
    const s = await setup();
    await s.publishForm();
    await s.add("s_main", { id: "q_extra", type: "text", title: "Extra", required: true });
    // The new question is not covered by tests that fail; tests still pass, so v2 can publish.
    await s.publishForm();

    const live = (await (
      await s.req(`/api/public/forms/${s.form.slug}`, undefined, null)
    ).json()) as any;
    expect(live.versionNumber).toBe(2);

    const pinnedV1 = await s.submit({
      versionNumber: 1,
      answers: { q_name: "A", q_has_car: "no" },
    });
    expect(pinnedV1.status).toBe(201);
    const onV2 = await s.submit({ versionNumber: 2, answers: { q_name: "A", q_has_car: "no" } });
    expect(onV2.status).toBe(422);
    expect((await s.submit({ versionNumber: 3, answers: {} })).status).toBe(404);
  });
});
