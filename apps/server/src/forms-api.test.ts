import { beforeEach, describe, expect, test } from "bun:test";
import { getOrCreateWorkspace } from "@survey-harness/db/workspace";

import { createApp } from "./app";
import { createForm } from "./domain/forms";
import { ENV } from "./env.server";
import { auth, db, storage } from "./services";
import { createSignedInUser, resetDb } from "./test-support";

const app = createApp({ db, auth, storage, baseUrl: ENV.BETTER_AUTH_URL });
const get = (path: string, cookie?: string) =>
  app.handle(new Request(`http://localhost${path}`, { headers: cookie ? { cookie } : {} }));

beforeEach(() => resetDb(db));

async function userWithForm(name: string, email: string, title: string) {
  const { user, cookie } = await createSignedInUser(auth, { name, email });
  const workspace = await getOrCreateWorkspace(db, user.id);
  const form = await createForm(db, { workspaceId: workspace.id, title });
  return { cookie, form };
}

describe("admin forms API", () => {
  test("requires sign-in", async () => {
    expect((await get("/api/forms")).status).toBe(401);
    expect((await get("/api/forms/whatever")).status).toBe(401);
  });

  test("lists only the caller's forms", async () => {
    const a = await userWithForm("Ada", "ada@example.com", "Ada's survey");
    await userWithForm("Bob", "bob@example.com", "Bob's survey");
    const body = (await (await get("/api/forms", a.cookie)).json()) as {
      forms: { id: string; title: string }[];
    };
    expect(body.forms.map((f) => f.title)).toEqual(["Ada's survey"]);
    expect(body.forms[0]!.id).toBe(a.form.id);
  });

  test("returns the Draft document, title and slug", async () => {
    const a = await userWithForm("Ada", "ada@example.com", "Ada's survey");
    const res = await get(`/api/forms/${a.form.id}`, a.cookie);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      title: string;
      slug: string;
      document: { sections: { id: string }[] };
    };
    expect(body.title).toBe("Ada's survey");
    expect(body.slug).toMatch(/^[a-z2-9]{10}$/);
    expect(body.document.sections[0]!.id).toBe("s_main");
  });

  test("404 for another workspace's form", async () => {
    const a = await userWithForm("Ada", "ada@example.com", "Ada's survey");
    const b = await userWithForm("Bob", "bob@example.com", "Bob's survey");
    expect((await get(`/api/forms/${a.form.id}`, b.cookie)).status).toBe(404);
    expect((await get("/api/forms/nonexistent", a.cookie)).status).toBe(404);
  });
});
