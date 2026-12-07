import type { Form } from "@survey-harness/engine";

export type FormSummary = { id: string; slug: string; title: string; updatedAt: string };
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
