import { beforeEach, describe, expect, test } from "bun:test";
import type { Database } from "@coforms/db";

import { createApp } from "./app";
import { cleanText } from "./clean-text";
import { mcpClient } from "./mcp/test-client";
import { app, baseUrl, setupForm } from "./public-test-support";
import { auth, db, storage } from "./services";
import { issueMcpAccessToken, resetDb } from "./test-support";

beforeEach(() => resetDb(db));

const NUL = "\u0000";
const LONE = "\ud800";
const GOOD = "ภาษาไทย 日本語 👨‍👩‍👧‍👦 😀";
const textQuestion = (id: string) => ({ id, type: "text", title: id });
const internalError = { error: "Internal server error" };

describe("cleanText", () => {
  test("removes NUL and lone surrogates from keys and values at any depth", () => {
    expect(
      cleanText<unknown>({ [`k${NUL}`]: [{ [`${LONE}deep`]: `a${NUL}b\udc00c${LONE}` }] }),
    ).toEqual({ k: [{ deep: "abc" }] });
  });

  test("keeps valid text, and hands back the same object", () => {
    const value = { answers: [GOOD, { n: 1, none: null, yes: true }] };
    expect(cleanText(value)).toBe(value);
    expect(value.answers[0]).toBe(GOOD);
  });

  test("the last colliding key wins, and __proto__ stays plain data", () => {
    const out = cleanText<Record<string, unknown>>(
      JSON.parse(`{"a":1,"a\\u0000":2,"__pro\\u0000to__":{"polluted":true}}`),
    );
    expect(out.a).toBe(2);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(Object.keys(out)).toEqual(["a", "__proto__"]);
  });
});

describe("broken characters over HTTP", () => {
  test("a saved answer loads back without them, other text unchanged", async () => {
    const s = await setupForm([textQuestion("q_name"), textQuestion("q_more")]);
    await s.publishForm();
    const { token } = await s.startPartial();
    const res = await s.save(token, { [`q_name${NUL}`]: `a${NUL}b${LONE}`, q_more: GOOD });
    expect(res.status).toBe(200);
    const view = (await (await s.load(token)).json()) as { answers: unknown };
    expect(view.answers).toEqual({ q_name: "ab", q_more: GOOD });
  });

  test("admin text edits and MCP edit_form save without them", async () => {
    const s = await setupForm([textQuestion("q_name")]);
    const patched = await s.req(
      `/api/forms/${s.form.id}/draft/text`,
      {
        method: "PATCH",
        headers: { origin: baseUrl, "content-type": "application/json" },
        body: JSON.stringify({
          edits: [
            { id: "q_name", field: "title", from: "q_name", value: `Na${NUL}me${LONE} ${GOOD}` },
          ],
        }),
      },
      s.cookie,
    );
    expect(patched.status).toBe(200);

    const { accessToken } = await issueMcpAccessToken(app, db, {
      cookie: s.cookie,
      clientName: "AI",
      baseUrl,
    });
    const client = mcpClient(app, baseUrl, accessToken);
    const edited = await client.call("edit_form", {
      formId: s.form.id,
      ops: [
        {
          type: "add_item",
          parentId: "s_main",
          item: { id: "q_ai", type: "text", title: `A${NUL}I${LONE} ${GOOD}` },
        },
      ],
    });
    expect(edited.isError).toBe(false);
    const read = await client.call("get_form", { formId: s.form.id, ids: ["q_name", "q_ai"] });
    expect(read.data.items.q_name.title).toBe(`Name ${GOOD}`);
    expect(read.data.items.q_ai.title).toBe(`AI ${GOOD}`);

    const outOfRange = await client.call("revert", { formId: s.form.id, revision: 3_000_000_000 });
    expect(outOfRange.isError).toBe(true);
    expect(outOfRange.text).not.toContain("internal_error");
  });

  test("an address holding NUL answers 404", async () => {
    const s = await setupForm([textQuestion("q_name")]);
    for (const path of [
      "/api/public/forms/a%00b",
      "/api/public/partials/a%00b",
      "/api/forms/a%00b",
    ]) {
      expect((await s.req(path, undefined, s.cookie)).status).toBe(404);
    }
  });

  test("a Revision number outside the integer range is invalid input", async () => {
    const s = await setupForm([textQuestion("q_name")]);
    for (const n of ["3000000000", "0", "1.5"]) {
      const res = await s.req(
        `/api/forms/${s.form.id}/revisions/${n}/revert`,
        { method: "POST", headers: { origin: baseUrl } },
        s.cookie,
      );
      expect(res.status).toBe(422);
    }
  });
});

describe("unexpected errors", () => {
  // Every query on this database throws a TypeError naming the missing model.
  const broken = createApp({ db: {} as Database, auth, storage, baseUrl });

  test("answer 500 with a fixed body", async () => {
    const res = await broken.handle(new Request(`${baseUrl}/api/public/forms/any`));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual(internalError);
  });

  test("leave unknown addresses and unreadable bodies with their own status", async () => {
    const missing = await app.handle(new Request(`${baseUrl}/api/nothing`));
    expect(missing.status).toBe(404);
    const unreadable = await app.handle(
      new Request(`${baseUrl}/api/public/partials/x`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: "{",
      }),
    );
    expect(unreadable.status).toBe(400);
    expect(await unreadable.text()).not.toContain("    at ");
  });
});
