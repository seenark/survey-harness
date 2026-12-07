import { fileUrl, type TableCell, type TableColumn, type TableRow } from "./responses-api";

// The first two columns (Version, Submitted at) stay pinned while the rest scrolls sideways.
const STICKY = [
  "sticky left-0 z-10 w-20 min-w-20 bg-background",
  "sticky left-20 z-10 w-48 min-w-48 border-r bg-background",
];

function Cell({ formId, cell }: { formId: string; cell: TableCell }) {
  if (!cell.files?.length) return <>{cell.text}</>;
  return (
    <span className="flex flex-col gap-0.5">
      {cell.files.map((f) => (
        <a
          key={f.fileId}
          href={fileUrl(formId, f.fileId)}
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          {f.filename}
        </a>
      ))}
    </span>
  );
}

function formatSubmitted(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function ResponsesTable({
  formId,
  columns,
  rows,
}: {
  formId: string;
  columns: TableColumn[];
  rows: TableRow[];
}) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-max min-w-full border-collapse text-sm">
        <thead>
          <tr className="border-b bg-muted">
            {columns.map((c, i) => (
              <th
                key={c.key}
                className={`px-3 py-2 text-left font-medium whitespace-nowrap ${
                  STICKY[i]?.replace("bg-background", "bg-muted") ?? "max-w-xs"
                }`}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b last:border-b-0">
              {row.cells.map((cell, i) => (
                <td
                  key={columns[i]?.key ?? i}
                  className={`px-3 py-2 align-top ${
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
  );
}
