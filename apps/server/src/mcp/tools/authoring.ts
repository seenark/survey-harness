import { Form, Operation } from "@survey-harness/engine";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { applyDraftOperation, createForm, getForm } from "../../domain/forms";
import { treeSummary } from "../../domain/summary";
import { actorOf, principalOf, type ToolModule } from "../context";

const text = (value: unknown): CallToolResult => ({
  content: [
    { type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) },
  ],
});

const toolError = (value: unknown): CallToolResult => ({ ...text(value), isError: true });

const NOT_FOUND = toolError({
  error: "form_not_found",
  suggested_fix:
    "No Form with this formId exists in the admin's workspace. Use the formId returned by create_form.",
});

const CONDITION_RULES = `Conditions (show_if, required_if, option show_if) are CEL strings over EARLIER answers.
- Allowed: comparisons (== != < <= > >=), && || !, 'in' (e.g. q_fuel in ['ev','hybrid']), has(q_x), literals ('text', 1, 2.5, true) and question ids.
- Not allowed: functions other than has(), method calls, arithmetic, ternaries, macros. Anything else is an error.
- A question id evaluates to its answer: the option value for choice questions, a number for number questions, a string for text.
- A hidden or unanswered question is UNSET. Unset behaves like an evaluation error: '&&' and '||' absorb it only when the other side decides the result (true || unset is true; false && unset is false); a Condition whose final result is an error is false. So !(q_has_car == 'yes') is FALSE while q_has_car is unanswered, and hiding cascades down every chain of dependent questions. Use has(q_x) to test whether a question is answered.
- A Condition may only reference questions that appear EARLIER in the Form (document order, parents before their children).
- Ids: questions q_snake_case, sections s_snake_case, option values snake_case. Choose readable ids (q_has_car, ev_tesla), never UUIDs.
- Example: q_rating <= 2 && q_fuel == 'ev'. Beware boundaries: '< 2' and '>= 3' leave 2 unhandled.`;

const AddQuestionInput = Operation.options[0].omit({ type: true }).extend({
  formId: z.string().describe("The formId returned by create_form."),
  parentId: z
    .string()
    .describe(
      "Where to add: a section id (e.g. 's_main') to add a top-level question, or a question id to add a child question that appears under it.",
    ),
});

export const authoringTools: ToolModule = (server, { db, baseUrl }) => {
  server.registerTool(
    "create_form",
    {
      title: "Create a Form",
      description: `Creates a new Form with an empty Draft (one section, s_main) in the admin's workspace and returns its formId and a live preview URL. Give the preview URL to the admin so they can watch the Form being built in their browser.
BEFORE building anything: restate the admin's requirements as concrete test cases in your own words (which answers should show or hide which questions) and confirm them with the admin. If the admin uses vague terms such as 'low score', 'recent' or 'expensive', ask what exact threshold they mean (is 2 a low score?) instead of guessing.`,
      inputSchema: { title: z.string().min(1).describe("The Form's title, shown to respondents.") },
    },
    async ({ title }, extra) => {
      const p = principalOf(extra.authInfo);
      const form = await createForm(db, { workspaceId: p.workspaceId, title });
      return text({
        formId: form.id,
        previewUrl: `${baseUrl}/forms/${form.id}/preview`,
        tree: treeSummary(form.document),
        next: "Show the preview URL to the admin. Write test cases from the admin's words and confirm vague terms before adding questions.",
      });
    },
  );

  server.registerTool(
    "get_form",
    {
      title: "Get a Form",
      description:
        "Returns the Draft document of a Form (the full JSON) and a readable tree summary of sections, questions, nested children and Conditions. Call it before editing an existing Form so you use its real ids.",
      inputSchema: { formId: z.string().describe("The formId returned by create_form.") },
      annotations: { readOnlyHint: true },
    },
    async ({ formId }, extra) => {
      const p = principalOf(extra.authInfo);
      const form = await getForm(db, p.workspaceId, formId);
      if (!form) return NOT_FOUND;
      return text({
        formId: form.id,
        title: form.title,
        previewUrl: `${baseUrl}/forms/${form.id}/preview`,
        tree: treeSummary(form.document),
        document: form.document,
      });
    },
  );

  server.registerTool(
    "describe_schema",
    {
      title: "Describe the Form schema",
      description:
        "Returns the JSON Schema of a Form document (sections, question types and their options) and the rules of the Condition language. Read it once before writing questions or Conditions.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => text({ jsonSchema: z.toJSONSchema(Form), conditionLanguage: CONDITION_RULES }),
  );

  server.registerTool(
    "add_question",
    {
      title: "Add a question",
      description: `Adds one question to the Draft, under a section (parentId = section id) or as a child of another question (parentId = question id; the child only appears under its parent). 'index' is the position among its siblings; omit it to append.
Use readable ids (q_has_car, option value ev_tesla). Conditions (show_if / required_if) may only reference earlier questions; call describe_schema for the Condition language rules. Add questions in document order so references point backwards.
Test first: before adding questions, write test cases from the admin's own words and ask the admin about vague terms ('low score' means what number?). Returns the new tree summary. If the operation is rejected you get an error with a suggested_fix; apply it and call again.`,
      inputSchema: AddQuestionInput,
    },
    async (input, extra) => {
      const p = principalOf(extra.authInfo);
      const result = await applyDraftOperation(db, {
        workspaceId: p.workspaceId,
        formId: input.formId,
        op: {
          type: "add_question",
          parentId: input.parentId,
          index: input.index,
          question: input.question,
        },
        actor: actorOf(p),
      });
      if (!result.ok) {
        return result.kind === "not_found"
          ? NOT_FOUND
          : toolError({ error: result.message, suggested_fix: result.suggested_fix });
      }
      return text({ revision: result.revision, tree: treeSummary(result.document) });
    },
  );
};
