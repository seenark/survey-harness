import type { Form, Item, Question } from "@coforms/engine";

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
  const itemLine = (item: Item, depth: number) => {
    const pad = "  ".repeat(depth);
    const gate = item.show_if ? ` {show_if: ${item.show_if}}` : "";
    switch (item.type) {
      case "group":
        lines.push(`${pad}- ${item.id} [group] "${item.title}"${gate}`);
        for (const child of item.items) itemLine(child, depth + 1);
        return;
      case "row":
        lines.push(`${pad}- ${item.id} [row]${gate}`);
        item.columns.forEach((cells, c) => {
          lines.push(`${pad}  column ${c}:`);
          for (const cell of cells) itemLine(cell, depth + 2);
        });
        return;
      case "text_block":
        lines.push(`${pad}- ${item.id} [text_block] "${item.body.slice(0, 40)}"${gate}`);
        return;
      case "image":
        lines.push(`${pad}- ${item.id} [image] ${item.image} "${item.alt}"${gate}`);
        return;
      default:
        questionLine(item, depth);
    }
  };
  lines.push(`Form "${form.title}"`);
  for (const section of form.sections) {
    lines.push(
      `${section.id}: ${section.title}${section.show_if ? ` {show_if: ${section.show_if}}` : ""}`,
    );
    for (const item of section.items) itemLine(item, 1);
  }
  return lines.join("\n");
}
