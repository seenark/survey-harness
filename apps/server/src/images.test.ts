import { beforeEach, describe, expect, test } from "bun:test";

import { applyDraftOperations } from "./domain/forms";
import { runCleanup } from "./jobs/cleanup";
import { baseUrl, setupForm } from "./public-test-support";
import { db, storage } from "./services";
import { resetDb } from "./test-support";

beforeEach(() => resetDb(db));

const png = (size = 64, width = 8, height = 6) => {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
};

async function setup() {
  const s = await setupForm([{ id: "q_name", type: "text", title: "Name", required: true }]);
  const admin = (path: string, init: RequestInit = {}) =>
    s.req(path, { ...init, headers: { origin: baseUrl, ...(init.headers as object) } }, s.cookie);
  const upload = (file: File, anonymous = false) => {
    const body = new FormData();
    body.set("file", file);
    return s.req(
      `/api/forms/${s.form.id}/images`,
      { method: "POST", body, headers: { origin: baseUrl } },
      anonymous ? null : s.cookie,
    );
  };
  const uploadPng = async (...args: Parameters<typeof png>) => {
    const res = await upload(new File([png(...args)], "a.png", { type: "image/png" }));
    expect(res.status).toBe(200);
    const { images } = (await res.json()) as { images: { id: string; fileId: string }[] };
    return images[images.length - 1]!;
  };
  const apply = (ops: unknown[]) =>
    applyDraftOperations(db, {
      workspaceId: s.workspace.id,
      formId: s.form.id,
      ops: ops as never,
      actor: { kind: "admin", label: "test" },
    });
  const remove = (imageId: string) =>
    admin(`/api/forms/${s.form.id}/images/${imageId}`, { method: "DELETE" });
  return { ...s, admin, upload, uploadPng, apply, remove };
}

describe("image library", () => {
  test("upload adds the image to the Draft with an admin Revision and lists it", async () => {
    const s = await setup();
    const image = await s.uploadPng();
    const list = (await (await s.admin(`/api/forms/${s.form.id}/images`)).json()) as any;
    expect(list.images).toEqual([{ id: image.id, fileId: image.fileId, width: 8, height: 6 }]);
    const revision = await db.revision.findFirstOrThrow({
      where: { formId: s.form.id },
      orderBy: { number: "desc" },
    });
    expect(revision.authorKind).toBe("admin");
    expect(revision.operations).toMatchObject([{ type: "add_image", ids: [image.id] }]);
    expect(await db.activityEntry.count({ where: { formId: s.form.id, kind: "add_image" } })).toBe(
      1,
    );
  });

  test("refuses SVG, oversized, unreadable and anonymous uploads", async () => {
    const s = await setup();
    const svg = new File(["<svg/>"], "a.svg", { type: "image/svg+xml" });
    expect((await s.upload(svg)).status).toBe(422);
    const huge = new File([png(5 * 1024 * 1024 + 1)], "a.png", { type: "image/png" });
    expect((await s.upload(huge)).status).toBe(422);
    const noSize = new File([png(64, 0, 0)], "a.png", { type: "image/png" });
    expect((await s.upload(noSize)).status).toBe(422);
    const truncated = new File([png().slice(0, 12)], "a.png", { type: "image/png" });
    expect((await s.upload(truncated)).status).toBe(422);
    const ok = new File([png()], "a.png", { type: "image/png" });
    expect((await s.upload(ok, true)).status).toBe(401);
    expect(((await db.draft.findFirstOrThrow()).document as any).images).toBeUndefined();
    const five = new File([png(5 * 1024 * 1024)], "a.png", { type: "image/png" });
    expect((await s.upload(five)).status).toBe(200);
  });

  test("removal is refused with the referencing ids while the image is used", async () => {
    const s = await setup();
    const image = await s.uploadPng();
    const used = await s.apply([
      { type: "set_form", cover: { image: image.id, alt: "Cover" } },
      {
        type: "add_item",
        parentId: "s_main",
        item: { type: "image", id: "i_banner", image: image.id, alt: "Banner" },
      },
      {
        type: "add_item",
        parentId: "s_main",
        item: {
          type: "single_choice",
          id: "q_pick",
          title: "Pick",
          options: [{ value: "a", label: "A", image: image.id }],
        },
      },
    ]);
    expect(used.ok).toBe(true);

    const refused = await s.remove(image.id);
    expect(refused.status).toBe(409);
    const body = (await refused.json()) as any;
    expect(body.code).toBe("image_in_use");
    expect([...body.items].sort()).toEqual(["cover", "i_banner", "q_pick"]);
    expect(
      (await db.draft.findUniqueOrThrow({ where: { formId: s.form.id } })).document,
    ).toMatchObject({
      images: [{ id: image.id }],
    });

    await s.apply([
      { type: "set_form", cover: null },
      { type: "delete_item", id: "i_banner" },
      { type: "delete_item", id: "q_pick" },
    ]);
    const removed = await s.remove(image.id);
    expect(removed.status).toBe(200);
    expect(((await removed.json()) as any).images).toEqual([]);
    expect((await s.remove(image.id)).status).toBe(404);
  });

  test("public route serves only files in the library of a Draft or Version", async () => {
    const s = await setup();
    const image = await s.uploadPng();
    const stray = "strayfile1234";
    await storage.write(`logos/${stray}`, png(), "image/png");
    const get = (id: string) => s.req(`/api/public/images/${id}`);

    const res = await get(image.fileId);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("max-age=31536000");
    expect((await res.arrayBuffer()).byteLength).toBe(64);
    expect((await get(stray)).status).toBe(404);

    await s.publishForm();
    await s.remove(image.id); // gone from the Draft, still in the published Version
    expect((await get(image.fileId)).status).toBe(200);
    await storage.delete(`logos/${stray}`);
  });

  test("cleanup keeps files referenced by the Draft, a Revision or a Version and removes orphans", async () => {
    const s = await setup();
    const inDraft = await s.uploadPng();
    const inVersion = await s.uploadPng();
    await s.publishForm();
    await s.remove(inVersion.id); // still in the Version and older Revisions
    const inRevisionOnly = await s.uploadPng();
    await s.remove(inRevisionOnly.id); // Version predates it; only Revisions list it
    const orphan = "orphanfile1234";
    await storage.write(`logos/${orphan}`, png(), "image/png");

    await runCleanup({ db, storage, now: new Date(Date.now() + 2 * 3_600_000) });
    for (const image of [inDraft, inVersion, inRevisionOnly]) {
      expect(await storage.size(`logos/${image.fileId}`)).not.toBeNull();
    }
    expect(await storage.size(`logos/${orphan}`)).toBeNull();
  });
});

describe("current section of a PartialResponse", () => {
  test("save stores sectionId; resume returns it; a start has none", async () => {
    const s = await setupForm([{ id: "q_name", type: "text", title: "Name", required: true }]);
    await s.publishForm();
    const started = await s.startPartial();
    expect(((await (await s.load(started.token)).json()) as any).sectionId).toBeNull();

    const res = await s.req(`/api/public/partials/${started.token}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answers: { q_name: "Ada" }, sectionId: "s_main" }),
    });
    expect(res.status).toBe(200);
    const view = (await (await s.load(started.token)).json()) as any;
    expect(view.sectionId).toBe("s_main");

    // A save without sectionId keeps the stored one.
    expect((await s.save(started.token, { q_name: "Ada L" })).status).toBe(200);
    expect(((await (await s.load(started.token)).json()) as any).sectionId).toBe("s_main");
  });

  test("a sectionId that is not a Section of the Version is refused and nothing is saved", async () => {
    const s = await setupForm([{ id: "q_name", type: "text", title: "Name", required: true }]);
    await s.publishForm();
    const started = await s.startPartial();
    const res = await s.req(`/api/public/partials/${started.token}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answers: { q_name: "Ada" }, sectionId: "s_nope" }),
    });
    expect(res.status).toBe(400);
    const view = (await (await s.load(started.token)).json()) as any;
    expect(view.answers).toEqual({});
    expect(view.sectionId).toBeNull();
  });
});
