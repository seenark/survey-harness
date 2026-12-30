import { Card } from "@coforms/ui/components/card";

import {
  answerText,
  fileUrl,
  formatSubmitted,
  type TableCell,
  type TableColumn,
  type TableRow,
} from "./responses-api";

const COLUMN_LABELS: Record<string, string> = { version: "เวอร์ชัน", submittedAt: "ส่งเมื่อ" };

// The first two columns (Version, Submitted at) stay pinned while the rest scrolls sideways.
const STICKY = [
  "sticky left-0 z-10 w-20 min-w-20 bg-card group-hover/row:bg-muted",
  "sticky left-20 z-10 w-48 min-w-48 border-r bg-card group-hover/row:bg-muted",
];

const URL_TEXT = /^https?:\/\/\S+$/;

function Cell({ formId, cell }: { formId: string; cell: TableCell }) {
  if (URL_TEXT.test(cell.text) && !cell.files?.length) {
    return (
      <a
        href={cell.text}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        className="text-primary underline-offset-4 hover:underline"
      >
        {cell.text}
      </a>
    );
  }
  if (!cell.files?.length) return <>{answerText(cell)}</>;
  return (
    <span className="flex flex-col gap-0.5">
      {cell.files.map((f) => (
        <a
          key={f.fileId}
          href={fileUrl(formId, f.fileId)}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="text-primary underline-offset-4 hover:underline"
        >
          {f.filename}
        </a>
      ))}
    </span>
  );
}

export function ResponsesTable({
  formId,
  columns,
  rows,
  onOpen,
}: {
  formId: string;
  columns: TableColumn[];
  rows: TableRow[];
  onOpen: (id: string) => void;
}) {
  return (
    <Card className="gap-0 overflow-hidden p-0">
      <div className="max-h-[70vh] overflow-auto">
        <table className="w-max min-w-full border-collapse text-sm">
          <thead className="sticky top-0 z-20">
            <tr className="border-b bg-muted">
              {columns.map((c, i) => (
                <th
                  key={c.key}
                  className={`px-3 py-2.5 text-left font-medium whitespace-nowrap ${
                    STICKY[i]?.replace("bg-card group-hover/row:bg-muted", "bg-muted") ?? "max-w-xs"
                  }`}
                >
                  {COLUMN_LABELS[c.key] ?? c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                tabIndex={0}
                onClick={() => onOpen(row.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onOpen(row.id);
                }}
                className="group/row cursor-pointer border-b transition-colors last:border-b-0 even:bg-muted/30 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
              >
                {row.cells.map((cell, i) => (
                  <td
                    key={columns[i]?.key ?? i}
                    className={`px-3 py-2.5 align-top ${
                      STICKY[i] ?? "max-w-xs min-w-32 whitespace-pre-wrap break-words"
                    } ${i === 1 ? "whitespace-nowrap" : ""}`}
                  >
                    {i === 1 ? formatSubmitted(cell.text) : <Cell formId={formId} cell={cell} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
