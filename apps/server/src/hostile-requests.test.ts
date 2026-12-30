import { beforeEach, describe, expect, test } from "bun:test";

import { MAX_REQUEST_BODY_BYTES } from "./app";
import { app, baseUrl, setupForm } from "./public-test-support";
import { db } from "./services";
import { issueMcpAccessToken, resetDb } from "./test-support";

beforeEach(() => resetDb(db));

/** Requests found by fuzzing that answered 500. */
const setup = () => setupForm([{ id: "q_name", type: "text", title: "q_name" }]);
const DEEP = "[".repeat(200_000) + "]".repeat(200_000);

describe("requests that must be refused, not crash", () => {
  test("a JSON body nested too deeply", async () => {
    const s = await setup();
    await s.publishForm();
    const { token } = await s.startPartial();
    expect(DEEP.length).toBeLessThan(MAX_REQUEST_BODY_BYTES);
    const res = await s.req(`/api/public/partials/${token}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: `{"answers":{"q_name":${DEEP}}}`,
    });
    expect(res.status).toBe(400);

    const { accessToken } = await issueMcpAccessToken(app, db, {
      cookie: s.cookie,
      clientName: "AI",
      baseUrl,
    });
    const mcp = await s.req("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${accessToken}` },
      body: DEEP,
    });
    expect(mcp.status).toBe(400);
  });

  test("NUL in a multipart field is removed like any other", async () => {
    const s = await setup();
    const body = new FormData();
    body.set("body", "a\u0000b");
    const res = await s.req(
      `/api/forms/${s.form.id}/comments`,
      { method: "POST", headers: { origin: baseUrl }, body },
      s.cookie,
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { body: string }).body).toBe("ab");
  });

  test.each(["%", "%25", "%00", "%ED%A0%80"])("revoking the client id %s", async (id) => {
    const s = await setup();
    const res = await s.req(
      `/api/oauth-clients/${id}`,
      { method: "DELETE", headers: { origin: baseUrl } },
      s.cookie,
    );
    expect(res.status).toBe(404);
  });

  test("a note whose answers are not an object", async () => {
    const s = await setup();
    const note = (answers: unknown) =>
      s.req(
        `/api/forms/${s.form.id}/comments`,
        {
          method: "POST",
          headers: { origin: baseUrl, "content-type": "application/json" },
          body: JSON.stringify({ body: "c", kind: "wrong_path", answers }),
        },
        s.cookie,
      );
    for (const answers of ["\u{10000}", "a", ["a"], 1]) {
      expect((await note(answers)).status).toBe(422);
    }
    const kept = await note({ q_name: "a", q_other: { r: "c" } });
    expect(kept.status).toBe(200);
    expect(((await kept.json()) as { answers: unknown }).answers).toEqual({
      q_name: "a",
      q_other: { r: "c" },
    });
  });

  test("a Responses cursor in the year 0", async () => {
    const s = await setup();
    const res = await s.req(
      `/api/forms/${s.form.id}/responses?cursor=0000-01-01T00:00:00Z_a`,
      undefined,
      s.cookie,
    );
    expect(res.status).toBe(400);
  });
});
