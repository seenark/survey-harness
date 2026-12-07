export type TableColumn = { key: string; label: string };
export type CellFile = { fileId: string; filename: string };
export type TableCell = { text: string; files?: CellFile[] };
export type TableRow = { id: string; cells: TableCell[] };
export type ResponsesPage = { columns: TableColumn[]; rows: TableRow[]; total: number };

export const PAGE_SIZE = 50;

export async function fetchResponsesPage(formId: string, offset: number): Promise<ResponsesPage> {
  const res = await fetch(
    `/api/forms/${encodeURIComponent(formId)}/responses?offset=${offset}&limit=${PAGE_SIZE}`,
    { credentials: "same-origin" },
  );
  if (!res.ok) throw new Error(`Could not load responses (${res.status})`);
  return res.json();
}

export const fileUrl = (formId: string, fileId: string) =>
  `/api/forms/${encodeURIComponent(formId)}/files/${encodeURIComponent(fileId)}`;
