import { beforeEach, describe, expect, test } from "bun:test";

import { createApp } from "./app";
import { mcpClient } from "./mcp/test-client";
import { ENV } from "./env.server";
import { auth, db, storage } from "./services";
import { createSignedInUser, issueMcpAccessToken, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
const app = createApp({ db, auth, storage, baseUrl });

beforeEach(() => resetDb(db));

async function setup() {
  const { cookie } = await createSignedInUser(auth, { name: "Ann", email: "ann@example.com" });
  const { accessToken } = await issueMcpAccessToken(app, db, {
    cookie,
    clientName: "Ann's AI",
    baseUrl,
  });
  const client = mcpClient(app, baseUrl, accessToken);
  const created = await client.call("create_form", { title: "Form" });
  const formId = created.data.formId as string;
  await client.call("edit_form", {
    formId,
    ops: [
      { type: "add_item", parentId: "s_main", item: { id: "q_name", type: "text", title: "Name" } },
    ],
  });
  const save = (value: string, replace?: boolean) =>
    app.handle(
      new Request(`http://localhost/api/forms/${formId}/test-cases`, {
        method: "POST",
        headers: { origin: baseUrl, cookie, "content-type": "application/json" },
        body: JSON.stringify({ name: "n", answers: { q_name: value }, expect: {}, replace }),
      }),
    );
  const stored = async () =>
    (await db.testCase.findMany({ where: { formId } })).map((c) => c.answers);
  return { client, formId, save, stored };
}

describe("test case names", () => {
  test("a taken name is refused with 409 unless replace is asked", async () => {
    const { save, stored } = await setup();
    expect((await save("first")).status).toBe(201);

    const refused = await save("second");
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "test_case_exists" });
    expect(await stored()).toEqual([{ q_name: "first" }]);

    expect((await save("third", true)).status).toBe(201);
    expect(await stored()).toEqual([{ q_name: "third" }]);
  });

  test("of two saves at once under one name, one is refused", async () => {
    const { save } = await setup();
    const codes = (await Promise.all([save("a"), save("b")])).map((r) => r.status);
    expect(codes.sort()).toEqual([201, 409]);
  });

  test("MCP manage_tests still replaces by name", async () => {
    const { client, formId, save, stored } = await setup();
    await save("first");
    const res = await client.call("manage_tests", {
      formId,
      upsert: [{ name: "n", answers: { q_name: "from ai" }, expect: {} }],
    });
    expect(res.isError).toBe(false);
    expect(await stored()).toEqual([{ q_name: "from ai" }]);
  });
});
