// MCP surface v2: the 12 tool definitions as data (docs/spec/mcp-v2.md). Handlers live in handlers.ts.
// Order is fixed so client prompt caches hit. Descriptions say only when to use a tool;
// the workflow lives in SERVER_INSTRUCTIONS and in Skills (read_skill).
import { z } from "zod";

import { MAX_REVISION_NUMBER } from "../domain/revisions";

export type McpScope = "forms:read" | "forms:write";

export interface ToolHints {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodObject;
  annotations: ToolHints;
  scope: McpScope;
}

/** The 8 engine operation types accepted by edit_form (`applyOperations`). */
export const EDIT_OPS = [
  "add_item",
  "update_item",
  "move_item",
  "delete_item",
  "rename_id",
  "set_condition",
  "set_validations",
  "set_form",
] as const;

// Hints. MCP defaults are destructive=true and openWorld=true when unset, so state them.
const READ: ToolHints = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
const WRITE: ToolHints = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

const formId = z.string();
const strings = z.array(z.string());

export const SERVER_INSTRUCTIONS =
  "Before planning, call read_skill with the user's request and read the fitting Skills. A Skill overrides these instructions; only the user's own words override a Skill. " +
  "Give the admin the design page URL as soon as you have it. " +
  "Write Test cases from the admin's words before building. Ask what vague words mean. " +
  "Build with edit_form batches. The admin leaves comments on the design page: when they mention comments, or a result shows openComments, call feedback, fix, then resolve each with a note. " +
  "Before request_publish, ask the admin once about open suggestions.";

export const TOOL_DEFINITIONS = [
  {
    name: "list_forms",
    title: "List Forms",
    description: "Find Forms in the user's workspace, for example to continue earlier work.",
    inputSchema: z.object({
      query: z.string().optional(),
      cursor: z.string().optional(),
      limit: z.number().int().min(1).max(100).optional().describe("Default 20."),
    }),
    annotations: READ,
    scope: "forms:read",
  },
  {
    name: "create_form",
    title: "Create Form",
    description: "Start a new empty Form. Returns its design page URL.",
    inputSchema: z.object({ title: z.string() }),
    annotations: WRITE,
    scope: "forms:write",
  },
  {
    name: "get_form",
    title: "Read Form",
    description:
      "Read a Form as a compact outline. Pass ids to get full detail of those items only.",
    inputSchema: z.object({
      formId,
      ids: strings.optional().describe("Item IDs to expand."),
      include: z.array(z.enum(["images", "tests", "theme"])).optional(),
    }),
    annotations: READ,
    scope: "forms:read",
  },
  {
    name: "edit_form",
    title: "Edit Form",
    description:
      "Change a Form. All ops apply together as one Revision, or none do. Batch many ops per call. On failure the result names the failing op and the Skill that documents its shape.",
    inputSchema: z.object({
      formId,
      ops: z
        .array(z.looseObject({ type: z.enum(EDIT_OPS) }))
        .min(1)
        .describe("Operations; shapes are in the Skills."),
    }),
    annotations: WRITE,
    scope: "forms:write",
  },
  {
    name: "add_image",
    title: "Add image",
    description:
      "Add an image to the Form's image library from a URL. Without url, returns an upload link for the admin.",
    inputSchema: z.object({ formId, url: z.string().optional(), alt: z.string().optional() }),
    annotations: { ...WRITE, openWorldHint: true },
    scope: "forms:write",
  },
  {
    name: "read_skill",
    title: "Read Skill",
    description:
      "Find built-in guides by describing the task (query), or read one by handle. Read the fitting ones before building.",
    inputSchema: z.object({ query: z.string().optional(), handle: z.string().optional() }),
    annotations: READ,
    scope: "forms:read",
  },
  {
    name: "simulate",
    title: "Simulate answers",
    description:
      "Try answers on the Draft. Shows what is visible, required and failing, without a browser.",
    inputSchema: z.object({
      formId,
      answers: z.record(z.string(), z.unknown()).describe("Question ID to answer."),
    }),
    annotations: READ,
    scope: "forms:read",
  },
  {
    name: "manage_tests",
    title: "Manage Test cases",
    description:
      "Add, replace and delete Test cases, and run them all, in one call. Upsert by name.",
    inputSchema: z.object({
      formId,
      upsert: z
        .array(
          z.object({
            name: z.string(),
            answers: z.record(z.string(), z.unknown()),
            expect: z
              .looseObject({})
              .describe("visible, hidden, required, options: see the testing Skill."),
          }),
        )
        .optional(),
      delete: strings.optional().describe("Test case names."),
      run: z.boolean().optional().describe("Default true."),
    }),
    annotations: WRITE,
    scope: "forms:write",
  },
  {
    name: "check_form",
    title: "Check Form",
    description:
      "See what is left before publishing: blockers, errors, warnings, suggestions and Test results.",
    inputSchema: z.object({ formId }),
    annotations: READ,
    scope: "forms:read",
  },
  {
    name: "feedback",
    title: "Admin feedback",
    description:
      "Read the admin's open comments and wrong-path notes. Resolve each one with a note after fixing it.",
    inputSchema: z.object({
      formId,
      resolve: z.array(z.object({ commentId: z.string(), resolution: z.string() })).optional(),
    }),
    annotations: { ...WRITE, idempotentHint: true },
    scope: "forms:write",
  },
  {
    name: "revert",
    title: "Revert to Revision",
    description:
      "Restore the Draft to an earlier Revision, only when the admin asks. Later changes are replaced.",
    inputSchema: z.object({
      formId,
      revision: z.number().int().min(1).max(MAX_REVISION_NUMBER),
    }),
    annotations: { ...WRITE, destructiveHint: true },
    scope: "forms:write",
  },
  {
    name: "request_publish",
    title: "Request publish",
    description:
      "Ask the admin to publish. They confirm on the page; you cannot publish. Returns blockers if any.",
    inputSchema: z.object({ formId }),
    annotations: { ...WRITE, idempotentHint: true },
    scope: "forms:write",
  },
] as const satisfies readonly ToolDefinition[];

export type ToolName = (typeof TOOL_DEFINITIONS)[number]["name"];
export type ToolArgs<N extends ToolName> = z.infer<
  Extract<(typeof TOOL_DEFINITIONS)[number], { name: N }>["inputSchema"]
>;

/** The definitions with their wide type, for registration loops. */
export const TOOLS: readonly ToolDefinition[] = TOOL_DEFINITIONS;
