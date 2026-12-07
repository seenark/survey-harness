import type { Database } from "@survey-harness/db";
import { Operation } from "@survey-harness/engine";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { contrastWarning, fetchLogo, storeLogo } from "../../domain/branding";
import { applyDraftOperation, type ApplyResult } from "../../domain/forms";
import { getDraftStatus } from "../../domain/status";
import { treeSummary } from "../../domain/summary";
import { testsLine } from "../../domain/test-cases";
import { actorOf, principalOf, type Principal, type ToolModule } from "../context";

const text = (value: unknown): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
});
const toolError = (value: unknown): CallToolResult => ({ ...text(value), isError: true });
const NOT_FOUND = toolError({ error: "Form not found. Use the formId returned by create_form." });

const formId = z.string().describe("The formId returned by create_form.");

// Operation members by position: 7 set_theme, 8 set_logo, 9 set_welcome, 10 set_ending.
const SetThemeInput = Operation.options[7].omit({ type: true }).extend({ formId });
const SetWelcomeInput = Operation.options[9].omit({ type: true }).extend({ formId });
const SetEndingInput = Operation.options[10].omit({ type: true }).extend({ formId });
const SetLogoInput = {
  formId,
  imageUrl: z
    .string()
    .describe("Public http(s) URL of a PNG, JPEG or WebP image up to 2 MB. SVG is not accepted."),
};

const CONTRAST =
  "Text colour must be readable on the background: keep the contrast ratio of textColor on background at 4.5:1 or more (dark text on light, light text on dark). The reply carries a warning when it is lower.";

async function resultOf(
  applied: ApplyResult,
  db: Database,
  formIdValue: string,
): Promise<CallToolResult> {
  if (!applied.ok) {
    return applied.kind === "not_found"
      ? NOT_FOUND
      : toolError({ error: applied.message, suggested_fix: applied.suggested_fix });
  }
  const status = await getDraftStatus(db, formIdValue);
  const warning = contrastWarning(applied.document);
  return text({
    revision: applied.revision,
    tree: treeSummary(applied.document),
    branding: {
      theme: applied.document.theme ?? null,
      logo: applied.document.logo ?? null,
      welcome: applied.document.welcome ?? null,
      ending: applied.document.ending ?? null,
    },
    ...(warning ? { warnings: [warning] } : {}),
    issues: applied.issues.map((i) => ({
      severity: i.severity,
      code: i.code,
      message: i.message,
      location: i.location,
      suggested_fix: i.suggested_fix,
    })),
    tests: status ? testsLine(status) : undefined,
  });
}

export const brandingTools: ToolModule = (server, { db, storage }) => {
  const apply = async (p: Principal, id: string, op: Operation) =>
    resultOf(
      await applyDraftOperation(db, {
        workspaceId: p.workspaceId,
        formId: id,
        op,
        actor: actorOf(p),
      }),
      db,
      id,
    );

  server.registerTool(
    "set_theme",
    {
      title: "Set the Form theme",
      description: `Changes the look of the Form. Give only the fields to change: brandColor (buttons, accents), textColor, background (hex like #2563eb), roundness (none | small | medium | large). Missing fields keep their value. ${CONTRAST} Returns the tree, issues and the current branding.`,
      inputSchema: SetThemeInput,
    },
    async (input, extra) =>
      apply(principalOf(extra.authInfo), input.formId, { type: "set_theme", theme: input.theme }),
  );

  server.registerTool(
    "set_logo",
    {
      title: "Set the Form logo from a URL",
      description:
        "Downloads an image from imageUrl (PNG, JPEG or WebP, up to 2 MB, fetched within 5 seconds; SVG is refused) and sets it as the logo shown above the Form. Ask the admin for a public image URL, or tell them they can upload a file in the branding panel of the preview page.",
      inputSchema: SetLogoInput,
    },
    async (input, extra) => {
      const p = principalOf(extra.authInfo);
      const fetched = await fetchLogo(input.imageUrl);
      if (!fetched.ok) return toolError({ error: fetched.message });
      const applied = await storeLogo(db, storage, {
        workspaceId: p.workspaceId,
        formId: input.formId,
        bytes: fetched.bytes,
        type: fetched.type,
        actor: actorOf(p),
      });
      return resultOf(applied, db, input.formId);
    },
  );

  server.registerTool(
    "set_welcome",
    {
      title: "Set the welcome screen",
      description:
        "Sets the welcome card shown before the first question (title, optional body and buttonLabel), or removes it with welcome: null.",
      inputSchema: SetWelcomeInput,
    },
    async (input, extra) =>
      apply(principalOf(extra.authInfo), input.formId, {
        type: "set_welcome",
        welcome: input.welcome,
      }),
  );

  server.registerTool(
    "set_ending",
    {
      title: "Set the ending screen",
      description:
        "Sets the thank-you card shown after submitting (title, optional body), or removes it with ending: null.",
      inputSchema: SetEndingInput,
    },
    async (input, extra) =>
      apply(principalOf(extra.authInfo), input.formId, {
        type: "set_ending",
        ending: input.ending,
      }),
  );
};
