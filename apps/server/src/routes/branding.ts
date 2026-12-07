import { Elysia, t } from "elysia";

import { LOGO_ID, LOGO_MAX_BYTES, checkLogoBytes, logoKey, storeLogo } from "../domain/branding";
import type { RouteDeps } from "./publish";

export const brandingRoutes = ({ db, sessionWorkspace, storage }: RouteDeps) =>
  new Elysia()
    .post(
      "/api/forms/:id/logo",
      async ({ request, params, body, status }) => {
        const current = await sessionWorkspace(request);
        if (!current) return status(401, { error: "Unauthorized" });
        if (body.file.size > LOGO_MAX_BYTES) {
          return status(422, { error: "Logo must be between 1 byte and 2 MB." });
        }
        const bytes = new Uint8Array(await body.file.arrayBuffer());
        const checked = checkLogoBytes(bytes, body.file.type);
        if (!checked.ok) return status(422, { error: checked.message });
        const applied = await storeLogo(db, storage, {
          workspaceId: current.workspace.id,
          formId: params.id,
          bytes,
          type: checked.type,
          actor: { kind: "admin", label: current.user.name },
        });
        if (applied.ok) return { revision: applied.revision, logo: applied.document.logo ?? null };
        if (applied.kind === "not_found") return status(404, { error: "Form not found" });
        return status(422, { error: applied.message });
      },
      { body: t.Object({ file: t.File() }) },
    )
    .get("/api/public/logos/:fileId", async ({ params, status }) => {
      if (!LOGO_ID.test(params.fileId)) return status(404, { error: "Logo not found" });
      const key = logoKey(params.fileId);
      if ((await storage.size(key)) === null) return status(404, { error: "Logo not found" });
      return new Response(null, {
        status: 302,
        headers: { location: storage.presignGet(key), "cache-control": "public, max-age=300" },
      });
    });
