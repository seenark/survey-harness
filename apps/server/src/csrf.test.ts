import { beforeEach, describe, expect, test } from "bun:test";
import { getOrCreateWorkspace } from "@survey-harness/db/workspace";

import { createApp } from "./app";
import { createForm } from "./domain/forms";
import { ENV } from "./env.server";
import { auth, db, storage } from "./services";
import { createSignedInUser, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
const app = createApp({ db, auth, storage, baseUrl });

beforeEach(() => resetDb(db));

async function setup() {
  const signedIn = await createSignedInUser(auth, { name: "Ada", email: "a@example.com" });
  const workspace = await getOrCreateWorkspace(db, signedIn.user.id);
  const form = await createForm(db, { workspaceId: workspace.id, title: "Car survey" });
  const publish = (origin?: string) =>
    app.handle(
      new Request(`${baseUrl}/api/forms/${form.id}/publish`, {
        method: "POST",
        headers: { cookie: signedIn.cookie, ...(origin ? { origin } : {}) },
      }),
    );
  return { publish, form };
}

describe("CSRF origin guard", () => {
  test("cross-origin and missing Origin are rejected before reaching the route", async () => {
    const { publish, form } = await setup();
    expect((await publish("https://evil.example")).status).toBe(403);
    expect((await publish()).status).toBe(403);
    expect(await db.pendingPublish.count({ where: { formId: form.id } })).toBe(0);
    expect(await db.version.count({ where: { formId: form.id } })).toBe(0);
  });

  test("same-origin reaches the route (blocked there by publish rules, not the guard)", async () => {
    const { publish } = await setup();
    expect((await publish(baseUrl)).status).toBe(409);
  });

  test("a trailing-slash base URL still matches the browser's Origin", async () => {
    const slashed = createApp({ db, auth, storage, baseUrl: `${baseUrl}/` });
    const { form } = await setup();
    const res = await slashed.handle(
      new Request(`${baseUrl}/api/forms/${form.id}/publish`, {
        method: "POST",
        headers: { origin: baseUrl },
      }),
    );
    expect(res.status).not.toBe(403);
  });

  test("public routes are not subject to the guard", async () => {
    const res = await app.handle(
      new Request(`${baseUrl}/api/public/forms/nope/partials`, {
        method: "POST",
        headers: { origin: "https://some-customer-site.example" },
      }),
    );
    expect(res.status).not.toBe(403);
  });

  test("safe methods are not subject to the guard", async () => {
    const { form } = await setup();
    const res = await app.handle(
      new Request(`${baseUrl}/api/forms/${form.id}/publication`, {
        headers: { origin: "https://evil.example" },
      }),
    );
    expect(res.status).not.toBe(403);
  });
});
