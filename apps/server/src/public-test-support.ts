import { expect } from "bun:test";
import { getOrCreateWorkspace } from "@survey-harness/db/workspace";

import { createApp } from "./app";
import { applyDraftOperation, createForm } from "./domain/forms";
import { ENV } from "./env.server";
import { auth, db, storage } from "./services";
import { createSignedInUser } from "./test-support";

export const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
export const app = createApp({ db, auth, storage, baseUrl });

const JSON_HEADERS = { "content-type": "application/json" };

/** A Form with the given questions in the main section, plus a harness to publish it and fill it in as a respondent. */
export async function setupForm(questions: Record<string, unknown>[]) {
  const signedIn = await createSignedInUser(auth, { name: "Ada", email: "a@example.com" });
  const workspace = await getOrCreateWorkspace(db, signedIn.user.id);
  const form = await createForm(db, { workspaceId: workspace.id, title: "Survey" });
  const add = async (question: Record<string, unknown>) => {
    const r = await applyDraftOperation(db, {
      workspaceId: workspace.id,
      formId: form.id,
      op: { type: "add_question", parentId: "s_main", question } as never,
      actor: { kind: "admin", label: "test" },
    });
    expect(r.ok).toBe(true);
  };
  for (const q of questions) await add(q);
  await db.testCase.create({
    data: {
      formId: form.id,
      name: "smoke",
      answers: {},
      expect: { visible: [String(questions[0]!.id)] },
    },
  });

  const req = (path: string, init?: RequestInit, cookie: string | null = null) =>
    app.handle(
      new Request(`${baseUrl}${path}`, {
        ...init,
        headers: { ...(cookie ? { cookie } : {}), ...(init?.headers as object) },
      }),
    );
  const publishForm = async () => {
    const res = await req(
      `/api/forms/${form.id}/publish`,
      { method: "POST", headers: { origin: baseUrl } },
      signedIn.cookie,
    );
    expect(res.status).toBe(200);
  };
  const json = (method: string, body?: unknown) => ({
    method,
    headers: JSON_HEADERS,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const startPartial = async () => {
    const res = await req(`/api/public/forms/${form.slug}/partials`, json("POST"));
    expect(res.status).toBe(200);
    return (await res.json()) as {
      token: string;
      versionNumber: number;
      document: { title: string };
    };
  };
  const save = (token: string, answers: Record<string, unknown>) =>
    req(`/api/public/partials/${token}`, json("PUT", { answers }));
  const load = (token: string) => req(`/api/public/partials/${token}`);
  const submit = (token: string) => req(`/api/public/partials/${token}/submit`, json("POST"));
  const requestUpload = (
    token: string,
    body: { questionId: string; filename: string; contentType: string; size: number },
  ) => req(`/api/public/partials/${token}/uploads`, json("POST", body));
  const completeUpload = (token: string, fileId: string) =>
    req(`/api/public/partials/${token}/uploads/${fileId}/complete`, json("POST"));
  const deleteUpload = (token: string, fileId: string) =>
    req(`/api/public/partials/${token}/uploads/${fileId}`, json("DELETE"));

  return {
    workspace,
    form,
    add,
    req,
    publishForm,
    startPartial,
    save,
    load,
    submit,
    requestUpload,
    completeUpload,
    deleteUpload,
    cookie: signedIn.cookie,
  };
}
