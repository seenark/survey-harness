import { isPublicRoutableHost } from "@better-auth/core/utils/host";
import { afterAll, beforeEach, describe, expect, test } from "bun:test";

import { createApp } from "./app";
import {
  contrastWarning,
  fetchImage,
  imageFetchOptions,
  type ImageFetchOptions,
} from "./domain/branding";
import { mcpClient } from "./mcp/test-client";
import { ENV } from "./env.server";
import { auth, db, storage } from "./services";
import { createSignedInUser, issueMcpAccessToken, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
const app = createApp({ db, auth, storage, baseUrl });

beforeEach(async () => {
  // The images are served from localhost; the network guard is tested in its own describe.
  imageFetchOptions.allowPrivateNetwork = true;
  await resetDb(db);
});

const logoOps = (imageId: string) => [{ type: "set_form", logo: { image: imageId } }];

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (size = 64) => {
  const bytes = new Uint8Array(size);
  bytes.set(PNG_HEAD);
  new DataView(bytes.buffer).setUint32(16, 8); // IHDR width
  new DataView(bytes.buffer).setUint32(20, 6); // IHDR height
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
      return new Response(png(5 * 1024 * 1024 + 1), { headers: { "content-type": "image/png" } });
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
  const client = mcpClient(app, baseUrl, accessToken);
  const created = await client.call("create_form", { title: "S" });
  return { ...signedIn, client, formId: created.data.formId as string };
}

const draft = async (formId: string) =>
  (await db.draft.findUniqueOrThrow({ where: { formId } })).document as Record<string, any>;

/** The stored file behind the Form's logo: logo.image names an entry of the image library. */
async function logoFileId(formId: string): Promise<string> {
  const doc = await draft(formId);
  return doc.images.find((i: { id: string }) => i.id === doc.logo.image).fileId;
}

describe("branding tools", () => {
  test("edit_form set_form merges the theme into the Draft and records a Revision per call", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    const ok = await client.call("edit_form", {
      formId,
      ops: [{ type: "set_form", theme: { brandColor: "#dc2626", roundness: "large" } }],
    });
    expect(ok.isError).toBe(false);
    expect((await draft(formId)).theme).toMatchObject({
      brandColor: "#dc2626",
      roundness: "large",
      textColor: "#1c1c1e",
    });

    await client.call("edit_form", {
      formId,
      ops: [{ type: "set_form", theme: { textColor: "#777777", background: "#888888" } }],
    });
    expect((await draft(formId)).theme).toMatchObject({
      brandColor: "#dc2626",
      textColor: "#777777",
      background: "#888888",
    });
    expect(await db.revision.count({ where: { formId, authorKind: "ai" } })).toBe(2);
  });

  test("edit_form with a low-contrast theme warns the AI in its result", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    const low = await client.call("edit_form", {
      formId,
      ops: [{ type: "set_form", theme: { textColor: "#777777", background: "#888888" } }],
    });
    expect(low.data.notes.join(" ")).toContain("Low contrast");
    const ok = await client.call("edit_form", {
      formId,
      ops: [{ type: "set_form", theme: { textColor: "#000000", background: "#ffffff" } }],
    });
    expect(ok.data.notes).toBeUndefined();
  });

  test("contrastWarning flags text that is hard to read on its background", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    await client.call("edit_form", {
      formId,
      ops: [{ type: "set_form", theme: { textColor: "#777777", background: "#888888" } }],
    });
    expect(contrastWarning((await draft(formId)) as never)).toContain("contrast");
    await client.call("edit_form", {
      formId,
      ops: [{ type: "set_form", theme: { textColor: "#000000", background: "#ffffff" } }],
    });
    expect(contrastWarning((await draft(formId)) as never)).toBeNull();
  });

  test("set_form welcome and ending update the Draft; null removes them", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    await client.call("edit_form", {
      formId,
      ops: [
        { type: "set_form", welcome: { title: "Hello", body: "Two minutes", buttonLabel: "Go" } },
      ],
    });
    await client.call("edit_form", {
      formId,
      ops: [{ type: "set_form", ending: { title: "Thanks" } }],
    });
    let doc = await draft(formId);
    expect(doc.welcome).toEqual({ title: "Hello", body: "Two minutes", buttonLabel: "Go" });
    expect(doc.ending).toEqual({ title: "Thanks" });
    expect(await db.revision.count({ where: { formId } })).toBe(2);

    await client.call("edit_form", { formId, ops: [{ type: "set_form", welcome: null }] });
    doc = await draft(formId);
    expect(doc.welcome).toBeUndefined();
  });

  test("add_image stores a PNG from a URL, set_form makes it the logo, and the public route serves it", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    const added = await client.call("add_image", { formId, url: img("/logo.png") });
    expect(added.isError).toBe(false);
    const set = await client.call("edit_form", { formId, ops: logoOps(added.data.imageId) });
    expect(set.isError).toBe(false);
    const fileId = await logoFileId(formId);
    expect(await storage.size(`logos/${fileId}`)).toBe(64);
    expect(await db.revision.count({ where: { formId } })).toBe(2);

    expect((await draft(formId)).images[0]).toMatchObject({ width: 8, height: 6 });
    const res = await app.handle(new Request(`${baseUrl}/api/public/images/${fileId}`));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect((await res.arrayBuffer()).byteLength).toBe(64);
  });

  test("add_image refuses SVG, oversized, mislabelled and missing images", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    for (const path of ["/logo.svg", "/huge.png", "/fake.png", "/missing.png"]) {
      const result = await client.call("add_image", { formId, url: img(path) });
      expect(result.isError, path).toBe(true);
    }
    const svg = await client.call("add_image", { formId, url: img("/logo.svg") });
    expect(svg.data.error).toContain("SVG");
    expect((await draft(formId)).images ?? []).toEqual([]);
    expect(await db.revision.count({ where: { formId } })).toBe(0);
  });

  test("public image route 404s for unknown or malformed ids", async () => {
    for (const id of ["AAAAAAAAAAAAAAAAAAAAAA", "x", "..%2Fsecret"]) {
      const res = await app.handle(new Request(`${baseUrl}/api/public/images/${id}`));
      expect(res.status).toBe(404);
    }
  });
});

describe("add_image network guard", () => {
  beforeEach(() => {
    imageFetchOptions.allowPrivateNetwork = false;
  });

  test("refuses loopback, private, metadata, localhost, odd ports and non-http schemes", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    const urls = [
      "http://127.0.0.1/logo.png",
      "http://10.1.2.3/logo.png",
      "http://169.254.169.254/latest/meta-data/",
      "http://localhost/logo.png",
      "http://[::1]/logo.png",
      "http://[::ffff:127.0.0.1]/logo.png",
      `http://127.0.0.1:${images.port}/logo.png`,
      "http://example.com:8301/logo.png",
      "file:///etc/passwd",
    ];
    for (const url of urls) {
      const result = await client.call("add_image", { formId, url });
      expect(result.isError, url).toBe(true);
      expect(result.data.error, url).toBeString();
    }
    expect((await draft(formId)).logo).toBeUndefined();
  });

  test("classifies addresses", () => {
    for (const a of [
      "0.1.2.3",
      "10.0.0.1",
      "100.64.0.1",
      "127.0.0.1",
      "169.254.1.1",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "224.0.0.1",
      "::",
      "::1",
      "fe80::1",
      "fc00::1",
      "fd12:3456::1",
      "ff02::1",
      "::ffff:10.0.0.1",
      "::ffff:7f00:1",
      "198.18.0.1",
      "192.0.0.1",
      "2002:0a00:0001::1",
      "2001::1",
      "64:ff9b:1::1",
      "fec0::1",
    ]) {
      expect(isPublicRoutableHost(a), a).toBe(false);
    }
    for (const a of ["8.8.8.8", "93.184.216.34", "172.32.0.1", "100.63.0.1", "2606:4700::1111"]) {
      expect(isPublicRoutableHost(a), a).toBe(true);
    }
  });

  test("vets every redirect hop and connects to the vetted address", async () => {
    const seen: string[] = [];
    const options: ImageFetchOptions = {
      resolve: async (host) => (host === "cdn.test" ? ["93.184.216.34"] : ["10.0.0.5"]),
      fetch: (async (target: URL) => {
        seen.push(target.href);
        if (target.hostname === "93.184.216.34" && target.pathname === "/hop")
          return new Response(null, {
            status: 302,
            headers: { location: "http://internal.test/x" },
          });
        if (target.pathname === "/ok.png")
          return new Response(png(), { headers: { "content-type": "image/png" } });
        return new Response(null, { status: 302, headers: { location: "/hop" } });
      }) as unknown as typeof fetch,
    };
    const refused = await fetchImage("http://cdn.test/start", options);
    expect(refused.ok).toBe(false);
    expect(seen).toEqual(["http://93.184.216.34/start", "http://93.184.216.34/hop"]);

    const ok = await fetchImage("http://cdn.test/ok.png", options);
    expect(ok.ok).toBe(true);
  });

  test("pins https to the vetted address with the hostname as TLS server name, one resolution", async () => {
    let lookups = 0;
    const calls: { href: string; init: any }[] = [];
    const result = await fetchImage("https://cdn.test/ok.png", {
      resolve: async () => (lookups++, ["93.184.216.34"]),
      fetch: (async (target: URL, init: any) => {
        calls.push({ href: target.href, init });
        return new Response(png(), { headers: { "content-type": "image/png" } });
      }) as unknown as typeof fetch,
    });
    expect(result.ok).toBe(true);
    expect(lookups).toBe(1);
    expect(calls[0]!.href).toBe("https://93.184.216.34/ok.png");
    expect(calls[0]!.init.tls).toEqual({ serverName: "cdn.test" });
    expect(calls[0]!.init.headers.get("host")).toBe("cdn.test");
  });

  test("refuses a host when any resolved address is non-public", async () => {
    const result = await fetchImage("https://cdn.test/a.png", {
      resolve: async () => ["93.184.216.34", "198.18.0.5"],
      fetch: (async () => {
        throw new Error("must not connect");
      }) as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
  });

  test("gives up after 3 redirects", async () => {
    const result = await fetchImage("http://cdn.test/a", {
      resolve: async () => ["93.184.216.34"],
      fetch: (async () =>
        new Response(null, {
          status: 302,
          headers: { location: "/a" },
        })) as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false });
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
        headers: { origin: baseUrl, ...(cookie ? { cookie } : {}) },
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
    const fileId = await logoFileId(ada.formId);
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
    const huge = new File([png(5 * 1024 * 1024 + 1)], "l.png", { type: "image/png" });
    expect((await upload(ada.formId, ada.cookie, huge)).status).toBe(422);
    const ok = new File([png()], "l.png", { type: "image/png" });
    expect((await upload(ada.formId, null, ok)).status).toBe(401);
    expect((await upload(ada.formId, bob.cookie, ok)).status).toBe(404);
    expect((await draft(ada.formId)).logo).toBeUndefined();
  });
});
