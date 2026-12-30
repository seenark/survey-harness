import {
  Operation,
  simulate,
  stripRichText,
  TestCase,
  validate,
  walkItems,
  type Form,
  type Issue,
  type Item,
} from "@coforms/engine";
import type { CallToolResult } from "@modelcontextprotocol/server";

import { contrastWarning } from "../domain/branding";
import { resolveComment, getOpenFeedback } from "../domain/comments";
import {
  applyDraftOperations,
  draftSummaries,
  getForm,
  type RevisionOperation,
} from "../domain/forms";
import { addImageFromUrl } from "../domain/images";
import { requestPublish } from "../domain/publish";
import { revertToRevision } from "../domain/revisions";
import { getDraftStatus, type DraftStatus } from "../domain/status";
import { deleteTestCase, runDraftTests, upsertTestCase } from "../domain/test-cases";
import { createForm } from "../domain/forms";
import type { Storage } from "../storage";
import { actorOf, type McpDeps, type Principal } from "./context";
import type { ToolArgs, ToolName } from "./definitions";
import { getSkill, searchSkills } from "./skills";

export type HandlerContext = Pick<McpDeps, "db" | "baseUrl"> & { storage: Storage; p: Principal };
type Handler<N extends ToolName> = (
  args: ToolArgs<N>,
  c: HandlerContext,
) => Promise<CallToolResult>;

const text = (value: unknown, isError = false): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value) }],
  ...(isError ? { isError: true } : {}),
});
const fail = (error: string, fix?: string) => text({ error, ...(fix ? { fix } : {}) }, true);
// Same answer for a missing Form and another workspace's Form.
const NOT_FOUND = fail(
  "not_found",
  "No such Form in this workspace. Use a formId from list_forms or create_form.",
);

const designUrl = (c: HandlerContext, formId: string) => `${c.baseUrl}/forms/${formId}/design`;

/** Skill that documents each op's shape; named in failures so the AI can read it. */
const SKILL_FOR_OP: Record<string, string> = {
  add_item: "reference/items, reference/questions",
  update_item: "reference/items, reference/questions",
  set_condition: "reference/conditions",
  set_validations: "reference/validations",
  set_form: "reference/layout",
};
const skillFor = (type: unknown) => SKILL_FOR_OP[String(type)] ?? "reference/items";

const issueId = (i: Issue) =>
  i.location.questionId ?? i.location.itemId ?? i.location.sectionId ?? null;
const issueLine = (i: Issue) => ({ code: i.code, id: issueId(i), message: i.message });
const issueKey = (i: Issue) => `${i.code}\u0000${JSON.stringify(i.location)}\u0000${i.message}`;
const counts = (issues: Issue[]) => ({
  errors: issues.filter((i) => i.severity === "error").length,
  warnings: issues.filter((i) => i.severity === "warning").length,
  suggestions: issues.filter((i) => i.severity === "suggestion").length,
});

const testsSummary = (status: DraftStatus) => ({
  passing: status.tests.results.filter((r) => r.passed).length,
  total: status.tests.results.length,
  uncovered: status.tests.uncoveredConditions.map((u) => ({
    id: u.questionId,
    ...(u.optionValue ? { option: u.optionValue } : {}),
    field: u.field,
    missing: u.missing,
  })),
});

const allIds = (form: Form) => {
  const ids = new Set(form.sections.map((s) => s.id));
  walkItems(form, (item) => ids.add(item.id));
  return ids;
};

/** Ids an op touched, for the "changed" list. */
function changedIds(ops: readonly Operation[]): string[] {
  const ids = ops.map((op) => {
    switch (op.type) {
      case "add_item":
        return op.item.id;
      case "rename_id":
        return op.questionId ?? op.to;
      case "set_validations":
        return op.questionId;
      case "set_form":
        return "form";
      default:
        return op.id;
    }
  });
  return [...new Set(ids)];
}

const clip = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n)}…` : s);

function titleOf(item: Item): string | undefined {
  if ("title" in item) return clip(stripRichText(item.title));
  if (item.type === "text_block") return clip(stripRichText(item.body));
  if (item.type === "image") return clip(item.alt);
  return undefined;
}

function outlineItem(item: Item, admin: ReadonlySet<string>): Record<string, unknown> {
  const o: Record<string, unknown> = { id: item.id, type: item.type, title: titleOf(item) };
  if (item.show_if) o.show_if = item.show_if;
  if ("required" in item && item.required) o.required = true;
  if ("required_if" in item && item.required_if) o.required_if = item.required_if;
  if ("validations" in item && item.validations?.length) o.validations = item.validations.length;
  if (admin.has(item.id)) o.admin = true;
  if (item.type === "row") o.columns = item.columns.map((c) => c.map((i) => outlineItem(i, admin)));
  else {
    const kids =
      item.type === "group" ? item.items : "children" in item ? item.children : undefined;
    if (kids?.length) o.items = kids.map((i) => outlineItem(i, admin));
  }
  return o;
}

type Children = Item[][];
const childrenOf = (item: Item): Children => {
  if (item.type === "row") return item.columns;
  if (item.type === "group") return [item.items];
  return [("children" in item ? item.children : undefined) ?? []];
};

/** Every Section and item by id: its own fields, and the ids under it in order. */
function nodesOf(form: Form) {
  const nodes = new Map<string, { own: string; children: string[][] }>();
  const add = (node: object & { id: string }, children: Children) => {
    nodes.set(node.id, {
      own: JSON.stringify({ ...node, items: undefined, children: undefined, columns: undefined }),
      children: children.map((list) => list.map((i) => i.id)),
    });
    for (const item of children.flat()) add(item, childrenOf(item));
  };
  for (const section of form.sections) add(section, [section.items]);
  return nodes;
}

/**
 * What a revert changed: Form fields, ids added or altered (a container also when its contents were
 * reordered), and ids it removed.
 */
function documentChanges(before: Form, after: Form) {
  const was = nodesOf(before);
  const now = nodesOf(after);
  const kept = (ids: string[]) => ids.filter((id) => was.has(id) && now.has(id));
  const shape = (children: string[][]) => JSON.stringify(children.map(kept));
  const ids = [...now].flatMap(([id, node]) => {
    const old = was.get(id);
    return old && old.own === node.own && shape(old.children) === shape(node.children) ? [] : [id];
  });
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => {
    const [a, b] = [before, after].map((form) =>
      key === "sections"
        ? JSON.stringify(kept(form.sections.map((s) => s.id)))
        : JSON.stringify(form[key as keyof Form]),
    );
    return a !== b;
  });
  return { fields, ids, removed: [...was.keys()].filter((id) => !now.has(id)) };
}

/**
 * What the admin changed in Revisions newer than this client's latest one: item and section ids, the
 * Form's own fields, and ids a revert removed.
 */
async function adminEdited(db: HandlerContext["db"], formId: string, clientId: string) {
  const rows = await db.revision.findMany({
    where: { formId },
    orderBy: { number: "desc" },
    take: 50,
    select: { number: true, authorClientId: true, authorKind: true, operations: true },
  });
  const ids = new Set<string>();
  const fields = new Set<string>();
  const removed = new Set<string>();
  const reverts: number[] = [];
  for (const r of rows) {
    if (r.authorKind === "ai" && r.authorClientId === clientId) break;
    if (r.authorKind !== "admin") continue;
    for (const op of r.operations as Partial<RevisionOperation>[]) {
      for (const id of op.ids ?? []) ids.add(id);
      if (op.type === "set_form") {
        for (const field of (op.detail?.fields ?? []) as string[]) fields.add(field);
      }
      if (op.type === "revert") reverts.push(r.number);
    }
  }
  // A revert records no ids, so compare its document with the one it replaced.
  if (reverts.length) {
    const found = await db.revision.findMany({
      where: { formId, number: { in: reverts.flatMap((n) => [n - 1, n]) } },
      select: { number: true, document: true },
    });
    const documents = new Map(found.map((r) => [r.number, r.document as unknown as Form]));
    for (const n of reverts) {
      const changes = documentChanges(documents.get(n - 1)!, documents.get(n)!);
      for (const field of changes.fields) fields.add(field);
      for (const id of changes.ids) ids.add(id);
      for (const id of changes.removed) removed.add(id);
    }
  }
  return { ids, fields, removed };
}

type Handlers = { [N in ToolName]: Handler<N> };

export const handlers: Handlers = {
  async list_forms({ query, cursor, limit }, { db, p }) {
    const take = limit ?? 20;
    // The title lives in the Draft document; the `title` column keeps the one given at creation.
    const matching = query
      ? await db.$queryRaw<{ formId: string }[]>`
          SELECT d."formId" FROM "draft" d JOIN "form" f ON f."id" = d."formId"
          WHERE f."workspaceId" = ${p.workspaceId}
            AND position(lower(${query}) in lower(d."document"->>'title')) > 0`
      : null;
    const rows = await db.form.findMany({
      where: {
        workspaceId: p.workspaceId,
        ...(matching ? { id: { in: matching.map((m) => m.formId) } } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: {
        draft: { select: { updatedAt: true } },
        versions: { orderBy: { number: "desc" }, take: 1, select: { number: true } },
        _count: { select: { responses: true } },
      },
    });
    const page = rows.slice(0, take);
    const summaries = await draftSummaries(
      db,
      page.map((f) => f.id),
    );
    return text({
      forms: page.map((f) => {
        const summary = summaries.get(f.id)!;
        return {
          formId: f.id,
          title: summary.title,
          live: f.versions[0]?.number ?? null,
          draftChanged: summary.draftDiffers,
          responses: f._count.responses,
          updatedAt: (f.draft?.updatedAt ?? f.createdAt).toISOString(),
        };
      }),
      ...(rows.length > take ? { nextCursor: page[page.length - 1]!.id } : {}),
    });
  },

  async create_form({ title }, c) {
    if (title.trim() === "") return fail("The title is empty.", "Pass a title with visible text.");
    const form = await createForm(c.db, { workspaceId: c.p.workspaceId, title });
    return text({ formId: form.id, url: designUrl(c, form.id) });
  },

  async get_form({ formId, ids, include }, c) {
    const form = await getForm(c.db, c.p.workspaceId, formId);
    if (!form) return NOT_FOUND;
    const doc = form.document;
    if (ids?.length) {
      const found: Record<string, unknown> = {};
      for (const s of doc.sections) if (ids.includes(s.id)) found[s.id] = s;
      walkItems(doc, (item) => {
        if (ids.includes(item.id)) found[item.id] = item;
      });
      return text({
        formId,
        items: found,
        ...(ids.some((id) => !(id in found))
          ? { missing: ids.filter((id) => !(id in found)) }
          : {}),
      });
    }
    const changes = await adminEdited(c.db, formId, c.p.clientId);
    const admin = changes.ids;
    const present = allIds(doc);
    const removed = [...changes.removed].filter((id) => !present.has(id));
    const out: Record<string, unknown> = {
      formId,
      title: stripRichText(doc.title),
      url: designUrl(c, formId),
      ...(changes.fields.size ? { admin: [...changes.fields] } : {}),
      ...(removed.length ? { adminRemoved: removed } : {}),
      ...(doc.layout ? { layout: doc.layout } : {}),
      sections: doc.sections.map((s) => ({
        id: s.id,
        title: clip(stripRichText(s.title)),
        ...(s.show_if ? { show_if: s.show_if } : {}),
        ...(admin.has(s.id) ? { admin: true } : {}),
        items: s.items.map((i) => outlineItem(i, admin)),
      })),
    };
    if (include?.includes("images")) out.images = doc.images ?? [];
    if (include?.includes("theme")) out.theme = doc.theme ?? null;
    if (include?.includes("tests")) {
      const rows = await c.db.testCase.findMany({
        where: { formId },
        orderBy: { createdAt: "asc" },
      });
      out.tests = rows.map((t) => ({ name: t.name, answers: t.answers, expect: t.expect }));
    }
    return text(out);
  },

  async edit_form({ formId, ops }, c) {
    const form = await getForm(c.db, c.p.workspaceId, formId);
    if (!form) return NOT_FOUND;
    // Validate every op before writing anything, so a bad op cannot leave a partial batch.
    const parsed: Operation[] = [];
    for (const [index, raw] of ops.entries()) {
      const r = Operation.safeParse(raw);
      if (!r.success) {
        const why = r.error.issues
          .slice(0, 3)
          .map((i) => `${i.path.join(".") || "(op)"}: ${i.message}`)
          .join("; ");
        return text(
          { error: `op ${index} invalid: ${why}`, index, fix: `Read Skill ${skillFor(raw.type)}.` },
          true,
        );
      }
      parsed.push(r.data);
    }
    const result = await applyDraftOperations(c.db, {
      workspaceId: c.p.workspaceId,
      formId,
      ops: parsed,
      actor: actorOf(c.p),
    });
    if (!result.ok) {
      if (result.kind === "not_found") return NOT_FOUND;
      return text(
        {
          error: result.message,
          index: result.index,
          fix: `${result.suggested_fix}. Nothing was applied. Read Skill ${skillFor(parsed[result.index]?.type)}.`,
        },
        true,
      );
    }
    const notes = [...result.notes];
    if (parsed.some((op) => op.type === "set_form" && op.theme)) {
      const warning = contrastWarning((await getForm(c.db, c.p.workspaceId, formId))!.document);
      if (warning) notes.push(warning);
    }
    const before = new Map(validate(form.document).map((i) => [issueKey(i), i]));
    const after = new Map(result.issues.map((i) => [issueKey(i), i]));
    const [status, openComments] = await Promise.all([
      getDraftStatus(c.db, formId),
      c.db.comment.count({ where: { formId, status: "open" } }),
    ]);
    return text({
      revision: result.revision,
      changed: changedIds(parsed),
      new: [...after].filter(([k]) => !before.has(k)).map(([, i]) => issueLine(i)),
      gone: [...before].filter(([k]) => !after.has(k)).map(([, i]) => issueLine(i)),
      ready: {
        ...counts(result.issues),
        ...(status ? { tests: testsSummary(status) } : {}),
        ...(openComments ? { openComments } : {}),
      },
      ...(notes.length ? { notes } : {}),
    });
  },

  async add_image({ formId, url, alt }, c) {
    if (!(await getForm(c.db, c.p.workspaceId, formId))) return NOT_FOUND;
    if (!url) {
      return text({
        uploadUrl: `${c.baseUrl}/forms/${formId}/settings#images`,
        next: "Give this link to the admin. After they upload, read the image id with get_form include=images.",
      });
    }
    const result = await addImageFromUrl(c.db, c.storage, {
      workspaceId: c.p.workspaceId,
      formId,
      imageUrl: url,
      actor: actorOf(c.p),
      alt,
    });
    if (!result.ok) {
      if (result.kind === "not_found") return NOT_FOUND;
      if (result.kind === "operation") return fail(result.message, result.suggested_fix);
      return fail(result.message, "Use a public http(s) URL of a PNG, JPEG or WebP image.");
    }
    const image = result.document.images!.at(-1)!;
    return text({ imageId: image.id, revision: result.revision });
  },

  async read_skill({ query, handle }) {
    if (handle) {
      const body = getSkill(handle);
      return body === undefined
        ? fail("unknown_skill", "Call read_skill with a query to find handles.")
        : text(body);
    }
    return text(searchSkills(query ?? ""));
  },

  async simulate({ formId, answers }, c) {
    const form = await getForm(c.db, c.p.workspaceId, formId);
    if (!form) return NOT_FOUND;
    const s = simulate(form.document, answers as never);
    return text({
      sections: s.visibleSections,
      visible: s.visibleItems,
      options: s.visibleOptions,
      required: s.requiredQuestions,
      failed: s.failedRules,
    });
  },

  async manage_tests({ formId, upsert, delete: remove, run }, c) {
    const form = await getForm(c.db, c.p.workspaceId, formId);
    if (!form) return NOT_FOUND;
    const cases: TestCase[] = [];
    for (const [index, raw] of (upsert ?? []).entries()) {
      const r = TestCase.safeParse(raw);
      if (!r.success) {
        const why = r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
        return text(
          { error: `upsert ${index} invalid: ${why}`, index, fix: "Read Skill reference/testing." },
          true,
        );
      }
      cases.push(r.data);
    }
    const target = { workspaceId: c.p.workspaceId, formId };
    const saved: string[] = [];
    for (const [index, testCase] of cases.entries()) {
      const r = await upsertTestCase(c.db, { ...target, testCase });
      if (!r.ok) {
        return r.kind === "invalid"
          ? text({ error: r.message, index, fix: r.suggested_fix, saved }, true)
          : NOT_FOUND;
      }
      saved.push(testCase.name);
    }
    const deleted: string[] = [];
    const unknown: string[] = [];
    for (const name of remove ?? []) {
      const r = await deleteTestCase(c.db, { ...target, name });
      if (r.ok) deleted.push(name);
      else if (r.kind === "not_found") return NOT_FOUND;
      else unknown.push(name);
    }
    const out: Record<string, unknown> = {
      saved,
      deleted,
      ...(unknown.length ? { unknownNames: unknown } : {}),
    };
    if (run !== false) {
      const status = (await runDraftTests(c.db, target))!;
      out.tests = {
        ...testsSummary(status),
        failed: status.tests.results
          .filter((r) => !r.passed)
          .map((r) => ({ name: r.name, diff: r.diff.map((d) => d.message) })),
      };
    }
    return text(out);
  },

  async check_form({ formId }, c) {
    if (!(await getForm(c.db, c.p.workspaceId, formId))) return NOT_FOUND;
    const status = (await getDraftStatus(c.db, formId))!;
    const by = (severity: Issue["severity"]) =>
      status.issues.filter((i) => i.severity === severity).map(issueLine);
    const openComments = await c.db.comment.count({ where: { formId, status: "open" } });
    return text({
      openComments,
      publishable: status.publishable,
      blockers: status.blockers.map((b) => ({ code: b.code, message: b.message })),
      errors: by("error"),
      warnings: by("warning"),
      suggestions: by("suggestion"),
      tests: {
        ...testsSummary(status),
        failed: status.tests.results.filter((r) => !r.passed).map((r) => r.name),
      },
    });
  },

  async feedback({ formId, resolve }, c) {
    const resolved: string[] = [];
    const notFound: string[] = [];
    if (!(await getForm(c.db, c.p.workspaceId, formId))) return NOT_FOUND;
    for (const { commentId, resolution } of resolve ?? []) {
      const r = await resolveComment(c.db, {
        workspaceId: c.p.workspaceId,
        formId,
        commentId,
        resolution,
      });
      (r.ok ? resolved : notFound).push(commentId);
    }
    const open = (await getOpenFeedback(c.db, c.p.workspaceId, formId))!;
    return text({
      open: open.map((i) => ({
        commentId: i.id,
        kind: i.kind,
        body: i.body,
        item: i.item,
        ...(i.kind === "wrong_path" ? { answers: i.answers } : {}),
      })),
      ...(resolved.length ? { resolved } : {}),
      ...(notFound.length ? { unknownCommentIds: notFound } : {}),
    });
  },

  async revert({ formId, revision }, c) {
    const form = await getForm(c.db, c.p.workspaceId, formId);
    if (!form) return NOT_FOUND;
    const result = await revertToRevision(c.db, {
      workspaceId: c.p.workspaceId,
      formId,
      number: revision,
      actor: actorOf(c.p),
    });
    if (!result.ok)
      return fail("revision_not_found", "Use a Revision number that exists for this Form.");
    const was = allIds(form.document);
    const now = allIds(result.document);
    return text({
      revision: result.revision,
      added: [...now].filter((id) => !was.has(id)),
      removed: [...was].filter((id) => !now.has(id)),
    });
  },

  async request_publish({ formId }, c) {
    const result = await requestPublish(c.db, {
      workspaceId: c.p.workspaceId,
      formId,
      actor: actorOf(c.p),
    });
    if (!result.ok) return NOT_FOUND;
    return text({
      pending: true,
      publishable: result.publishable,
      blockers: result.blockers.map((b) => ({ code: b.code, message: b.message })),
      next: `Not published. Ask the admin to open ${designUrl(c, formId)} and confirm publishing on the page.`,
    });
  },
};

export async function runTool(
  name: string,
  args: unknown,
  c: HandlerContext,
): Promise<CallToolResult> {
  const handler = handlers[name as ToolName] as (
    args: unknown,
    c: HandlerContext,
  ) => Promise<CallToolResult>;
  try {
    return await handler(args, c);
  } catch (error) {
    // The SDK would send a thrown message to the client, database text included.
    console.error(`MCP tool ${name} failed`, error);
    return fail("internal_error", "Try again. If it keeps failing, tell the user.");
  }
}
