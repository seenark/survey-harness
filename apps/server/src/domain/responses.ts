import { parseForm, type Form } from "@survey-harness/engine";
import type { Database } from "@survey-harness/db";

export type PublicForm = { versionNumber: number; document: Form };

export function loadVersionDocument(document: unknown): Form {
  const parsed = parseForm(document);
  if (!parsed.ok)
    throw new Error(`Stored Version is not a valid Form: ${JSON.stringify(parsed.errors)}`);
  return parsed.form;
}

/** The latest published Version of the Form with this slug, or null when never published. */
export async function getPublicForm(db: Database, slug: string): Promise<PublicForm | null> {
  const version = await db.version.findFirst({
    where: { form: { slug } },
    orderBy: { number: "desc" },
  });
  if (!version) return null;
  return { versionNumber: version.number, document: loadVersionDocument(version.document) };
}
