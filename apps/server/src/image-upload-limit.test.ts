import { IMAGE_MAX_BYTES } from "@coforms/engine";
import { afterAll, beforeEach, describe, expect, test } from "bun:test";

import { createApp, MAX_REQUEST_BODY_BYTES } from "./app";
import { createForm } from "./domain/forms";
import { ENV } from "./env.server";
import { auth, db, storage } from "./services";
import { createSignedInUser, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
// A listening server, so Bun's own body limit is part of what is tested.
const app = createApp({ db, auth, storage, baseUrl }).listen(0);
afterAll(() => app.stop(true));

beforeEach(() => resetDb(db));

const png = (size: number) => {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  new DataView(bytes.buffer).setUint32(16, 8); // IHDR width
  new DataView(bytes.buffer).setUint32(20, 6); // IHDR height
  return bytes;
};

async function admin() {
  const { user, cookie } = await createSignedInUser(auth, {
    name: "Ada",
    email: "ada@example.com",
  });
  const workspace = await db.workspace.findUniqueOrThrow({ where: { ownerId: user.id } });
  const form = await createForm(db, { workspaceId: workspace.id, title: "S" });
  return { cookie, formId: form.id };
}

const post = (
  path: string,
  cookie: string,
  body: NonNullable<RequestInit["body"]>,
  headers: Record<string, string> = {},
) =>
  fetch(`http://localhost:${app.server!.port}${path}`, {
    method: "POST",
    headers: { cookie, origin: new URL(baseUrl).origin, ...headers },
    body,
  });

/** Sent without Content-Length. */
const chunked = (text: string) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });

const fileBody = (size: number) => {
  const body = new FormData();
  body.set("file", new File([png(size)], "a.png", { type: "image/png" }));
  return body;
};

describe.each(["images", "logo"])("POST /api/forms/:id/%s", (route) => {
  test("accepts an image of exactly the limit and refuses one byte more with a code", async () => {
    const { cookie, formId } = await admin();
    const path = `/api/forms/${formId}/${route}`;
    expect((await post(path, cookie, fileBody(IMAGE_MAX_BYTES))).status).toBe(200);
    const over = await post(path, cookie, fileBody(IMAGE_MAX_BYTES + 1));
    expect(over.status).toBe(422);
    expect(await over.json()).toMatchObject({ code: "image_too_large", params: { maxMb: 5 } });
  });
});

test("other routes stay at 3 MB, with or without Content-Length", async () => {
  const { cookie, formId } = await admin();
  const path = `/api/forms/${formId}/comments`;
  const json = { "content-type": "application/json" };
  const body = JSON.stringify({ body: "x".repeat(MAX_REQUEST_BODY_BYTES) });
  expect((await post(path, cookie, body, json)).status).toBe(413);
  expect((await post(path, cookie, chunked(body), json)).status).toBe(413);
  const small = chunked(JSON.stringify({ body: "hi" }));
  expect((await post(path, cookie, small, json)).status).toBe(200);
});
