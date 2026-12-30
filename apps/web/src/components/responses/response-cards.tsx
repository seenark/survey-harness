import { answerText, formatSubmitted, type TableRow } from "./responses-api";

/** Phone layout: one card per response with the first two answers as a preview. */
export function ResponseCards({
  rows,
  onOpen,
}: {
  rows: TableRow[];
  onOpen: (id: string) => void;
}) {
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((row) => {
        const [version, submitted, ...answers] = row.cells;
        const preview = answers
          .map((c) => answerText(c) || c.files?.map((f) => f.filename).join(", ") || "")
          .filter(Boolean)
          .slice(0, 2);
        return (
          <li key={row.id}>
            <button
              type="button"
              onClick={() => onOpen(row.id)}
              className="flex w-full flex-col gap-1 rounded-lg border bg-card p-3 text-left active:bg-muted"
            >
              <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>{formatSubmitted(submitted?.text ?? "")}</span>
                <span>เวอร์ชัน {version?.text}</span>
              </span>
              {preview.map((text, i) => (
                <span key={i} className="line-clamp-2 text-sm break-words">
                  {text}
                </span>
              ))}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
