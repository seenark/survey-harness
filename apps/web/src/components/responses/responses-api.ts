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

export type ResponseFile = { fileId: string; filename: string; contentType: string; url: string };
export type ResponseAnswer = {
  questionId: string;
  title: string;
  sectionTitle: string | null;
  depth: number;
  text: string;
  files?: ResponseFile[];
};
export type ResponseDetail = {
  id: string;
  version: number;
  submittedAt: string;
  answers: ResponseAnswer[];
};

export async function fetchResponse(formId: string, responseId: string): Promise<ResponseDetail> {
  const res = await fetch(
    `/api/forms/${encodeURIComponent(formId)}/responses/${encodeURIComponent(responseId)}`,
    { credentials: "same-origin" },
  );
  if (!res.ok) throw new Error(`Could not load response (${res.status})`);
  return res.json();
}

export function formatSubmitted(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });
}
