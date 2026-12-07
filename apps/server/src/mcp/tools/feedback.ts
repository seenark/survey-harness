import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { getOpenFeedback, resolveComment } from "../../domain/comments";
import { revertToRevision } from "../../domain/revisions";
import { treeSummary } from "../../domain/summary";
import { actorOf, principalOf, type ToolModule } from "../context";

const text = (value: unknown, isError = false): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
  ...(isError ? { isError: true } : {}),
});

const FORM_NOT_FOUND = text(
  {
    error: "form_not_found",
    suggested_fix:
      "No Form with this formId exists in the admin's workspace. Use the formId returned by create_form.",
  },
  true,
);

export const feedbackTools: ToolModule = (server, { db }) => {
  server.registerTool(
    "get_feedback",
    {
      title: "Get the admin's feedback",
      description:
        "Returns the open comments and wrong-path notes the admin left on the preview page, each with the question it is about (id, type, title, Conditions) and, for wrong-path notes, the try-mode answers that produced the wrong path. Call this when the admin says 'fix per comments'. Fix each item with the editing tools, then call resolve_feedback with a short note of what you changed.",
      inputSchema: { formId: z.string().describe("The formId returned by create_form.") },
      annotations: { readOnlyHint: true },
    },
    async ({ formId }, extra) => {
      const p = principalOf(extra.authInfo);
      const items = await getOpenFeedback(db, p.workspaceId, formId);
      if (!items) return FORM_NOT_FOUND;
      return text({
        open: items.map((i) => ({
          commentId: i.id,
          kind: i.kind,
          body: i.body,
          questionId: i.questionId,
          question: i.question,
          answers: i.kind === "wrong_path" ? i.answers : undefined,
          createdAt: i.createdAt,
        })),
      });
    },
  );

  server.registerTool(
    "resolve_feedback",
    {
      title: "Resolve a comment",
      description:
        "Marks one comment or wrong-path note resolved, with a short resolution text saying what you changed (shown to the admin). Call it after fixing the item reported by get_feedback.",
      inputSchema: {
        formId: z.string().describe("The formId returned by create_form."),
        commentId: z.string().describe("The commentId from get_feedback."),
        resolution: z.string().describe("What you did about it, one or two sentences."),
      },
    },
    async ({ formId, commentId, resolution }, extra) => {
      const p = principalOf(extra.authInfo);
      const result = await resolveComment(db, {
        workspaceId: p.workspaceId,
        formId,
        commentId,
        resolution,
      });
      if (!result.ok) {
        return text(
          {
            error: "comment_not_found",
            suggested_fix: "Call get_feedback to list the open commentIds for this Form.",
          },
          true,
        );
      }
      return text({ commentId, status: "resolved" });
    },
  );

  server.registerTool(
    "revert",
    {
      title: "Revert the Draft to a past Revision",
      description:
        "Restores the Draft to the document of an earlier Revision. It is recorded as a new Revision; nothing in the history is removed. Revision numbers are listed on the preview page's Revisions tab and returned by the editing tools.",
      inputSchema: {
        formId: z.string().describe("The formId returned by create_form."),
        revision: z.number().int().min(1).describe("The Revision number to restore."),
      },
    },
    async ({ formId, revision }, extra) => {
      const p = principalOf(extra.authInfo);
      const result = await revertToRevision(db, {
        workspaceId: p.workspaceId,
        formId,
        number: revision,
        actor: actorOf(p),
      });
      if (!result.ok) {
        return text(
          {
            error: "revision_not_found",
            suggested_fix: "Use a Revision number that exists for this Form (1 up to the latest).",
          },
          true,
        );
      }
      return text({ revision: result.revision, tree: treeSummary(result.document) });
    },
  );
};
