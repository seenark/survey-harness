import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { createApp } from "./app";
import { ENV } from "./env.server";
import { auth, db, storage } from "./services";
import { createSignedInUser, issueMcpAccessToken, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
const app = createApp({ db, auth, storage, baseUrl });

beforeEach(() => resetDb(db));

type Tool = { content: { type: string; text?: string }[]; isError?: boolean };
const payload = (result: unknown) =>
  JSON.parse((result as Tool).content[0]!.text!) as Record<string, any>;

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (size = 64) => {
  const bytes = new Uint8Array(size);
  bytes.set(PNG_HEAD);
  return bytes;
};

const images = Bun.serve({
  port: 0,
  fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/logo.png")
      return new Response(png(), { headers: { "content-type": "image/png" } });
    if (path === "/logo.svg") {
      return new Response("<svg xmlns='http://www.w3.org/2000/svg'/>", {
        headers: { "content-type": "image/svg+xml" },
      });
    }
    if (path === "/fake.png") {
      return new Response("<html>not an image</html>", {
        headers: { "content-type": "image/png" },
      });
    }
    if (path === "/huge.png") {
      return new Response(png(2 * 1024 * 1024 + 1), { headers: { "content-type": "image/png" } });
    }
    return new Response("nope", { status: 404 });
  },
});
afterAll(() => images.stop(true));
const img = (path: string) => `http://localhost:${images.port}${path}`;

async function user(name: string, email: string) {
  const signedIn = await createSignedInUser(auth, { name, email });
  const { accessToken } = await issueMcpAccessToken(app, db, {
    cookie: signedIn.cookie,
    clientName: "Claude",
    baseUrl,
  });
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      fetch: (input, init) =>
        Promise.resolve(app.handle(new Request(input instanceof URL ? input.href : input, init))),
      requestInit: { headers: { authorization: `Bearer ${accessToken}` } },
    }),
  );
  const created = payload(
    await client.callTool({ name: "create_form", arguments: { title: "S" } }),
  );
  return { ...signedIn, client, formId: created.formId as string };
}

const draft = async (formId: string) =>
  (await db.draft.findUniqueOrThrow({ where: { formId } })).document as Record<string, any>;

describe("branding tools", () => {
  test("set_theme merges into the Draft, records a Revision and warns about low contrast", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    const ok = payload(
      await client.callTool({
        name: "set_theme",
        arguments: { formId, theme: { brandColor: "#dc2626", roundness: "large" } },
      }),
    );
    expect(ok.warnings).toBeUndefined();
    expect((await draft(formId)).theme).toMatchObject({
      brandColor: "#dc2626",
      roundness: "large",
      textColor: "#111827",
    });

    const low = payload(
      await client.callTool({
        name: "set_theme",
        arguments: { formId, theme: { textColor: "#777777", background: "#888888" } },
      }),
    );
    expect(low.warnings[0]).toContain("contrast");
    expect(await db.revision.count({ where: { formId, authorKind: "ai" } })).toBe(2);
  });

  test("set_welcome and set_ending update the Draft; null removes them", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    await client.callTool({
      name: "set_welcome",
      arguments: { formId, welcome: { title: "Hello", body: "Two minutes", buttonLabel: "Go" } },
    });
    await client.callTool({
      name: "set_ending",
      arguments: { formId, ending: { title: "Thanks" } },
    });
    let doc = await draft(formId);
    expect(doc.welcome).toEqual({ title: "Hello", body: "Two minutes", buttonLabel: "Go" });
    expect(doc.ending).toEqual({ title: "Thanks" });
    expect(await db.revision.count({ where: { formId } })).toBe(2);

    await client.callTool({ name: "set_welcome", arguments: { formId, welcome: null } });
    doc = await draft(formId);
    expect(doc.welcome).toBeUndefined();
  });

  test("set_logo stores a PNG from a URL and the public route redirects to it", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    const result = await client.callTool({
      name: "set_logo",
      arguments: { formId, imageUrl: img("/logo.png") },
    });
    expect((result as Tool).isError).toBeFalsy();
    const fileId = (await draft(formId)).logo.fileId as string;
    expect(await storage.size(`logos/${fileId}`)).toBe(64);
    expect(await db.revision.count({ where: { formId } })).toBe(1);

    const res = await app.handle(new Request(`${baseUrl}/api/public/logos/${fileId}`));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain(`logos/${fileId}`);
  });

  test("set_logo refuses SVG, oversized, mislabelled and missing images", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    for (const path of ["/logo.svg", "/huge.png", "/fake.png", "/missing.png"]) {
      const result = await client.callTool({
        name: "set_logo",
        arguments: { formId, imageUrl: img(path) },
      });
      expect((result as Tool).isError).toBe(true);
    }
    const svg = payload(
      await client.callTool({
        name: "set_logo",
        arguments: { formId, imageUrl: img("/logo.svg") },
      }),
    );
    expect(svg.error).toContain("SVG");
    expect((await draft(formId)).logo).toBeUndefined();
    expect(await db.revision.count({ where: { formId } })).toBe(0);
  });

  test("public logo route 404s for unknown or malformed ids", async () => {
    for (const id of ["AAAAAAAAAAAAAAAAAAAAAA", "x", "..%2Fsecret"]) {
      const res = await app.handle(new Request(`${baseUrl}/api/public/logos/${id}`));
      expect(res.status).toBe(404);
    }
  });
});

describe("admin logo upload", () => {
  const upload = (formId: string, cookie: string | null, file: File) => {
    const body = new FormData();
    body.set("file", file);
    return app.handle(
      new Request(`${baseUrl}/api/forms/${formId}/logo`, {
        method: "POST",
        body,
        headers: cookie ? { cookie } : {},
      }),
    );
  };

  test("stores the image and sets it on the Draft with an admin Revision", async () => {
    const ada = await user("Ada", "ada@example.com");
    const res = await upload(
      ada.formId,
      ada.cookie,
      new File([png()], "l.png", { type: "image/png" }),
    );
    expect(res.status).toBe(200);
    const fileId = (await draft(ada.formId)).logo.fileId as string;
    expect(await storage.size(`logos/${fileId}`)).toBe(64);
    const revision = await db.revision.findFirstOrThrow({ where: { formId: ada.formId } });
    expect(revision.authorKind).toBe("admin");
    expect(revision.authorLabel).toBe("Ada");
  });

  test("rejects SVG, oversized files, anonymous callers and other workspaces", async () => {
    const ada = await user("Ada", "ada@example.com");
    const bob = await user("Bob", "bob@example.com");
    const svg = new File(["<svg/>"], "l.svg", { type: "image/svg+xml" });
    expect((await upload(ada.formId, ada.cookie, svg)).status).toBe(422);
    const huge = new File([png(2 * 1024 * 1024 + 1)], "l.png", { type: "image/png" });
    expect((await upload(ada.formId, ada.cookie, huge)).status).toBe(422);
    const ok = new File([png()], "l.png", { type: "image/png" });
    expect((await upload(ada.formId, null, ok)).status).toBe(401);
    expect((await upload(ada.formId, bob.cookie, ok)).status).toBe(404);
    expect((await draft(ada.formId)).logo).toBeUndefined();
  });
});
