import { Form, Operation } from "@survey-harness/engine";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { applyDraftOperation, createForm, getForm } from "../../domain/forms";
import { getDraftStatus } from "../../domain/status";
import { treeSummary } from "../../domain/summary";
import { testsLine } from "../../domain/test-cases";
import { actorOf, principalOf, type Principal, type ToolModule } from "../context";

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

const formId = z.string().describe("The formId returned by create_form.");

/** Input of an engine Operation member as a tool: the discriminator is implied by the tool. */
const AddQuestionInput = Operation.options[0].omit({ type: true }).extend({
  formId,
  parentId: z
    .string()
    .describe(
      "Where to add: a section id (e.g. 's_main') to add a top-level question, or a question id to add a child question that appears under it.",
    ),
});
const UpdateQuestionInput = Operation.options[1].omit({ type: true }).extend({ formId });
const MoveInput = Operation.options[2].omit({ type: true }).extend({ formId });
const DeleteQuestionInput = Operation.options[3].omit({ type: true }).extend({ formId });
const RenameIdInput = Operation.options[4].omit({ type: true }).extend({
  formId,
  questionId: z
    .string()
    .optional()
    .describe(
      "Omit to rename a question or section id (from -> to). Give a question id to rename an OPTION VALUE of that question instead (from and to are then option values).",
    ),
});
const SetConditionInput = Operation.options[6].omit({ type: true }).extend({ formId });
const SetTitleInput = Operation.options[11].omit({ type: true }).extend({ formId });

/**
 * Applies `op` and builds the reply every write tool shares: the tree, the validation issues
 * (with suggested fixes) and the test status line. Engine refusals become tool errors.
 */
async function writeResult(
  db: Parameters<typeof applyDraftOperation>[0],
  p: Principal,
  formId: string,
  op: Operation,
): Promise<CallToolResult> {
  const result = await applyDraftOperation(db, {
    workspaceId: p.workspaceId,
    formId,
    op,
    actor: actorOf(p),
  });
  if (!result.ok) {
    return result.kind === "not_found"
      ? NOT_FOUND
      : toolError({ error: result.message, suggested_fix: result.suggested_fix });
  }
  const status = await getDraftStatus(db, formId);
  return text({
    revision: result.revision,
    tree: treeSummary(result.document),
    ...(result.notes.length > 0 ? { notes: result.notes } : {}),
    issues: result.issues.map((i) => ({
      severity: i.severity,
      code: i.code,
      message: i.message,
      location: i.location,
      suggested_fix: i.suggested_fix,
    })),
    tests: status ? testsLine(status) : undefined,
  });
}

const AFTER_WRITE =
  "Returns the tree summary, the validation issues this Form now has (severity, code, message, location, suggested_fix) and the test status line. Fix every error before continuing; read warnings. If the operation is refused you get an error with a suggested_fix: apply it and call again.";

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
    async (input, extra) =>
      writeResult(db, principalOf(extra.authInfo), input.formId, {
        type: "add_question",
        parentId: input.parentId,
        index: input.index,
        question: input.question,
      }),
  );

  server.registerTool(
    "update_question",
    {
      title: "Update a question",
      description: `Changes fields of one existing question: title, description, required, required_if, show_if, options, type-specific settings. 'patch' holds only the fields to change (not id or children); a null value removes that field. To change the type, null out fields the new type lacks. Use set_condition for Conditions and rename_id for ids. ${AFTER_WRITE}`,
      inputSchema: UpdateQuestionInput,
    },
    async (input, extra) =>
      writeResult(db, principalOf(extra.authInfo), input.formId, {
        type: "update_question",
        questionId: input.questionId,
        patch: input.patch,
      }),
  );

  server.registerTool(
    "move_question",
    {
      title: "Move a question",
      description: `Moves a question (with its children) under newParentId (a section id, or a question id to make it a child) at position 'index' among that parent's questions after removal; omit index to append. Conditions may only read EARLIER questions, so a move that puts a question before one it depends on is refused. ${AFTER_WRITE}`,
      inputSchema: MoveInput,
    },
    async (input, extra) =>
      writeResult(db, principalOf(extra.authInfo), input.formId, {
        type: "move",
        questionId: input.questionId,
        newParentId: input.newParentId,
        index: input.index,
      }),
  );

  server.registerTool(
    "delete_question",
    {
      title: "Delete a question",
      description: `Deletes a question and its children. Refused while other Conditions read it; the error lists them. Fix by editing those Conditions with set_condition, or pass force: true to remove them (the guarded questions become always visible / no longer conditionally required) - only with the admin's agreement. ${AFTER_WRITE}`,
      inputSchema: DeleteQuestionInput,
    },
    async (input, extra) =>
      writeResult(db, principalOf(extra.authInfo), input.formId, {
        type: "delete_question",
        questionId: input.questionId,
        force: input.force,
      }),
  );

  server.registerTool(
    "rename_id",
    {
      title: "Rename an id or option value",
      description: `Renames a question/section id (from -> to) and rewrites every Condition that mentions it. Pass questionId to rename an option value of that question instead (from and to are option values; Conditions comparing the question to it are rewritten). Ids and option values that a published Version already used can NOT be renamed (responses refer to them): add a new question and delete the old one instead. Ids stay readable snake_case (q_..., s_...). ${AFTER_WRITE}`,
      inputSchema: RenameIdInput,
    },
    async (input, extra) =>
      writeResult(
        db,
        principalOf(extra.authInfo),
        input.formId,
        input.questionId
          ? {
              type: "rename_option_value",
              questionId: input.questionId,
              from: input.from,
              to: input.to,
            }
          : { type: "rename_id", from: input.from, to: input.to },
      ),
  );

  server.registerTool(
    "set_condition",
    {
      title: "Set or remove a Condition",
      description: `Sets (or, with condition: null, removes) a CEL Condition. field is 'show_if' or 'required_if'; give optionValue to target that option's show_if instead of the question's. The condition is a CEL string over EARLIER answers (see describe_schema for the rules), e.g. q_rating <= 2. Boundaries matter: '< 2' and '>= 3' leave 2 unhandled and validation reports a condition_gap. Write or update test cases first, then run_tests. ${AFTER_WRITE}`,
      inputSchema: SetConditionInput,
    },
    async (input, extra) =>
      writeResult(db, principalOf(extra.authInfo), input.formId, {
        type: "set_condition",
        questionId: input.questionId,
        optionValue: input.optionValue,
        field: input.field,
        condition: input.condition,
      }),
  );

  server.registerTool(
    "set_title",
    {
      title: "Set the Form title",
      description: `Changes the title shown to respondents. ${AFTER_WRITE}`,
      inputSchema: SetTitleInput,
    },
    async (input, extra) =>
      writeResult(db, principalOf(extra.authInfo), input.formId, {
        type: "set_title",
        title: input.title,
      }),
  );
};
