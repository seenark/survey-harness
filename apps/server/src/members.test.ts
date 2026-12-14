import { beforeEach, describe, expect, test } from "bun:test";
import { createAuth } from "@coforms/auth";

import { createApp } from "./app";
import { ENV } from "./env.server";
import { baseUrl, setupForm } from "./public-test-support";
import { auth, db, storage } from "./services";
import { createSignedInUser, resetDb } from "./test-support";

beforeEach(() => resetDb(db));

const JSON_HEADERS = { "content-type": "application/json" };
const post = (body?: unknown) => ({
  method: "POST",
  headers: { ...JSON_HEADERS, origin: baseUrl },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const QUESTIONS = [
  { id: "q_name", type: "text", title: "Name", required: true },
  {
    id: "q_doc",
    type: "file_upload",
    title: "Docs",
    allowedTypes: ["text/*"],
    maxSizeMb: 1,
    maxFiles: 1,
  },
];

async function published() {
  const s = await setupForm(QUESTIONS);
  await s.publishForm();
  const member = (name: string) =>
    createSignedInUser(auth, { name, email: `${name.toLowerCase()}@member.test` });
  const start = async (cookie: string | null, token?: string) => {
    const res = await s.req(
      `/api/public/forms/${s.form.slug}/partials`,
      post(token ? { token } : undefined),
      cookie,
    );
    expect(res.status).toBe(200);
    return (await res.json()) as { token: string; answers: Record<string, unknown> };
  };
  const submit = async (token: string, cookie: string | null = null) => {
    const res = await s.req(`/api/public/partials/${token}/submit`, post(), cookie);
    expect(res.status).toBe(201);
    return (await res.json()) as { responseId: string; claimToken: string };
  };
  const claim = (token: string, cookie: string | null) =>
    s.req("/api/me/responses/claim", post({ token }), cookie);
  const mine = async (cookie: string) =>
    (await (await s.req("/api/me/responses", {}, cookie)).json()) as {
      total: number;
      items: { id: string; formTitle: string; versionNumber: number }[];
    };
  return { ...s, member, start, submit, claim, mine };
}

/** Anonymous respondent: a saved, submitted Response and its claim token. */
async function anonymousSubmit(s: Awaited<ReturnType<typeof published>>, name = "Ada") {
  const { token } = await s.start(null);
  await s.save(token, { q_name: name });
  return s.submit(token);
}

describe("accounts", () => {
  const restricted = createAuth(
    {
      BETTER_AUTH_URL: ENV.BETTER_AUTH_URL,
      BETTER_AUTH_SECRET: ENV.BETTER_AUTH_SECRET,
      CORS_ORIGIN: ENV.CORS_ORIGIN,
      GOOGLE_CLIENT_ID: ENV.GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET: ENV.GOOGLE_CLIENT_SECRET,
      ALLOWED_EMAILS: "boss@example.com",
    },
    db,
  );
  const restrictedApp = createApp({ db, auth: restricted, storage, baseUrl });
  const get = (path: string, cookie: string) =>
    restrictedApp.handle(new Request(`${baseUrl}${path}`, { headers: { cookie } }));

  test("a non-allowlisted Google user signs up without a workspace and admin APIs refuse them", async () => {
    const guest = await createSignedInUser(restricted, { name: "Guest", email: "guest@x.test" });
    expect(await db.workspace.count({ where: { ownerId: guest.user.id } })).toBe(0);

    const me = await get("/api/me", guest.cookie);
    expect(me.status).toBe(200);
    expect(((await me.json()) as { workspace: unknown }).workspace).toBeNull();

    for (const path of [
      "/api/oauth-clients",
      "/api/forms/x/responses",
      "/api/forms/x/publication",
    ]) {
      const res = await get(path, guest.cookie);
      expect(res.status).toBe(403);
      expect(((await res.json()) as { code: string }).code).toBe("no_workspace");
    }
    expect(await db.workspace.count({ where: { ownerId: guest.user.id } })).toBe(0);
  });

  test("an allowlisted user gets a workspace, also on sign-in when they lack one", async () => {
    const boss = await createSignedInUser(restricted, { name: "Boss", email: "Boss@example.com" });
    expect(await db.workspace.count({ where: { ownerId: boss.user.id } })).toBe(1);

    await db.workspace.deleteMany({ where: { ownerId: boss.user.id } });
    await (await restricted.$context).internalAdapter.createSession(boss.user.id, false);
    expect(await db.workspace.count({ where: { ownerId: boss.user.id } })).toBe(1);
  });

  test("OAuth authorization is refused for a user without a workspace", async () => {
    const guest = await createSignedInUser(restricted, { name: "Guest", email: "guest@x.test" });
    const query = new URLSearchParams({
      client_id: "https://client.test/meta",
      response_type: "code",
      redirect_uri: "http://localhost:8123/callback",
      scope: "forms:read",
      state: "s",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
      resource: `${baseUrl}/mcp`,
    });
    const res = await get(`/api/auth/oauth2/authorize?${query}`, guest.cookie);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("no_workspace");
  });
});

describe("claiming a Response", () => {
  test("a valid token links the Response once; reuse is refused like a wrong token", async () => {
    const s = await published();
    const { claimToken, responseId } = await anonymousSubmit(s);
    const ada = await s.member("Ada");
    const bob = await s.member("Bob");

    const ok = await s.claim(claimToken, ada.cookie);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { responseId: string }).responseId).toBe(responseId);
    expect((await s.mine(ada.cookie)).items.map((i) => i.id)).toEqual([responseId]);

    const reused = await s.claim(claimToken, bob.cookie);
    const wrong = await s.claim("not-a-token", bob.cookie);
    expect(reused.status).toBe(404);
    expect(wrong.status).toBe(404);
    expect(await reused.text()).toBe(await wrong.text());
    expect((await s.mine(bob.cookie)).total).toBe(0);
  });

  test("an expired token is refused and the Response stays unlinked", async () => {
    const s = await published();
    const { claimToken, responseId } = await anonymousSubmit(s);
    await db.response.update({
      where: { id: responseId },
      data: { claimExpiresAt: new Date(Date.now() - 1000) },
    });
    const ada = await s.member("Ada");
    expect((await s.claim(claimToken, ada.cookie)).status).toBe(404);
    expect((await s.mine(ada.cookie)).total).toBe(0);
  });

  test("claiming needs a session", async () => {
    const s = await published();
    const { claimToken } = await anonymousSubmit(s);
    expect((await s.claim(claimToken, null)).status).toBe(401);
  });

  test("the claim token is valid for 7 days and only its hash is stored", async () => {
    const s = await published();
    const { claimToken, responseId } = await anonymousSubmit(s);
    const row = await db.response.findUniqueOrThrow({ where: { id: responseId } });
    expect(row.claimTokenHash).not.toBe(claimToken);
    const days = (row.claimExpiresAt!.getTime() - row.submittedAt.getTime()) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThan(7.01);
  });
});

describe("answering as a Member", () => {
  test("a signed-in start links the Response on submit, with no claim needed", async () => {
    const s = await published();
    const ada = await s.member("Ada");
    const { token } = await s.start(ada.cookie);
    await s.save(token, { q_name: "Ada" });
    const { responseId, claimToken } = await s.submit(token);
    expect((await s.mine(ada.cookie)).items.map((i) => i.id)).toEqual([responseId]);
    const bob = await s.member("Bob");
    expect((await s.claim(claimToken, bob.cookie)).status).toBe(404);
  });

  test("an unsent Form resumes on another device with its answers", async () => {
    const s = await published();
    const ada = await s.member("Ada");
    const first = await s.start(ada.cookie);
    await s.save(first.token, { q_name: "half" });

    const other = await s.start(ada.cookie); // a second device holds no token
    expect(other.answers).toEqual({ q_name: "half" });
    expect(await db.partialResponse.count()).toBe(1);
    expect((await s.load(other.token)).status).toBe(200);

    const same = await s.start(ada.cookie, other.token); // same device keeps its token
    expect(same.token).toBe(other.token);

    const bob = await s.member("Bob");
    expect((await s.start(bob.cookie)).answers).toEqual({});
    expect((await s.start(null)).answers).toEqual({});
  });

  test("the resume endpoint hands a Member's unsent Form to a new device, and 404s without one", async () => {
    const s = await published();
    const ada = await s.member("Ada");
    const resume = (cookie: string | null, token?: string) =>
      s.req(`/api/me/forms/${s.form.slug}/resume`, post(token ? { token } : undefined), cookie);
    expect((await resume(ada.cookie)).status).toBe(404);
    expect((await resume(null)).status).toBe(401);

    const first = await s.start(ada.cookie);
    await s.save(first.token, { q_name: "half" });
    const res = await resume(ada.cookie);
    expect(res.status).toBe(200);
    const resumed = (await res.json()) as { token: string; answers: Record<string, unknown> };
    expect(resumed.answers).toEqual({ q_name: "half" });
    expect((await s.load(resumed.token)).status).toBe(200);
  });

  test("a signed-in submit links a Partial response that was started signed out", async () => {
    const s = await published();
    const { token } = await s.start(null);
    await s.save(token, { q_name: "Ada" });
    const ada = await s.member("Ada");
    const { responseId } = await s.submit(token, ada.cookie);
    expect((await s.mine(ada.cookie)).items.map((i) => i.id)).toEqual([responseId]);
  });

  test("unsent Forms are listed for the Member only", async () => {
    const s = await published();
    const ada = await s.member("Ada");
    const bob = await s.member("Bob");
    await s.start(ada.cookie);
    const list = async (cookie: string) =>
      (await (await s.req("/api/me/partials", {}, cookie)).json()) as { slug: string }[];
    expect((await list(ada.cookie)).map((p) => p.slug)).toEqual([s.form.slug]);
    expect(await list(bob.cookie)).toEqual([]);
  });
});

describe("Member API", () => {
  test("lists only own Responses with Form title and Version, newest first, paged", async () => {
    const s = await published();
    const ada = await s.member("Ada");
    const bob = await s.member("Bob");
    const ids: string[] = [];
    for (const name of ["one", "two", "three"]) {
      const { token } = await s.start(ada.cookie);
      await s.save(token, { q_name: name });
      ids.push((await s.submit(token)).responseId);
    }
    const { token } = await s.start(bob.cookie);
    await s.save(token, { q_name: "bob" });
    const bobs = (await s.submit(token)).responseId;

    type Page = { total: number; items: { id: string; formTitle: string }[] };
    const page = (await (await s.req("/api/me/responses?limit=2", {}, ada.cookie)).json()) as Page;
    expect(page.total).toBe(3);
    expect(page.items.map((i) => i.id)).toEqual([ids[2]!, ids[1]!]);
    expect(page.items[0]).toMatchObject({
      formTitle: "Survey",
      versionNumber: 1,
      slug: s.form.slug,
    });
    const rest = (await (await s.req("/api/me/responses?offset=2", {}, ada.cookie)).json()) as Page;
    expect(rest.items.map((i) => i.id)).toEqual([ids[0]!]);
    expect((await s.mine(bob.cookie)).items.map((i) => i.id)).toEqual([bobs]);
    expect((await s.req("/api/me/responses", {})).status).toBe(401);
  });

  test("one Response comes with its pinned Version; another Member's is a 404", async () => {
    const s = await published();
    const ada = await s.member("Ada");
    const bob = await s.member("Bob");
    const { token } = await s.start(ada.cookie);
    await s.save(token, { q_name: "Ada" });
    const { responseId } = await s.submit(token);

    const res = await s.req(`/api/me/responses/${responseId}`, {}, ada.cookie);
    expect(res.status).toBe(200);
    const detail = (await res.json()) as {
      answers: Record<string, unknown>;
      document: { title: string };
      versionNumber: number;
    };
    expect(detail.answers).toEqual({ q_name: "Ada" });
    expect(detail.document.title).toBe("Survey");
    expect(detail.versionNumber).toBe(1);
    expect((await s.req(`/api/me/responses/${responseId}`, {}, bob.cookie)).status).toBe(404);
  });

  test("files are reachable through the Member route for the owner only", async () => {
    const s = await published();
    const ada = await s.member("Ada");
    const bob = await s.member("Bob");
    const { token } = await s.start(ada.cookie);
    await s.save(token, { q_name: "Ada" });
    const body = "hello file";
    const requested = (await (
      await s.requestUpload(token, {
        questionId: "q_doc",
        filename: "a.txt",
        contentType: "text/plain",
        size: body.length,
      })
    ).json()) as { fileId: string; uploadUrl: string; contentType: string };
    await fetch(requested.uploadUrl, {
      method: "PUT",
      headers: { "content-type": requested.contentType },
      body,
    });
    expect((await s.completeUpload(token, requested.fileId)).status).toBe(200);
    await s.save(token, { q_name: "Ada", q_doc: [requested.fileId] });
    const { responseId } = await s.submit(token);

    const detail = (await (
      await s.req(`/api/me/responses/${responseId}`, {}, ada.cookie)
    ).json()) as {
      files: { fileId: string; url: string; filename: string }[];
    };
    expect(detail.files).toHaveLength(1);
    const { url } = detail.files[0]!;
    const redirect = await s.req(url, { redirect: "manual" }, ada.cookie);
    expect(redirect.status).toBe(302);
    expect(await (await fetch(redirect.headers.get("location")!)).text()).toBe(body);
    expect((await s.req(url, {}, bob.cookie)).status).toBe(404);
    expect((await s.req(url, {})).status).toBe(401);
  });
});

describe("privacy towards the admin", () => {
  test("no admin API shows the member id", async () => {
    const s = await published();
    const ada = await s.member("Ada");
    const { token } = await s.start(ada.cookie);
    await s.save(token, { q_name: "Ada" });
    const { responseId } = await s.submit(token);
    const anon = await anonymousSubmit(s, "Zed");

    const admin = (path: string) => s.req(path, {}, s.cookie).then((r) => r.text());
    const bodies = [
      await admin(`/api/forms/${s.form.id}/responses`),
      await admin(`/api/forms/${s.form.id}/responses/${responseId}`),
      await admin(`/api/forms/${s.form.id}/responses/${anon.responseId}`),
      await admin(`/api/forms/${s.form.id}/responses.csv`),
    ];
    for (const body of bodies) {
      expect(body).not.toContain(ada.user.id);
      expect(body).not.toContain("memberUserId");
      expect(body).not.toContain("claimTokenHash");
    }
    expect(bodies[0]).toContain("Ada");
  });
});
