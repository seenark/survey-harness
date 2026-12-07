import type { Form, Question } from "@survey-harness/engine";

/** Indented outline of the Form, for the AI to read after each change. */
export function treeSummary(form: Form): string {
  const lines: string[] = [];
  const questionLine = (q: Question, depth: number) => {
    const flags = [
      q.required ? "required" : undefined,
      q.required_if ? `required_if: ${q.required_if}` : undefined,
      q.show_if ? `show_if: ${q.show_if}` : undefined,
    ].filter(Boolean);
    const options =
      q.type === "single_choice"
        ? ` options: ${q.options
            .map((o) => (o.show_if ? `${o.value} (if ${o.show_if})` : o.value))
            .join(", ")}`
        : "";
    lines.push(
      `${"  ".repeat(depth)}- ${q.id} [${q.type}] "${q.title}"${flags.length ? ` {${flags.join("; ")}}` : ""}${options}`,
    );
    for (const child of q.children ?? []) questionLine(child, depth + 1);
  };
  lines.push(`Form "${form.title}"`);
  for (const section of form.sections) {
    lines.push(`${section.id}: ${section.title}`);
    for (const q of section.questions) questionLine(q, 1);
  }
  return lines.join("\n");
}
