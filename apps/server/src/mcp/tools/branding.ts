import type { Database } from "@coforms/db";
import { Theme, Welcome, Ending, type Operation } from "@coforms/engine";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { contrastWarning } from "../../domain/branding";
import { addImageFromUrl } from "../../domain/images";
import { applyDraftOperations, type ApplyResult } from "../../domain/forms";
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

const SetThemeInput = { formId, theme: Theme.partial() };
const SetWelcomeInput = { formId, welcome: Welcome.nullable() };
const SetEndingInput = { formId, ending: Ending.nullable() };
const SetLogoInput = {
  formId,
  imageUrl: z
    .string()
    .describe("Public http(s) URL of a PNG, JPEG or WebP image up to 5 MB. SVG is not accepted."),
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
      images: applied.document.images ?? [],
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
      await applyDraftOperations(db, {
        workspaceId: p.workspaceId,
        formId: id,
        ops: [op],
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
      apply(principalOf(extra.authInfo), input.formId, { type: "set_form", theme: input.theme }),
  );

  server.registerTool(
    "set_logo",
    {
      title: "Set the Form logo from a URL",
      description:
        "Downloads an image from imageUrl (PNG, JPEG or WebP, up to 5 MB, fetched within 5 seconds; SVG is refused) and sets it as the logo shown above the Form. Ask the admin for a public image URL, or tell them they can upload a file in the branding panel of the preview page.",
      inputSchema: SetLogoInput,
    },
    async (input, extra) => {
      const p = principalOf(extra.authInfo);
      const applied = await addImageFromUrl(db, storage, {
        workspaceId: p.workspaceId,
        formId: input.formId,
        imageUrl: input.imageUrl,
        actor: actorOf(p),
        asLogo: true,
      });
      if (!applied.ok && applied.kind === "invalid_image") {
        return toolError({ error: applied.message });
      }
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
        type: "set_form",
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
        type: "set_form",
        ending: input.ending,
      }),
  );
};
