import type { Database } from "@coforms/db";
import type { FormImage } from "@coforms/engine";

import type { Storage } from "../storage";
import { checkImageBytes, fetchImage, imageKey, imageSize, type ImageFailure } from "./branding";
import { applyDraftOperations, getForm, type Actor, type ApplyResult } from "./forms";

const randomHex = (bytes: number) =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("hex");

/** The Form's image library (Draft), or null when the Form is not in this Workspace. */
export async function listImages(
  db: Database,
  workspaceId: string,
  formId: string,
): Promise<FormImage[] | null> {
  return (await getForm(db, workspaceId, formId))?.document.images ?? null;
}

/**
 * Validates the bytes, stores the file under a random id and adds it to the Form's image library
 * (`img_<hex>`) in one admin or AI Revision. With `asLogo` the logo points at it in the same Revision.
 */
export async function storeImage(
  db: Database,
  storage: Storage,
  input: {
    workspaceId: string;
    formId: string;
    bytes: Uint8Array;
    type: string;
    actor: Actor;
    alt?: string;
    asLogo?: boolean;
  },
): Promise<ApplyResult | ImageFailure> {
  const checked = checkImageBytes(input.bytes, input.type);
  if (!checked.ok) return checked;
  const size = imageSize(input.bytes, checked.type);
  if (!size) {
    return {
      ok: false,
      kind: "invalid_image",
      code: "image_unreadable",
      message: "Could not read the image size. The file may be damaged or truncated.",
    };
  }
  const owned = await db.form.findFirst({
    where: { id: input.formId, workspaceId: input.workspaceId },
    select: { id: true },
  });
  if (!owned) return { ok: false, kind: "not_found" };
  const fileId = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
  await storage.write(imageKey(fileId), input.bytes, checked.type);
  const image: FormImage = {
    id: `img_${randomHex(6)}`,
    fileId,
    ...size,
    ...(input.alt ? { alt: input.alt } : {}),
  };
  const applied = await applyDraftOperations(db, {
    workspaceId: input.workspaceId,
    formId: input.formId,
    ops: input.asLogo ? [{ type: "set_form", logo: { image: image.id } }] : [],
    images: [image],
    actor: input.actor,
  });
  if (!applied.ok) await storage.delete(imageKey(fileId)).catch(() => {});
  return applied;
}

/** Downloads `imageUrl` (guarded against private networks, see fetchImage) and adds it to the library. */
export async function addImageFromUrl(
  db: Database,
  storage: Storage,
  input: {
    workspaceId: string;
    formId: string;
    imageUrl: string;
    actor: Actor;
    alt?: string;
    asLogo?: boolean;
  },
) {
  const fetched = await fetchImage(input.imageUrl);
  if (!fetched.ok) return fetched;
  const { imageUrl: _url, ...rest } = input;
  return storeImage(db, storage, { ...rest, bytes: fetched.bytes, type: fetched.type });
}

/** Removes an image from the library; refused with `inUse` while the Form still points at it. The file stays until cleanup. */
export const removeImage = (
  db: Database,
  input: { workspaceId: string; formId: string; imageId: string; actor: Actor },
) =>
  applyDraftOperations(db, {
    workspaceId: input.workspaceId,
    formId: input.formId,
    ops: [],
    removeImages: [input.imageId],
    actor: input.actor,
  });

/** True when the file is in the image library of a Draft or a Version, i.e. may be shown to anyone. */
export async function isPublicImage(db: Database, fileId: string): Promise<boolean> {
  const needle = JSON.stringify([{ fileId }]);
  const rows = await db.$queryRaw<{ found: number }[]>`
    SELECT 1 AS found FROM "draft" WHERE "document" -> 'images' @> ${needle}::jsonb
    UNION ALL
    SELECT 1 FROM "version" WHERE "document" -> 'images' @> ${needle}::jsonb
    LIMIT 1`;
  return rows.length > 0;
}
