import { IMAGE_MAX_BYTES, type Form } from "@coforms/engine";

import { formatRefusal } from "./messages";

export type FormActivity = {
  id: string;
  kind: string;
  params: Record<string, unknown>;
  message: string;
  revisionId: string | null;
  createdAt: string;
};
export type FormSummary = {
  id: string;
  slug: string;
  title: string;
  updatedAt: string;
  liveVersion: number | null;
  draftDiffers: boolean;
  responseCount: number;
  latestActivity: FormActivity | null;
};
export type FormDetail = {
  id: string;
  slug: string;
  title: string;
  document: Form;
  updatedAt: string;
};

export class NotFoundError extends Error {}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { credentials: "same-origin" });
  if (res.status === 404) throw new NotFoundError(`${path} not found`);
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
  return res.json();
}

export const fetchForms = async () => (await getJson<{ forms: FormSummary[] }>("/api/forms")).forms;

export const fetchForm = (id: string) =>
  getJson<FormDetail>(`/api/forms/${encodeURIComponent(id)}`);

/** Thrown by removeImage when the image is still used; `items` are the ids that use it (`logo`, `cover`, item ids). */
export class ImageInUseError extends Error {
  constructor(readonly items: string[]) {
    super("image in use");
  }
}

const refusal = async (res: Response, fallback: string) =>
  formatRefusal(await res.json().catch(() => null), `${fallback} (${res.status})`);

async function upload(formId: string, to: "images" | "logo", file: File): Promise<void> {
  const body = new FormData();
  body.set("file", file);
  const res = await fetch(`/api/forms/${encodeURIComponent(formId)}/${to}`, {
    method: "POST",
    body,
    credentials: "same-origin",
  }).catch(() => {
    throw new Error("อัปโหลดไม่สำเร็จ");
  });
  if (res.ok) return;
  // The proxy and the server's own limit answer 413 with no body to read.
  if (res.status === 413) {
    const params = { maxMb: IMAGE_MAX_BYTES / (1024 * 1024) };
    throw new Error(formatRefusal({ code: "image_too_large", params }));
  }
  throw new Error(await refusal(res, "อัปโหลดไม่สำเร็จ"));
}

/** Adds an image to the Form's image library (a Revision by the admin). */
export const uploadImage = (formId: string, file: File) => upload(formId, "images", file);
/** Adds the image to the library and points the Form's logo at it. */
export const uploadLogo = (formId: string, file: File) => upload(formId, "logo", file);

export async function removeImage(formId: string, imageId: string): Promise<void> {
  const res = await fetch(
    `/api/forms/${encodeURIComponent(formId)}/images/${encodeURIComponent(imageId)}`,
    { method: "DELETE", credentials: "same-origin" },
  );
  if (res.status === 409) {
    const { items } = (await res.json()) as { items: string[] };
    throw new ImageInUseError(items);
  }
  if (!res.ok) throw new Error(await refusal(res, "ลบรูปไม่สำเร็จ"));
}
