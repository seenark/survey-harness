export type TableColumn = { key: string; label: string };
export type CellFile = { fileId: string; filename: string };
export type CellMark = "accepted" | "declined" | "signed";
export type TableCell = { text: string; mark?: CellMark; files?: CellFile[] };
export type TableRow = { id: string; cells: TableCell[] };
export type ResponsesPage = {
  columns: TableColumn[];
  rows: TableRow[];
  total: number;
  nextCursor: string | null;
};

export const PAGE_SIZE = 50;

const MARK_TEXT: Record<CellMark, string> = {
  accepted: "ยอมรับ",
  declined: "ไม่ยอมรับ",
  signed: "ลงชื่อแล้ว",
};

/** How an answer reads on screen. */
export const answerText = (a: { text: string; mark?: CellMark }) =>
  a.mark ? MARK_TEXT[a.mark] : a.text;

/** `shown` with `next` added, or null when the columns changed and the table must be reloaded. */
export function appendPage(shown: ResponsesPage, next: ResponsesPage): ResponsesPage | null {
  const same =
    shown.columns.length === next.columns.length &&
    shown.columns.every((c, i) => {
      const other = next.columns[i]!;
      return c.key === other.key && c.label === other.label;
    });
  return same ? { ...next, rows: [...shown.rows, ...next.rows] } : null;
}

export async function fetchResponsesPage(formId: string, cursor?: string): Promise<ResponsesPage> {
  const query = new URLSearchParams({ limit: String(PAGE_SIZE), ...(cursor && { cursor }) });
  const res = await fetch(`/api/forms/${encodeURIComponent(formId)}/responses?${query}`, {
    credentials: "same-origin",
  });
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
  mark?: CellMark;
  signatureUrl?: string;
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
