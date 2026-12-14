import { Elysia, t } from "elysia";

import { IMAGE_FILE_ID, IMAGE_MAX_BYTES, imageKey } from "../domain/branding";
import { isPublicImage, listImages, removeImage, storeImage } from "../domain/images";
import type { RouteDeps } from "./publish";

export const brandingRoutes = ({ db, sessionWorkspace, storage }: RouteDeps) => {
  /** Admin upload: refuses with 422 (bad file) or 404; on success the image is in the library. */
  const upload = async (
    request: Request,
    formId: string,
    file: File,
    options: { asLogo: boolean; alt?: string },
  ) => {
    const current = await sessionWorkspace(request);
    if (!current) return { status: 401, body: { error: "Unauthorized" } } as const;
    if (file.size > IMAGE_MAX_BYTES) {
      return { status: 422, body: { error: "Image must be between 1 byte and 5 MB." } } as const;
    }
    const applied = await storeImage(db, storage, {
      workspaceId: current.workspace.id,
      formId,
      bytes: new Uint8Array(await file.arrayBuffer()),
      type: file.type,
      actor: { kind: "admin", label: current.user.name },
      ...options,
    });
    if (applied.ok) return { status: 200, body: { applied } } as const;
    if (applied.kind === "not_found") {
      return { status: 404, body: { error: "Form not found" } } as const;
    }
    const message = "message" in applied ? applied.message : "Could not add the image";
    return { status: 422, body: { error: message } } as const;
  };

  const notFound = () => Response.json({ error: "Image not found" }, { status: 404 });
  const serveImage = async ({ params }: { params: { fileId: string } }) => {
    // Only files in the image library of a Draft or Version are public; anything else is a 404.
    if (!IMAGE_FILE_ID.test(params.fileId) || !(await isPublicImage(db, params.fileId))) {
      return notFound();
    }
    const file = await storage.read(imageKey(params.fileId));
    if (!file) return notFound();
    return new Response(file.bytes, {
      headers: {
        "content-type": file.type,
        // The file id is random and the bytes never change.
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      },
    });
  };

  return (
    new Elysia()
      .post(
        "/api/forms/:id/logo",
        async ({ request, params, body, status }) => {
          const r = await upload(request, params.id, body.file, { asLogo: true });
          if (r.status !== 200) return status(r.status, r.body);
          const { applied } = r.body;
          return { revision: applied.revision, logo: applied.document.logo ?? null };
        },
        { body: t.Object({ file: t.File() }) },
      )
      .get("/api/forms/:id/images", async ({ request, params, status }) => {
        const current = await sessionWorkspace(request);
        if (!current) return status(401, { error: "Unauthorized" });
        const images = await listImages(db, current.workspace.id, params.id);
        return images ? { images } : status(404, { error: "Form not found" });
      })
      .post(
        "/api/forms/:id/images",
        async ({ request, params, body, status }) => {
          const r = await upload(request, params.id, body.file, { asLogo: false, alt: body.alt });
          if (r.status !== 200) return status(r.status, r.body);
          const { applied } = r.body;
          return { revision: applied.revision, images: applied.document.images ?? [] };
        },
        { body: t.Object({ file: t.File(), alt: t.Optional(t.String()) }) },
      )
      .delete("/api/forms/:id/images/:imageId", async ({ request, params, status }) => {
        const current = await sessionWorkspace(request);
        if (!current) return status(401, { error: "Unauthorized" });
        const removed = await removeImage(db, {
          workspaceId: current.workspace.id,
          formId: params.id,
          imageId: params.imageId,
          actor: { kind: "admin", label: current.user.name },
        });
        if (removed.ok)
          return { revision: removed.revision, images: removed.document.images ?? [] };
        if (removed.kind === "not_found") return status(404, { error: "Form not found" });
        if (removed.inUse) {
          return status(409, {
            code: "image_in_use",
            error: removed.message,
            imageId: removed.inUse.imageId,
            items: removed.inUse.items,
          });
        }
        return status(404, { error: removed.message });
      })
      .get("/api/public/images/:fileId", serveImage)
      // Old URL of the logo route; kept until every renderer uses /api/public/images.
      .get("/api/public/logos/:fileId", serveImage)
  );
};
