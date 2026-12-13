import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { requestPublish } from "../../domain/publish";
import { actorOf, principalOf, type ToolModule } from "../context";

const text = (value: unknown, isError = false): CallToolResult => ({
  content: [
    { type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) },
  ],
  ...(isError ? { isError: true } : {}),
});

export const lifecycleTools: ToolModule = (server, { db, baseUrl }) => {
  server.registerTool(
    "publish",
    {
      title: "Request publishing",
      description:
        "Asks to publish the Form. This does NOT publish: only the admin can, by confirming on the preview page. Returns the preview URL to give the admin and any blockers (validation errors, missing or failing tests, uncovered Conditions) that must be fixed first.",
      inputSchema: { formId: z.string().describe("The formId returned by create_form.") },
    },
    async ({ formId }, extra) => {
      const p = principalOf(extra.authInfo);
      const result = await requestPublish(db, {
        workspaceId: p.workspaceId,
        formId,
        actor: actorOf(p),
      });
      if (!result.ok) {
        return text(
          {
            error: "form_not_found",
            suggested_fix:
              "No Form with this formId exists in the admin's workspace. Use the formId returned by create_form.",
          },
          true,
        );
      }
      const previewUrl = `${baseUrl}/forms/${formId}/preview`;
      const blockers = result.publishable
        ? "No blockers: the Form is ready to publish."
        : `Blockers to resolve first: ${result.blockers.map((b) => b.message).join("; ")}.`;
      return text(
        `The Form is NOT published. Publishing needs the admin's confirmation: ask them to open ${previewUrl} and press Publish there. ${blockers}`,
      );
    },
  );
};
