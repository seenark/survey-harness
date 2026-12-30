import { expect, spyOn, test } from "bun:test";
import { parseForm, walkQuestions, type Form } from "@coforms/engine";
import fc from "fast-check";

import {
  formArb,
  operationsFor,
  opSpecsArb,
} from "../../../../packages/engine/test/fuzz/generators";
import { imageFetchOptions } from "../domain/branding";
import { ENV } from "../env.server";
import { app, baseUrl, setupForm } from "../public-test-support";
import { db } from "../services";
import { issueMcpAccessToken, resetDb } from "../test-support";
import {
  answersArb,
  bodyText,
  editSpecsArb,
  mutationArb,
  textEditsFor,
  urlPart,
} from "./generators";
import { assertTestTarget } from "./guard";

assertTestTarget(ENV.DATABASE_URL, ENV.S3_ENDPOINT, ENV.S3_PUBLIC_ENDPOINT);

// Unset: the short run of `bun run test`, a fixed seed and fixed run counts.
// Set by `bun run fuzz`: FUZZ_MINUTES, FUZZ_SEED, FUZZ_PATH.
const minutes = Number(process.env.FUZZ_MINUTES ?? 0);
const seed = Number(process.env.FUZZ_SEED ?? 90);
const path = process.env.FUZZ_PATH;
const PROPERTIES = 4;
const share = (minutes * 60_000) / PROPERTIES;

/** `setup` runs once, on an empty database; its check runs for every generated value. */
function fuzz<T>(
  name: string,
  runs: number,
  setup: () => Promise<{ arb: fc.Arbitrary<T>; check: (value: T) => Promise<void> }>,
): void {
  test(
    name,
    async () => {
      await resetDb(db);
      const { arb, check } = await setup();
      // Refusals log; only what the failing run logged is worth showing.
      let logged: unknown[][] = [];
      const spies = (["log", "warn", "error"] as const).map((level) =>
        spyOn(console, level).mockImplementation((...args: unknown[]) => void logged.push(args)),
      );
      // Nothing generated here is a public address; this makes sure none is ever fetched.
      const realFetch = imageFetchOptions.fetch;
      imageFetchOptions.fetch = (() =>
        Promise.reject(new Error("no network"))) as unknown as typeof fetch;
      let last = Promise.resolve();
      try {
        const property = fc.asyncProperty(arb, async (value) => {
          logged = [];
          last = check(value);
          await last;
        });
        const out = await fc.check(property, {
          seed,
          ...(path !== undefined && { path }),
          // An interrupted run passes unless it failed or never completed a run.
          ...(minutes > 0
            ? { numRuns: Number.POSITIVE_INFINITY, interruptAfterTimeLimit: share }
            : { numRuns: runs }),
        });
        // The time limit leaves the last run going; its requests must end before the next reset.
        await last.catch(() => {});
        if (!out.failed) return;
        throw new Error(
          [
            `${name} failed`,
            `seed: ${out.seed}`,
            `path: ${out.counterexamplePath}`,
            `replay (in apps/server): bun run fuzz --seed ${out.seed} --path "${out.counterexamplePath ?? ""}" -t "${name}"`,
            `smallest failing case: ${clip(JSON.stringify(out.counterexample?.[0], null, 2) ?? "")}`,
            out.errorInstance instanceof Error
              ? (out.errorInstance.stack ?? out.errorInstance.message)
              : String(out.error),
            ...logged.slice(-3).map((args) => clip(Bun.inspect(args))),
          ].join("\n"),
        );
      } finally {
        imageFetchOptions.fetch = realFetch;
        for (const spy of spies) spy.mockRestore();
      }
    },
    // Time beyond the share is for shrinking a failure.
    minutes > 0 ? share + 600_000 : 60_000,
  );
}

const clip = (s: string) => (s.length > 4_000 ? `${s.slice(0, 4_000)}… (${s.length} chars)` : s);

// ---------------------------------------------------------------- The Form under test

const OPTIONS = [
  { value: "a", label: "ก" },
  { value: "b", label: "B" },
];
const q = (type: string, extra: object = {}) => ({
  id: `q_${type}`,
  type,
  title: type,
  ...extra,
});

const QUESTIONS: Record<string, unknown>[] = [
  q("text"),
  q("long_text", { show_if: 'q_text != "x"' }),
  q("number", { validations: [{ rule: "q_number < 100", message: "ไม่ผ่าน" }] }),
  q("email"),
  q("phone"),
  q("url"),
  q("single_choice", { options: OPTIONS, children: [{ id: "q_child", type: "text", title: "c" }] }),
  q("multi_choice", { options: OPTIONS }),
  q("dropdown", { options: OPTIONS }),
  q("ranking", { options: OPTIONS }),
  q("rating", { scale: 5 }),
  q("nps"),
  q("datetime", { mode: "datetime" }),
  q("matrix", { rows: OPTIONS, columns: OPTIONS }),
  q("consent", { label: "yes" }),
  q("signature"),
  q("file_upload", { allowedTypes: [".pdf"], maxSizeMb: 1, maxFiles: 10 }),
  {
    id: "g_one",
    type: "group",
    title: "g",
    items: [
      {
        id: "r_one",
        type: "row",
        columns: [
          [{ id: "q_left", type: "text", title: "l" }],
          [{ id: "q_right", type: "number", title: "r" }],
        ],
      },
    ],
  },
];

async function setupPublished() {
  const s = await setupForm(QUESTIONS);
  await db.testCase.create({
    data: {
      formId: s.form.id,
      name: "text answered",
      answers: { q_text: "y" },
      expect: { visible: ["q_long_text"] },
    },
  });
  await s.publishForm();
  return s;
}

/** An MCP client's token, replaced before its per-minute limit is reached. */
function mcpTokens(cookie: string) {
  let token = "";
  let used = 0;
  return async () => {
    if (used++ % 100 === 0) {
      const issued = await issueMcpAccessToken(app, db, { cookie, clientName: "AI", baseUrl });
      token = issued.accessToken;
    }
    return token;
  };
}

/** Rate limits stay on; each request comes from its own address. */
const clientAddress = () => crypto.getRandomValues(new Uint8Array(4)).join(".");

async function send(
  method: string,
  url: string,
  headers: Record<string, string>,
  body?: RequestInit["body"],
) {
  const abort = new AbortController();
  const res = await app.handle(
    new Request(`${baseUrl}${url}`, {
      method,
      redirect: "manual",
      headers: { "x-forwarded-for": clientAddress(), ...headers },
      body,
      signal: abort.signal,
    }),
  );
  const type = res.headers.get("content-type") ?? "";
  // An event stream never ends; images and workbooks are bytes, not messages.
  const path = url.split("?")[0]!;
  const stream =
    res.status === 200 && (path.endsWith("/events") || (method === "GET" && path === "/mcp"));
  const binary = /^image\/|spreadsheetml/.test(type);
  const text = stream || binary ? "" : await res.text();
  abort.abort();
  return { status: res.status, text };
}

const INTERNAL =
  /[Pp]risma|[Pp]ostgres|\bSQL\b|\b(SELECT|INSERT|UPDATE|DELETE) .{0,60}\b(FROM|INTO|SET)\b|node_modules|(\n|\\n) +at |\.tsx?:\d|\/(Users|home|private|var|tmp)\/|TypeError|RangeError|ReferenceError|URIError|call stack|violates|internal_error/;

function expectHarmless({ status, text }: { status: number; text: string }) {
  expect(status).toBeLessThan(500);
  expect(clip(INTERNAL.exec(text)?.input ?? "")).toBe("");
}

// ---------------------------------------------------------------- Rule 5

/** The oracle, kept apart from the server's own cleaning: strings by code point. */
const whole = (s: string) =>
  Array.from(s)
    .filter((c) => c.length === 2 || !(c === "\0" || (c >= "\ud800" && c <= "\udfff")))
    .join("");

function withoutBroken(value: unknown): unknown {
  if (typeof value === "string") return whole(value);
  if (Array.isArray(value)) return value.map(withoutBroken);
  if (typeof value !== "object" || value === null) return value;
  // No question, option or row can be named `__proto__`, and reading JSON as an object drops it.
  return Object.fromEntries(
    Object.entries(value)
      .map(([k, v]) => [whole(k), withoutBroken(v)] as const)
      .filter(([k]) => k !== "__proto__"),
  );
}

fuzz("server rule 5: saved answers", 60, async () => {
  const s = await setupPublished();
  const { token, document } = await s.startPartial();
  const ids = new Set<string>();
  walkQuestions(document as Form, (question) => ids.add(question.id));
  return {
    arb: answersArb([...ids]),
    check: async (answers) => {
      const view = async () =>
        ((await (await s.load(token)).json()) as { answers: Record<string, unknown> }).answers;
      const before = await view();
      const body = JSON.stringify({ answers });
      const saved = await send(
        "PUT",
        `/api/public/partials/${token}`,
        { "content-type": "application/json" },
        body,
      );
      expect(saved.status).toBe(200);
      const sent = (JSON.parse(body) as { answers: unknown }).answers;
      const merged = { ...before };
      for (const [id, value] of Object.entries(withoutBroken(sent) as object)) {
        if (!ids.has(id)) continue;
        if (value === null) delete merged[id];
        else merged[id] = value;
      }
      expect(await view()).toEqual(merged);
    },
  };
});

// ---------------------------------------------------------------- Rule 6: public and admin routes

/** Method, path (`:name` is filled in) and a valid body; `"file"` is a multipart image upload. */
const ROUTES: [method: string, path: string, body?: unknown][] = [
  ["GET", "/"],
  ["GET", "/api/me"],
  ["GET", "/api/me/responses?offset=:n&limit=:n"],
  ["GET", "/api/me/responses/:responseId"],
  ["POST", "/api/me/responses/claim", { token: "t" }],
  ["GET", "/api/me/partials"],
  ["POST", "/api/me/forms/:slug/resume", { token: "t" }],
  ["GET", "/api/me/files/:fileId"],
  ["GET", "/api/forms"],
  ["GET", "/api/events"],
  ["GET", "/api/forms/:id"],
  ["GET", "/api/forms/:id/events"],
  ["GET", "/api/forms/:id/status"],
  ["GET", "/api/forms/:id/activity?limit=:n"],
  ["GET", "/api/forms/:id/comments"],
  [
    "POST",
    "/api/forms/:id/comments",
    { body: "c", kind: "wrong_path", questionId: "q_text", answers: { q_text: "a" } },
  ],
  ["POST", "/api/forms/:id/comments/:commentId/resolve", { resolution: "done" }],
  ["GET", "/api/forms/:id/history"],
  ["GET", "/api/forms/:id/revisions"],
  ["GET", "/api/forms/:id/revisions/:n"],
  ["POST", "/api/forms/:id/revisions/:n/revert"],
  [
    "PATCH",
    "/api/forms/:id/draft/text",
    { edits: [{ id: "q_text", field: "title", from: "text", value: "t" }] },
  ],
  ["GET", "/api/forms/:id/publication"],
  ["POST", "/api/forms/:id/publish"],
  ["POST", "/api/forms/:id/publish/cancel"],
  ["GET", "/api/forms/:id/responses?cursor=:cursor&limit=:n"],
  ["GET", "/api/forms/:id/responses/:responseId"],
  ["GET", "/api/forms/:id/responses.csv"],
  ["GET", "/api/forms/:id/responses.xlsx"],
  ["GET", "/api/forms/:id/files/:fileId"],
  ["GET", "/api/forms/:id/test-responses"],
  ["POST", "/api/forms/:id/test-responses", { answers: { q_text: "a" } }],
  [
    "POST",
    "/api/forms/:id/test-cases",
    {
      name: "n",
      replace: true,
      answers: { q_text: "a" },
      expect: { visible: ["q_text"], options: { q_dropdown: ["a"] } },
    },
  ],
  ["POST", "/api/forms/:id/logo", "file"],
  ["GET", "/api/forms/:id/images"],
  ["POST", "/api/forms/:id/images", "file"],
  ["DELETE", "/api/forms/:id/images/:imageId"],
  ["GET", "/api/public/images/:imageFile"],
  ["GET", "/api/oauth-clients"],
  ["DELETE", "/api/oauth-clients/:clientId"],
  ["GET", "/api/public/forms/:slug"],
  ["POST", "/api/public/forms/:slug/partials", { token: "t" }],
  ["GET", "/api/public/partials/:token"],
  ["PUT", "/api/public/partials/:token", { answers: { q_text: "a" }, sectionId: "s_main" }],
  ["DELETE", "/api/public/partials/:token"],
  ["POST", "/api/public/partials/:token/fork"],
  ["POST", "/api/public/partials/:token/submit"],
  [
    "POST",
    "/api/public/partials/:token/uploads",
    { questionId: "q_file_upload", filename: "a.pdf", contentType: "application/pdf", size: 4 },
  ],
  ["POST", "/api/public/partials/:token/uploads/:fileId/complete"],
  ["DELETE", "/api/public/partials/:token/uploads/:fileId"],
  ["GET", "/.well-known/oauth-authorization-server"],
  ["GET", "/.well-known/openid-configuration/api/auth"],
  ["GET", "/.well-known/oauth-protected-resource/mcp"],
  ["GET", "/api/auth/get-session"],
  ["GET", "/api/auth/oauth2/authorize?client_id=:n&response_type=code&scope=:n"],
  ["POST", "/api/auth/oauth2/token", { grant_type: "authorization_code", code: "c" }],
  ["POST", "/api/auth/oauth2/revoke", { token: "t", client_id: "c" }],
];

const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

const imageForm = (type: string, bytes: Uint8Array<ArrayBuffer>, alt: string) => {
  const form = new FormData();
  form.set("file", new File([bytes], "a.png", { type }));
  form.set("alt", alt);
  return form;
};

/** Ids that exist, so that requests get past the lookups. */
async function setupIds() {
  const s = await setupPublished();
  const answered = await s.startPartial();
  await s.save(answered.token, { q_text: "a" });
  const submitted = await s.submit(answered.token);
  expect(submitted.status).toBe(201);
  const { responseId } = (await submitted.json()) as { responseId: string };
  const partial = await s.startPartial();
  const upload = await s.requestUpload(partial.token, {
    questionId: "q_file_upload",
    filename: "a.pdf",
    contentType: "application/pdf",
    size: 4,
  });
  const { fileId } = (await upload.json()) as { fileId: string };
  const admin = { cookie: s.cookie, origin: baseUrl };
  const comment = await send(
    "POST",
    `/api/forms/${s.form.id}/comments`,
    { ...admin, "content-type": "application/json" },
    JSON.stringify({ body: "c" }),
  );
  const image = await send(
    "POST",
    `/api/forms/${s.form.id}/images`,
    admin,
    imageForm("image/png", PNG, "a"),
  );
  const [stored] = (JSON.parse(image.text) as { images: { id: string; fileId: string }[] }).images;
  await mcpTokens(s.cookie)();
  const { clientId } = await db.oauthClient.findFirstOrThrow({ select: { clientId: true } });
  const ids: Record<string, string> = {
    id: s.form.id,
    slug: s.form.slug,
    token: partial.token,
    fileId,
    responseId,
    commentId: (JSON.parse(comment.text) as { id: string }).id,
    imageId: stored!.id,
    imageFile: stored!.fileId,
    clientId: encodeURIComponent(clientId),
    n: "1",
    cursor: "2999-01-01T00:00:00.000Z_a",
  };
  return { s, ids };
}

const httpArb = fc.record({
  route: fc.nat({ max: ROUTES.length - 1 }),
  /** The i-th `:name` of the path takes this instead of the id that exists. */
  params: fc.array(fc.option(urlPart, { nil: undefined, freq: 2 }), {
    minLength: 3,
    maxLength: 3,
  }),
  signedIn: fc.nat({ max: 9 }).map((n) => n > 0),
  mutation: mutationArb,
  contentType: fc.oneof(
    { weight: 12, arbitrary: fc.constant("application/json") },
    {
      weight: 1,
      arbitrary: fc.constantFrom(
        "",
        "text/plain",
        "application/x-www-form-urlencoded",
        "multipart/form-data",
        "multipart/form-data; boundary=x",
        "application/json; charset=utf-99",
        "application/octet-stream",
      ),
    },
  ),
  oversized: fc.nat({ max: 99 }).map((n) => n === 99),
  file: fc.record({
    type: fc.constantFrom("image/png", "image/jpeg", "image/webp", "image/svg+xml", ""),
    bytes: fc.oneof(
      fc.constant(PNG),
      fc.uint8Array({ maxLength: 40 }).map((b) => new Uint8Array(b)),
    ),
    alt: fc.constantFrom("a", "", "a\u0000b", "__proto__", "ข้อความ"),
  }),
});

/** A multipart or urlencoded body with the fields of `text`, when it is an object. */
function fields(text: string, into: FormData | URLSearchParams) {
  let entries: [string, string][];
  try {
    entries = Object.entries(Object(JSON.parse(text)) as object).map(([k, v]) => [
      k,
      typeof v === "string" ? v : JSON.stringify(v),
    ]);
  } catch {
    // Not JSON, or nested too deeply to write out again.
    entries = [["body", text]];
  }
  for (const [k, v] of entries) into.append(k, v);
  return into;
}

function requestBody(
  template: unknown,
  { contentType, mutation, oversized, file }: HttpCase,
): { headers: Record<string, string>; body: RequestInit["body"] } {
  const headers: Record<string, string> = contentType ? { "content-type": contentType } : {};
  if (oversized) return { headers, body: "x".repeat(6 * 1024 * 1024) };
  if (template === "file" && contentType === "application/json") {
    return { headers: {}, body: imageForm(file.type, file.bytes, file.alt) };
  }
  const text = bodyText(template === "file" ? { alt: file.alt } : (template ?? {}), mutation);
  // The boundary header of a FormData body is written by Request itself.
  if (contentType === "multipart/form-data") {
    return { headers: {}, body: fields(text, new FormData()) as FormData };
  }
  if (contentType === "application/x-www-form-urlencoded") {
    return { headers, body: fields(text, new URLSearchParams()).toString() };
  }
  return { headers, body: text };
}
type HttpCase = typeof httpArb extends fc.Arbitrary<infer T> ? T : never;

fuzz("server rule 6: HTTP requests", 400, async () => {
  const { s, ids } = await setupIds();
  return {
    arb: httpArb,
    check: async (c: HttpCase) => {
      const [method, pattern, template] = ROUTES[c.route]!;
      let i = 0;
      const url = pattern.replace(
        /:(\w+)/g,
        (_, name: string) => c.params[i++ % c.params.length] ?? ids[name]!,
      );
      const { headers, body } =
        method === "GET" ? { headers: {}, body: undefined } : requestBody(template, c);
      const reply = await send(
        method,
        url,
        { ...(c.signedIn ? { cookie: s.cookie, origin: baseUrl } : {}), ...headers },
        body,
      );
      expectHarmless(reply);
      // Submitting or discarding used up the token.
      if (url.includes(ids.token!) && (reply.status === 201 || reply.status === 204)) {
        ids.token = (await s.startPartial()).token;
      }
    },
  };
});

// ---------------------------------------------------------------- Rule 6: MCP

function toolTemplates(formId: string, commentId: string): [string, object][] {
  const testCase = { name: "n", answers: { q_text: "a" }, expect: { visible: ["q_text"] } };
  return [
    ["list_forms", { query: "S", cursor: formId, limit: 5 }],
    ["create_form", { title: "t" }],
    ["get_form", { formId, ids: ["q_text"], include: ["images", "tests", "theme"] }],
    ["edit_form", { formId, ops: [{ type: "update_item", id: "q_text", patch: { title: "t" } }] }],
    [
      "edit_form",
      {
        formId,
        ops: [
          { type: "add_item", parentId: "s_main", item: { id: "q_new", type: "text", title: "n" } },
          { type: "set_form", theme: { roundness: "large" } },
        ],
      },
    ],
    // Loopback: the guard refuses it before anything is fetched.
    ["add_image", { formId, url: "http://127.0.0.1/a.png", alt: "a" }],
    ["read_skill", { query: "form" }],
    ["read_skill", { handle: "reference/items" }],
    ["simulate", { formId, answers: { q_text: "a", q_number: 1 } }],
    ["manage_tests", { formId, upsert: [testCase], delete: ["x"], run: true }],
    ["check_form", { formId }],
    ["feedback", { formId, resolve: [{ commentId, resolution: "done" }] }],
    ["revert", { formId, revision: 1 }],
    ["request_publish", { formId }],
    ["no_such_tool", {}],
  ];
}

const mcpArb = fc.record({
  tool: fc.nat({ max: 999 }),
  method: fc.oneof(
    { weight: 15, arbitrary: fc.constant("tools/call") },
    {
      weight: 1,
      arbitrary: fc.constantFrom("initialize", "tools/list", "resources/list", "nope", "__proto__"),
    },
  ),
  mutation: mutationArb,
  /** Most mutations stay inside the tool's arguments, past the envelope. */
  envelope: fc.nat({ max: 4 }).map((n) => n === 0),
  verb: fc.oneof(
    { weight: 20, arbitrary: fc.constant("POST") },
    { weight: 1, arbitrary: fc.constantFrom("GET", "DELETE", "PUT") },
  ),
  bearer: fc.option(fc.constantFrom("", "x", "a.b.c"), { nil: undefined, freq: 15 }),
});

fuzz("server rule 6: MCP requests", 200, async () => {
  const s = await setupPublished();
  const note = await s.req(
    `/api/forms/${s.form.id}/comments`,
    {
      method: "POST",
      headers: { origin: baseUrl, "content-type": "application/json" },
      body: JSON.stringify({ body: "c" }),
    },
    s.cookie,
  );
  const { id: commentId } = (await note.json()) as { id: string };
  const token = mcpTokens(s.cookie);
  const templates = toolTemplates(s.form.id, commentId);
  return {
    arb: mcpArb,
    check: async ({ tool, method, mutation, envelope, verb, bearer }) => {
      const [name, args] = templates[tool % templates.length]!;
      const message = (params: unknown) => ({ jsonrpc: "2.0", id: 1, method, params });
      const body = envelope
        ? bodyText(message({ name, arguments: args }), mutation)
        : JSON.stringify(message({ name, arguments: "@@args@@" })).replace('"@@args@@"', () =>
            bodyText(args, mutation),
          );
      expectHarmless(
        await send(
          verb,
          "/mcp",
          {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            authorization: `Bearer ${bearer ?? (await token())}`,
          },
          verb === "GET" ? undefined : body,
        ),
      );
    },
  };
});

// ---------------------------------------------------------------- Rule 1

fuzz("server rule 1: edits", 40, async () => {
  const s = await setupPublished();
  const token = mcpTokens(s.cookie);
  const stored = async () => {
    const [row] = await db.$queryRaw<{ text: string }[]>`
      SELECT "document"::text AS "text" FROM "draft" WHERE "formId" = ${s.form.id}`;
    return row!.text;
  };
  const unchangedOrLoads = async (refused: boolean, before: string) => {
    const after = await stored();
    if (refused) expect(after).toBe(before);
    else expect(parseForm(JSON.parse(after)).ok).toBe(true);
  };
  return {
    arb: fc.record({
      form: formArb({ sections: 2, items: 3 }),
      specs: opSpecsArb,
      junk: fc.option(fc.jsonValue({ maxDepth: 2 }), { nil: undefined, freq: 5 }),
      edits: editSpecsArb,
    }),
    check: async ({ form, specs, junk, edits }) => {
      await db.draft.update({ where: { formId: s.form.id }, data: { document: form } });
      const ops: unknown[] = operationsFor(form, specs);
      // A refused op after good ones: none of them may be applied.
      if (junk !== undefined) ops.push({ type: "add_item", parentId: "s_1", item: junk });

      let before = await stored();
      const called = await send(
        "POST",
        "/mcp",
        {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${await token()}`,
        },
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "edit_form", arguments: { formId: s.form.id, ops } },
        }),
      );
      expectHarmless(called);
      const refused = called.status !== 200 || /"isError":true|"error":\{/.test(called.text);
      await unchangedOrLoads(refused, before);

      before = await stored();
      const patched = await send(
        "PATCH",
        `/api/forms/${s.form.id}/draft/text`,
        { cookie: s.cookie, origin: baseUrl, "content-type": "application/json" },
        JSON.stringify({ edits: textEditsFor(JSON.parse(before) as Form, edits) }),
      );
      expectHarmless(patched);
      await unchangedOrLoads(patched.status !== 200, before);
    },
  };
});
