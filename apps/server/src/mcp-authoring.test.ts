import { beforeEach, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { createApp } from "./app";
import { renderActivity } from "./domain/activity";
import { ENV } from "./env.server";
import { auth, db, storage } from "./services";
import { createSignedInUser, issueMcpAccessToken, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
const app = createApp({ db, auth, storage, baseUrl });

beforeEach(() => resetDb(db));

type Tool = { content: { type: string; text?: string }[]; isError?: boolean };
const payload = (result: unknown) =>
  JSON.parse((result as Tool).content[0]!.text!) as Record<string, any>;
const isError = (result: unknown) => (result as Tool).isError === true;

async function connect() {
  const signedIn = await createSignedInUser(auth, { name: "Ada", email: "ada@example.com" });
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
      requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
    }),
  );
  const call = async (name: string, args: Record<string, unknown>) =>
    client.callTool({ name, arguments: args });
  const { formId } = payload(await call("create_form", { title: "Car service" }));
  return { client, call, formId: formId as string };
}

const choice = (id: string, title: string, values: string[]) => ({
  id,
  type: "single_choice",
  title,
  options: values.map((value) => ({ value, label: value })),
});

describe("MCP authoring tools", () => {
  test("add, update, move, set_condition, rename_id, rename option, set_title, delete", async () => {
    const { call, formId } = await connect();
    await call("add_question", {
      formId,
      parentId: "s_main",
      question: choice("q_has_car", "Car?", ["yes", "no"]),
    });
    await call("add_question", {
      formId,
      parentId: "s_main",
      question: { id: "q_plate", type: "text", title: "Plate" },
    });
    await call("add_question", {
      formId,
      parentId: "s_main",
      question: { id: "q_note", type: "text", title: "Note" },
    });

    const updated = payload(
      await call("update_question", {
        formId,
        questionId: "q_note",
        patch: { title: "Any note?" },
      }),
    );
    expect(updated.tree).toContain("Any note?");
    expect(updated.tests).toContain("tests 0/0 passing");
    expect(updated.issues).toBeArray();

    const moved = payload(
      await call("move_question", {
        formId,
        questionId: "q_note",
        newParentId: "s_main",
        index: 0,
      }),
    );
    expect(moved.tree.indexOf("q_note")).toBeLessThan(moved.tree.indexOf("q_has_car"));

    const cond = payload(
      await call("set_condition", {
        formId,
        questionId: "q_plate",
        field: "show_if",
        condition: "q_has_car == 'yes'",
      }),
    );
    expect(cond.tree).toContain("show_if: q_has_car == 'yes'");

    const renamedOption = payload(
      await call("rename_id", { formId, questionId: "q_has_car", from: "yes", to: "has_car" }),
    );
    expect(renamedOption.tree).toContain("q_has_car == 'has_car'");

    const renamed = payload(
      await call("rename_id", { formId, from: "q_has_car", to: "q_owns_car" }),
    );
    expect(renamed.tree).toContain("q_owns_car == 'has_car'");

    const titled = payload(await call("set_title", { formId, title: "Service survey" }));
    expect(titled.tree).toContain('Form "Service survey"');

    const deleted = payload(await call("delete_question", { formId, questionId: "q_note" }));
    expect(deleted.tree).not.toContain("q_note");

    const operations = (
      await db.revision.findMany({ where: { formId }, orderBy: { number: "asc" } })
    ).flatMap((r) => r.operations as { type: string; ids: string[]; detail: unknown }[]);
    expect(operations).toContainEqual(
      expect.objectContaining({ type: "move_item", ids: ["q_note"] }),
    );
    expect(operations).toContainEqual({
      type: "rename_id",
      ids: ["q_owns_car"],
      detail: { from: "q_has_car", to: "q_owns_car" },
    });
  });

  test("refusals are tool errors with a suggested fix", async () => {
    const { call, formId } = await connect();
    await call("add_question", {
      formId,
      parentId: "s_main",
      question: choice("q_a", "A", ["x", "y"]),
    });
    await call("add_question", {
      formId,
      parentId: "s_main",
      question: { id: "q_b", type: "text", title: "B", show_if: "q_a == 'x'" },
    });
    const before = await db.revision.count({ where: { formId } });

    const attempts = await Promise.all([
      call("update_question", { formId, questionId: "q_missing", patch: { title: "T" } }),
      call("move_question", { formId, questionId: "q_a", newParentId: "s_nope" }),
      call("delete_question", { formId, questionId: "q_a" }),
      call("rename_id", { formId, from: "q_a", to: "q_b" }),
      call("set_condition", {
        formId,
        questionId: "q_missing",
        field: "show_if",
        condition: "q_a == 'x'",
      }),
    ]);
    for (const result of attempts) {
      expect(isError(result)).toBe(true);
      expect(typeof payload(result).suggested_fix).toBe("string");
    }
    expect(await db.revision.count({ where: { formId } })).toBe(before);
    const empty = await call("set_title", { formId, title: "" });
    expect(isError(empty)).toBe(true);
  });

  test("renaming an id or option value used by a published Version is refused", async () => {
    const { call, formId } = await connect();
    await call("add_question", {
      formId,
      parentId: "s_main",
      question: choice("q_a", "A", ["x", "y"]),
    });
    const draft = await db.draft.findUniqueOrThrow({ where: { formId } });
    await db.version.create({
      data: { formId, number: 1, revisionNumber: 0, document: draft.document as object },
    });

    const id = await call("rename_id", { formId, from: "q_a", to: "q_renamed" });
    expect(isError(id)).toBe(true);
    expect(payload(id).suggested_fix.length).toBeGreaterThan(0);
    const option = await call("rename_id", { formId, questionId: "q_a", from: "x", to: "z" });
    expect(isError(option)).toBe(true);

    // A question that was never published can still be renamed.
    await call("add_question", {
      formId,
      parentId: "s_main",
      question: { id: "q_new", type: "text", title: "N" },
    });
    expect(isError(await call("rename_id", { formId, from: "q_new", to: "q_newer" }))).toBe(false);
  });

  test("a write that opens a condition gap returns the issue and logs an activity line", async () => {
    const { call, formId } = await connect();
    await call("add_question", {
      formId,
      parentId: "s_main",
      question: { id: "q_rating", type: "rating", title: "Rating" },
    });
    await call("add_question", {
      formId,
      parentId: "s_main",
      question: {
        id: "q_what_went_wrong",
        type: "text",
        title: "What went wrong?",
        show_if: "q_rating < 2",
      },
    });
    const result = payload(
      await call("add_question", {
        formId,
        parentId: "s_main",
        question: {
          id: "q_what_went_right",
          type: "text",
          title: "What went right?",
          show_if: "q_rating >= 3",
        },
      }),
    );
    const gap = result.issues.find((i: any) => i.code === "condition_gap");
    expect(gap).toBeDefined();
    expect(gap.severity).toBe("warning");
    expect(gap.message).toContain("q_rating = 2");
    expect(gap.suggested_fix.description).toBeString();

    const entries = await db.activityEntry.findMany({ where: { formId } });
    expect(entries.map((a) => renderActivity(a.kind, a.params as any))).toContain(
      "found condition gap at q_rating = 2",
    );
    const found = entries.find((a) => a.kind === "condition_gap");
    expect(found?.revisionId).toBeString();

    // Unrelated later writes do not log the same gap again.
    await call("set_title", { formId, title: "Renamed" });
    const after = await db.activityEntry.findMany({ where: { formId } });
    expect(after.filter((a) => a.kind === "condition_gap").length).toBe(1);
  });
});
