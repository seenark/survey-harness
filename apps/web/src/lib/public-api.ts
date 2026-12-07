import type { Answers, Form } from "@survey-harness/engine";

export type PublicForm = { versionNumber: number; document: Form };

export class PublicNotFoundError extends Error {}

export async function fetchPublicForm(slug: string): Promise<PublicForm> {
  const res = await fetch(`/api/public/forms/${encodeURIComponent(slug)}`);
  if (res.status === 404) throw new PublicNotFoundError("This form is not published.");
  if (!res.ok) throw new Error(`Could not load the form (${res.status})`);
  return res.json();
}

export type SubmitOutcome =
  | { ok: true; responseId: string }
  | { ok: false; errors: Record<string, string>; message?: string };

/** Posts answers pinned to the Version the respondent saw; maps server errors by question id. */
export async function submitPublicResponse(
  slug: string,
  versionNumber: number,
  answers: Answers,
): Promise<SubmitOutcome> {
  const res = await fetch(`/api/public/forms/${encodeURIComponent(slug)}/responses`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ versionNumber, answers }),
  });
  if (res.status === 201) return { ok: true, responseId: (await res.json()).responseId };
  if (res.status === 422) {
    const body: { errors: { questionId: string; message: string }[] } = await res.json();
    return {
      ok: false,
      errors: Object.fromEntries(body.errors.map((e) => [e.questionId, e.message])),
    };
  }
  return { ok: false, errors: {}, message: "Could not submit. Please try again." };
}
