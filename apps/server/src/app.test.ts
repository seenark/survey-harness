import { beforeEach, describe, expect, test } from "bun:test";
import { getOrCreateWorkspace } from "@coforms/db/workspace";

import { createApp } from "./app";
import { ENV } from "./env.server";
import { auth, db, storage } from "./services";
import { createSignedInUser, resetDb } from "./test-support";

type Me = {
  user: { id: string; name: string; email: string; image: string | null };
  workspace: { id: string; name: string };
};

const app = createApp({ db, auth, storage, baseUrl: ENV.BETTER_AUTH_URL });
const get = (path: string, cookie?: string) =>
  app.handle(new Request(`http://localhost${path}`, { headers: cookie ? { cookie } : {} }));
const me = async (cookie: string) => (await (await get("/api/me", cookie)).json()) as Me;

beforeEach(() => resetDb(db));

describe("GET /api/me", () => {
  test("is 401 when signed out", async () => {
    expect((await get("/api/me")).status).toBe(401);
  });

  test("returns the signed-in user and their workspace", async () => {
    const { cookie, user } = await createSignedInUser(auth, {
      name: "Ada",
      email: "ada@example.com",
    });
    const res = await get("/api/me", cookie);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Me;
    expect(body.user).toEqual({ id: user.id, name: "Ada", email: "ada@example.com", image: null });
    expect(typeof body.workspace.id).toBe("string");
    expect(typeof body.workspace.name).toBe("string");
  });

  test("two users get two distinct workspaces", async () => {
    const a = await createSignedInUser(auth, { name: "Ada", email: "ada@example.com" });
    const b = await createSignedInUser(auth, { name: "Bob", email: "bob@example.com" });
    expect((await me(a.cookie)).workspace.id).not.toBe((await me(b.cookie)).workspace.id);
  });

  test("repeated requests keep one workspace", async () => {
    const { cookie, user } = await createSignedInUser(auth, {
      name: "Ada",
      email: "ada@example.com",
    });
    const first = (await me(cookie)).workspace;
    const second = (await me(cookie)).workspace;
    expect(second.id).toBe(first.id);
    await getOrCreateWorkspace(db, user.id);
    expect(await db.workspace.count({ where: { ownerId: user.id } })).toBe(1);
  });

  test("a user without a workspace is still signed in, with workspace null", async () => {
    const { cookie, user } = await createSignedInUser(auth, {
      name: "Ada",
      email: "ada@example.com",
    });
    await db.workspace.deleteMany({ where: { ownerId: user.id } });
    const res = await get("/api/me", cookie);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { workspace: unknown }).workspace).toBeNull();
    expect(await db.workspace.count({ where: { ownerId: user.id } })).toBe(0);
  });
});
