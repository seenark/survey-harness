import type { Answers, Form, SubmissionError } from "@coforms/engine";

import type { FieldError } from "@/components/form-renderer/strings";

export type PublicForm = { versionNumber: number; document: Form };

export class PublicNotFoundError extends Error {}
/** The saved answers (resume token) are unknown or older than 30 days. */
export class PartialExpiredError extends Error {}
export class PartialNotFoundError extends Error {}

const enc = encodeURIComponent;
const jsonHeaders = { "content-type": "application/json" };

export async function fetchPublicForm(slug: string): Promise<PublicForm> {
  const res = await fetch(`/api/public/forms/${enc(slug)}`);
  if (res.status === 404) throw new PublicNotFoundError("This form is not published.");
  if (!res.ok) throw new Error(`Could not load the form (${res.status})`);
  return res.json();
}

export type StartedPartial = PublicForm & { token: string; sectionId: string | null };

/** Starts a partial; for a signed-in Member the server links it to them. */
export async function createPartial(slug: string): Promise<StartedPartial> {
  const res = await fetch(`/api/public/forms/${enc(slug)}/partials`, { method: "POST" });
  if (res.status === 404) throw new PublicNotFoundError("This form is not published.");
  if (!res.ok) throw new Error(`Could not start the form (${res.status})`);
  return res.json();
}

export type PartialFile = { fileId: string; questionId: string; filename: string; size: number };
export type LoadedPartial = PublicForm & {
  sectionId: string | null;
  slug: string;
  answers: Answers;
  files: PartialFile[];
  /** The latest Version's number when it is newer and not a Compatible Version; otherwise null. */
  newerVersionNumber: number | null;
};

export async function fetchPartial(token: string): Promise<LoadedPartial> {
  const res = await fetch(`/api/public/partials/${enc(token)}`);
  if (res.status === 404) throw new PartialNotFoundError("Saved answers not found.");
  if (res.status === 410) throw new PartialExpiredError("Saved answers expired.");
  if (!res.ok) throw new Error(`Could not load saved answers (${res.status})`);
  return res.json();
}

/** Discards the saved answers and their files. 404 and 410 mean they are already gone. */
export async function discardPartial(token: string): Promise<void> {
  const res = await fetch(`/api/public/partials/${enc(token)}`, { method: "DELETE" });
  if (res.status === 404) throw new PartialNotFoundError("Saved answers not found.");
  if (res.status === 410) throw new PartialExpiredError("Saved answers expired.");
  if (!res.ok) throw new Error(`Could not discard saved answers (${res.status})`);
}

export async function savePartial(
  token: string,
  answers: Answers,
  sectionId?: string,
): Promise<void> {
  const res = await fetch(`/api/public/partials/${enc(token)}`, {
    method: "PUT",
    headers: jsonHeaders,
    body: JSON.stringify({ answers, ...(sectionId ? { sectionId } : {}) }),
  });
  if (res.status === 404) throw new PartialNotFoundError("Saved answers not found.");
  if (res.status === 410) throw new PartialExpiredError("Saved answers expired.");
  if (!res.ok) throw new Error(`Could not save (${res.status})`);
}

/**
 * Copies the answers of a partial reached through someone else's link into a new partial this
 * browser alone holds. Returns the new token.
 */
export async function forkPartial(token: string): Promise<string> {
  const res = await fetch(`/api/public/partials/${enc(token)}/fork`, { method: "POST" });
  if (res.status === 404) throw new PartialNotFoundError("Saved answers not found.");
  if (res.status === 410) throw new PartialExpiredError("Saved answers expired.");
  if (!res.ok) throw new Error(`Could not open the saved answers (${res.status})`);
  return ((await res.json()) as { token: string }).token;
}

export type SubmitOutcome =
  | { ok: true; responseId: string; claimToken: string; claimExpiresAt: string }
  | { ok: false; errors: Record<string, FieldError>; message?: string };

/** Submits the saved answers of a partial; maps server errors by question id. */
export async function submitPartial(token: string): Promise<SubmitOutcome> {
  const res = await fetch(`/api/public/partials/${enc(token)}/submit`, { method: "POST" });
  if (res.status === 201) return { ok: true, ...(await res.json()) };
  if (res.status === 422) {
    const body: { errors: SubmissionError[] } = await res.json();
    return {
      ok: false,
      errors: Object.fromEntries(body.errors.map(({ questionId, ...e }) => [questionId, e])),
    };
  }
  if (res.status === 410) throw new PartialExpiredError("Saved answers expired.");
  return { ok: false, errors: {}, message: "Could not submit. Please try again." };
}

/** Requests an upload slot, PUTs the file to the presigned URL, then completes it. */
export async function uploadPartialFile(
  token: string,
  questionId: string,
  file: File,
): Promise<{ fileId: string; filename: string }> {
  const contentType = file.type || "application/octet-stream";
  const requested = await fetch(`/api/public/partials/${enc(token)}/uploads`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ questionId, filename: file.name, contentType, size: file.size }),
  });
  if (requested.status === 410) throw new PartialExpiredError("Saved answers expired.");
  if (!requested.ok) throw new Error(await uploadError(requested, "Could not upload the file."));
  const {
    fileId,
    uploadUrl,
    contentType: storedType,
  }: { fileId: string; uploadUrl: string; contentType: string } = await requested.json();

  // The server decides the stored Content-Type; the PUT must carry exactly that.
  const put = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "content-type": storedType },
    body: file,
  });
  if (!put.ok) throw new Error("Could not upload the file.");

  const done = await fetch(`/api/public/partials/${enc(token)}/uploads/${enc(fileId)}/complete`, {
    method: "POST",
  });
  if (!done.ok) throw new Error(await uploadError(done, "Could not upload the file."));
  return { fileId, filename: file.name };
}

export async function deletePartialFile(token: string, fileId: string): Promise<void> {
  const res = await fetch(`/api/public/partials/${enc(token)}/uploads/${enc(fileId)}`, {
    method: "DELETE",
  });
  if (res.status === 410) throw new PartialExpiredError("Saved answers expired.");
  if (!res.ok) throw new Error("Could not remove the file.");
}

async function uploadError(res: Response, fallback: string): Promise<string> {
  const body: { error?: string } | null = await res.json().catch(() => null);
  return res.status === 422 && body?.error ? body.error : fallback;
}
