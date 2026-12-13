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

async function carService() {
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
  const call = (name: string, args: Record<string, unknown>) =>
    client.callTool({ name, arguments: args });
  const { formId } = payload(await call("create_form", { title: "Car service" }));
  const add = (question: Record<string, unknown>) =>
    call("add_question", { formId, parentId: "s_main", question });
  await add({
    id: "q_has_car",
    type: "single_choice",
    title: "Do you have a car?",
    options: [
      { value: "yes", label: "Yes" },
      { value: "no", label: "No" },
    ],
  });
  await add({
    id: "q_fuel",
    type: "single_choice",
    title: "Fuel",
    show_if: "q_has_car == 'yes'",
    options: [
      { value: "petrol", label: "Petrol" },
      { value: "ev", label: "EV" },
      { value: "diesel", label: "Diesel" },
    ],
  });
  await add({
    id: "q_plate",
    type: "text",
    title: "Plate",
    show_if: "q_has_car == 'yes'",
    required_if: "q_fuel == 'ev'",
  });
  return { call, formId: formId as string };
}

describe("MCP testing tools", () => {
  test("simulate returns visible questions, options and required", async () => {
    const { call, formId } = await carService();
    const yes = payload(
      await call("simulate", { formId, answers: { q_has_car: "yes", q_fuel: "ev" } }),
    );
    expect(yes.visible_questions).toEqual(["q_has_car", "q_fuel", "q_plate"]);
    expect(yes.visible_options.q_fuel).toEqual(["petrol", "ev", "diesel"]);
    expect(yes.required_questions).toContain("q_plate");

    const no = payload(await call("simulate", { formId, answers: { q_has_car: "no" } }));
    expect(no.visible_questions).toEqual(["q_has_car"]);
    expect(isError(await call("simulate", { formId: "nope", answers: {} }))).toBe(true);
  });

  test("add_test_case upserts by name and rejects unknown questions", async () => {
    const { call, formId } = await carService();
    const first = payload(
      await call("add_test_case", {
        formId,
        name: "no car hides fuel",
        answers: { q_has_car: "no" },
        expect: { hidden: ["q_fuel", "q_plate"] },
      }),
    );
    expect(first.created).toBe(true);
    expect(first.summary).toContain("tests 1/1 passing");

    const again = payload(
      await call("add_test_case", {
        formId,
        name: "no car hides fuel",
        answers: { q_has_car: "no" },
        expect: { visible: ["q_fuel"] },
      }),
    );
    expect(again.created).toBe(false);
    expect(await db.testCase.count({ where: { formId } })).toBe(1);
    expect(again.summary).toContain("tests 0/1 passing");

    const bad = await call("add_test_case", {
      formId,
      name: "typo",
      answers: { q_has_cra: "no" },
      expect: {},
    });
    expect(isError(bad)).toBe(true);
    expect(payload(bad).suggested_fix).toContain("q_has_car");
    const badOption = await call("add_test_case", {
      formId,
      name: "bad option",
      answers: {},
      expect: { options: { q_fuel: ["hydrogen"] } },
    });
    expect(isError(badOption)).toBe(true);
    expect(await db.testCase.count({ where: { formId } })).toBe(1);
  });

  test("expect.options is accepted for every question type that has options", async () => {
    const { call, formId } = await carService();
    await call("add_question", {
      formId,
      parentId: "s_main",
      question: {
        id: "q_extras",
        type: "multi_choice",
        title: "Extras",
        options: [
          { value: "wash", label: "Wash", show_if: "q_has_car == 'yes'" },
          { value: "wax", label: "Wax" },
        ],
      },
    });
    const ok = await call("add_test_case", {
      formId,
      name: "extras",
      answers: { q_has_car: "yes" },
      expect: { options: { q_extras: ["wash", "wax"] } },
    });
    expect(isError(ok)).toBe(false);
    const bad = await call("add_test_case", {
      formId,
      name: "extras bad",
      answers: {},
      expect: { options: { q_extras: ["nope"] } },
    });
    expect(isError(bad)).toBe(true);
    expect(payload(bad).message ?? payload(bad).error).toContain("q_extras");
  });

  test("run_tests reports pass, fail with diff, uncovered Conditions, and logs the line", async () => {
    const { call, formId } = await carService();
    await call("add_test_case", {
      formId,
      name: "car owner sees fuel",
      answers: { q_has_car: "yes", q_fuel: "ev" },
      expect: { visible: ["q_fuel", "q_plate"], required: ["q_plate"] },
    });
    await call("add_test_case", {
      formId,
      name: "wrong expectation",
      answers: { q_has_car: "no" },
      expect: { visible: ["q_fuel"] },
    });

    const run = payload(await call("run_tests", { formId }));
    expect(run.summary).toContain("tests 1/2 passing");
    const failing = run.results.find((r: any) => r.name === "wrong expectation");
    expect(failing.passed).toBe(false);
    expect(failing.diff[0].key).toBe("visible");
    expect(run.results.find((r: any) => r.name === "car owner sees fuel").passed).toBe(true);
    // q_plate.required_if (q_fuel == 'ev') was only ever true.
    expect(
      run.uncovered_conditions.some(
        (c: any) => c.questionId === "q_plate" && c.field === "required_if",
      ),
    ).toBe(true);
    expect(run.publishable).toBe(false);
    expect(run.blockers.length).toBeGreaterThan(0);

    const lines = (await db.activityEntry.findMany({ where: { formId } })).filter(
      (a) => a.kind === "tests_run",
    );
    expect(lines.map((a) => a.params)).toContainEqual({ passing: 1, total: 2 });
    expect(lines.map((a) => renderActivity(a.kind, a.params as any))).toContain(
      "tests 1/2 passing",
    );
  });

  test("passing tests that cover every Condition make the Draft publishable; delete_test_case", async () => {
    const { call, formId } = await carService();
    const tests = [
      [
        "owner with ev",
        { q_has_car: "yes", q_fuel: "ev" },
        { visible: ["q_plate"], required: ["q_plate"] },
      ],
      [
        "owner with petrol",
        { q_has_car: "yes", q_fuel: "petrol" },
        { visible: ["q_plate"], required: [] },
      ],
      ["no car", { q_has_car: "no" }, { hidden: ["q_fuel", "q_plate"] }],
    ] as const;
    for (const [name, answers, expect] of tests) {
      await call("add_test_case", { formId, name, answers, expect });
    }
    const run = payload(await call("run_tests", { formId }));
    expect(run.summary).toBe("tests 3/3 passing");
    expect(run.uncovered_conditions).toEqual([]);
    expect(run.publishable).toBe(true);

    const deleted = payload(await call("delete_test_case", { formId, name: "no car" }));
    expect(deleted.publishable).toBe(false);
    const missing = await call("delete_test_case", { formId, name: "no car" });
    expect(isError(missing)).toBe(true);
    expect(payload(missing).suggested_fix).toContain("owner with ev");
  });

  test("lint_form groups issues by severity and lists publish blockers", async () => {
    const { call, formId } = await carService();
    const empty = payload(await call("lint_form", { formId }));
    expect(empty.errors).toBeArray();
    expect(empty.warnings).toBeArray();
    expect(empty.suggestions).toBeArray();
    expect(empty.publishable).toBe(false);
    expect(empty.blockers).toContain("no test cases");
    expect(empty.tests).toMatch(/^tests 0\/0 passing/);
    expect(isError(await call("lint_form", { formId: "nope" }))).toBe(true);
  });

  test("workspace isolation: another workspace gets form_not_found", async () => {
    const { formId } = await carService();
    const other = await createSignedInUser(auth, { name: "Bob", email: "bob@example.com" });
    const { accessToken } = await issueMcpAccessToken(app, db, {
      cookie: other.cookie,
      clientName: "Other",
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
    for (const [name, args] of [
      ["simulate", { formId, answers: {} }],
      ["run_tests", { formId }],
      ["lint_form", { formId }],
      ["delete_test_case", { formId, name: "x" }],
      ["add_test_case", { formId, name: "x", answers: {}, expect: {} }],
    ] as const) {
      expect(isError(await client.callTool({ name, arguments: args }))).toBe(true);
    }
    expect(await db.testCase.count({ where: { formId } })).toBe(0);
  });
});
