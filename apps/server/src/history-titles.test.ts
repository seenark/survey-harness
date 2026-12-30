import { beforeEach, expect, test } from "bun:test";

import { createApp } from "./app";
import { ENV } from "./env.server";
import { mcpClient } from "./mcp/test-client";
import { auth, db, storage } from "./services";
import { createSignedInUser, issueMcpAccessToken, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
const app = createApp({ db, auth, storage, baseUrl });

beforeEach(() => resetDb(db));

type Entry = {
  kind: "revision" | "activity";
  number?: number;
  operations?: { type: string }[];
  activity: unknown;
  titles: Record<string, string>;
};

test("history names items as they were then, after renames and deletions", async () => {
  const { cookie } = await createSignedInUser(auth, { name: "Ada", email: "ada@example.com" });
  const { accessToken } = await issueMcpAccessToken(app, db, {
    cookie,
    clientName: "Ada's AI",
    baseUrl,
  });
  const client = mcpClient(app, baseUrl, accessToken);
  const formId = (await client.call("create_form", { title: "F" })).data.formId as string;
  const api = (path: string, body?: unknown) =>
    app.handle(
      new Request(`http://localhost/api/forms/${formId}${path}`, {
        method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined,
        headers: { cookie, origin: baseUrl, "content-type": "application/json" },
      }),
    );
  const edit = (op: object) => client.call("edit_form", { formId, ops: [op] });

  await edit({
    type: "add_item",
    parentId: "s_main",
    item: { id: "q_a", type: "text", title: "Old name" },
  });
  await api("/comments", { questionId: "q_a", body: "hm" });
  await edit({ type: "update_item", id: "q_a", patch: { title: "New name" } });
  await edit({ type: "delete_item", id: "q_a" });

  const { items } = (await (await api("/history")).json()) as { items: Entry[] };
  const byNumber = (n: number) => items.find((i) => i.number === n)!.titles;
  expect(byNumber(1).q_a).toBe("Old name");
  expect(byNumber(2).q_a).toBe("New name");
  expect(byNumber(3).q_a).toBe("New name");
  const comment = items.find(
    (i) => i.kind === "activity" && (i.activity as { kind: string }).kind === "comment",
  )!;
  expect(comment.titles).toEqual({ q_a: "Old name" });
});
