import type { Database } from "@coforms/db";
import {
  isQuestion,
  stripRichText,
  parseForm,
  walkItems,
  walkQuestions,
  type Form,
  type Question,
} from "@coforms/engine";
import ExcelJS from "exceljs";

export type TableColumn = { key: string; label: string };
export type CellFile = { fileId: string; filename: string };
/** What a consent or signature answer means, so the screen can word it; `text` is for exports. */
export type CellMark = "accepted" | "declined" | "signed";
export type TableCell = { text: string; mark?: CellMark; files?: CellFile[] };
export type TableRow = { id: string; cells: TableCell[] };
export type ResponsesTable = {
  columns: TableColumn[];
  rows: TableRow[];
  total: number;
  /** Pass back as `cursor` for the next older page; null when there is none. */
  nextCursor: string | null;
};
/** The last row of a page in the (submittedAt, id) descending order. */
export type ResponseCursor = { submittedAt: Date; id: string };

export function parseCursor(raw: string): ResponseCursor | null {
  const match = /^([\d-]+T[\d:.]+Z)_([\w-]+)$/.exec(raw);
  if (!match) return null;
  const submittedAt = new Date(match[1]!);
  // Postgres has no year 0; an invalid date gives NaN and fails too.
  return submittedAt.getUTCFullYear() >= 1 ? { submittedAt, id: match[2]! } : null;
}

type Labels = {
  title: string;
  options: Map<string, string>;
  matrixRows: Map<string, string>;
  matrixColumns: Map<string, string>;
};
type ParsedVersion = {
  number: number;
  form: Form;
  questions: Map<string, Question>;
  order: string[];
};

function parseVersion(number: number, document: unknown): ParsedVersion {
  const parsed = parseForm(document);
  if (!parsed.ok) throw new Error(`Stored Version ${number} is not a valid Form`);
  const questions = new Map<string, Question>();
  walkQuestions(parsed.form, (q) => questions.set(q.id, q));
  return { number, form: parsed.form, questions, order: [...questions.keys()] };
}

/** Columns and display labels merged across every published Version, newest Version winning. */
function mergeVersions(versions: ParsedVersion[]) {
  const newestFirst = [...versions].sort((a, b) => b.number - a.number);
  const ids: string[] = [];
  const labels = new Map<string, Labels>();
  for (const v of newestFirst) {
    for (const id of v.order) {
      const q = v.questions.get(id)!;
      let entry = labels.get(id);
      if (!entry) {
        entry = {
          title: stripRichText(q.title),
          options: new Map(),
          matrixRows: new Map(),
          matrixColumns: new Map(),
        };
        labels.set(id, entry);
        ids.push(id);
      }
      const add = (into: Map<string, string>, items: { value: string; label: string }[]) => {
        for (const item of items) if (!into.has(item.value)) into.set(item.value, item.label);
      };
      if ("options" in q) add(entry.options, q.options);
      if (q.type === "matrix") {
        add(entry.matrixRows, q.rows);
        add(entry.matrixColumns, q.columns);
      }
    }
  }
  return { ids, labels };
}

function formatAnswer(
  question: Question,
  value: unknown,
  labels: Labels,
  filenames: Map<string, string>,
): TableCell {
  if (value === undefined || value === null) return { text: "" };
  const label = (map: Map<string, string>, v: unknown) => map.get(String(v)) ?? String(v);
  switch (question.type) {
    case "single_choice":
    case "dropdown":
      return { text: label(labels.options, value) };
    case "multi_choice":
    case "ranking":
      return {
        text: (value as unknown[]).map((v) => label(labels.options, v)).join(", "),
      };
    case "matrix":
      return {
        text: Object.entries(value as Record<string, string>)
          .map(([r, c]) => `${label(labels.matrixRows, r)}: ${label(labels.matrixColumns, c)}`)
          .join("; "),
      };
    case "consent":
      return value === true ? { text: "Yes", mark: "accepted" } : { text: "No", mark: "declined" };
    case "signature":
      return { text: "[signature]", mark: "signed" };
    case "file_upload": {
      const files = (value as string[]).map((fileId) => ({
        fileId,
        filename: filenames.get(fileId) ?? fileId,
      }));
      return { text: files.map((f) => f.filename).join(", "), files };
    }
    default:
      return { text: String(value) };
  }
}

/**
 * The Responses table of a Form across all its Versions, newest Response first, starting after
 * `after`. `limit` omitted returns everything (exports). Null when the Form is not in the Workspace.
 */
export async function getResponsesTable(
  db: Database,
  input: { workspaceId: string; formId: string; after?: ResponseCursor; limit?: number },
): Promise<ResponsesTable | null> {
  const form = await db.form.findFirst({
    where: { id: input.formId, workspaceId: input.workspaceId },
    select: { id: true },
  });
  if (!form) return null;

  const versionRows = await db.version.findMany({ where: { formId: form.id } });
  const versions = versionRows.map((v) => parseVersion(v.number, v.document));
  const byNumber = new Map(versions.map((v) => [v.number, v]));
  const { ids, labels } = mergeVersions(versions);

  const columns: TableColumn[] = [
    { key: "version", label: "Version" },
    { key: "submittedAt", label: "Submitted at" },
    ...ids.map((id) => ({ key: id, label: labels.get(id)!.title })),
  ];

  const { after, limit } = input;
  const [total, found] = await Promise.all([
    db.response.count({ where: { formId: form.id } }),
    db.response.findMany({
      where: {
        formId: form.id,
        ...(after && {
          OR: [
            { submittedAt: { lt: after.submittedAt } },
            { submittedAt: after.submittedAt, id: { lt: after.id } },
          ],
        }),
      },
      orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      // One extra row tells whether an older page exists.
      take: limit === undefined ? undefined : limit + 1,
      include: {
        version: { select: { number: true } },
        uploadedFiles: { select: { id: true, filename: true } },
      },
    }),
  ]);

  const responses = limit === undefined ? found : found.slice(0, limit);
  const last = found.length > responses.length ? responses.at(-1) : undefined;
  const nextCursor = last ? `${last.submittedAt.toISOString()}_${last.id}` : null;

  const rows = responses.map((r): TableRow => {
    const version = byNumber.get(r.version.number)!;
    const answers = (r.answers ?? {}) as Record<string, unknown>;
    const filenames = new Map(r.uploadedFiles.map((f) => [f.id, f.filename]));
    const cells = ids.map((id): TableCell => {
      const question = version.questions.get(id);
      if (!question) return { text: "" };
      return formatAnswer(question, answers[id], labels.get(id)!, filenames);
    });
    return {
      id: r.id,
      cells: [{ text: String(r.version.number) }, { text: r.submittedAt.toISOString() }, ...cells],
    };
  });

  return { columns, rows, total, nextCursor };
}

export type ResponseDetail = {
  id: string;
  version: number;
  submittedAt: Date;
  answers: {
    questionId: string;
    title: string;
    sectionTitle: string;
    depth: number;
    text: string;
    mark?: CellMark;
    /** Image source of a signature, for `<img>` only: an SVG must never open as a document. */
    signatureUrl?: string;
    files?: (CellFile & { contentType: string; url: string })[];
  }[];
};

/**
 * One Response with every question of its Version in Form order, titled with the newest label
 * across Versions. Null when the Response is not in the Form or the Form not in the Workspace.
 */
export async function getResponseDetail(
  db: Database,
  input: { workspaceId: string; formId: string; responseId: string },
): Promise<ResponseDetail | null> {
  const response = await db.response.findFirst({
    where: {
      id: input.responseId,
      formId: input.formId,
      form: { workspaceId: input.workspaceId },
    },
    include: {
      version: { select: { number: true } },
      uploadedFiles: { select: { id: true, filename: true, contentType: true } },
    },
  });
  if (!response) return null;
  const versions = (await db.version.findMany({ where: { formId: input.formId } })).map((v) =>
    parseVersion(v.number, v.document),
  );
  const { labels } = mergeVersions(versions);
  const own = versions.find((v) => v.number === response.version.number)!;
  const values = (response.answers ?? {}) as Record<string, unknown>;
  const filesById = new Map(response.uploadedFiles.map((f) => [f.id, f]));
  const filenames = new Map(response.uploadedFiles.map((f) => [f.id, f.filename]));

  const answers: ResponseDetail["answers"] = [];
  const depths = new Map<string, number>();
  walkItems(own.form, (item, { section, parent }) => {
    const depth = parent ? depths.get(parent.id)! + (isQuestion(parent) ? 1 : 0) : 0;
    depths.set(item.id, depth);
    if (!isQuestion(item)) return;
    const entry = labels.get(item.id)!;
    const value = values[item.id];
    const cell = formatAnswer(item, value, entry, filenames);
    const fileUrl = (fileId: string) => `/api/forms/${input.formId}/files/${fileId}`;
    answers.push({
      questionId: item.id,
      title: entry.title,
      sectionTitle: stripRichText(section.title),
      depth,
      text: cell.text,
      ...(cell.mark && { mark: cell.mark }),
      // An inline drawing is stored as a data URL, an uploaded one as a file id.
      ...(cell.mark === "signed" && {
        signatureUrl: String(value).startsWith("data:image/")
          ? String(value)
          : fileUrl(String(value)),
      }),
      ...(cell.files && {
        files: cell.files.map((f) => ({
          ...f,
          contentType: filesById.get(f.fileId)?.contentType ?? "",
          url: fileUrl(f.fileId),
        })),
      }),
    });
  });
  return {
    id: response.id,
    version: response.version.number,
    submittedAt: response.submittedAt,
    answers,
  };
}

/** A whole decimal number, which includes + followed by a phone number's digits. */
const PLAIN_NUMBER = /^[+-]?\d+(\.\d+)?$/;

/** OWASP CSV-injection guard: spreadsheets run text starting with these characters as formulas. */
export const neutralize = (text: string) =>
  /^[=+\-@\t\r\n]/.test(text) && !PLAIN_NUMBER.test(text) ? `'${text}` : text;

const csvField = (raw: string) => {
  const text = neutralize(raw);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** UTF-8 CSV with a BOM so Excel reads Thai and other non-ASCII text correctly. */
export function toCsv(table: ResponsesTable): string {
  const lines = [
    table.columns.map((c) => csvField(c.label)).join(","),
    ...table.rows.map((r) => r.cells.map((c) => csvField(c.text)).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export async function toXlsx(table: ResponsesTable): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Responses");
  sheet.addRow(table.columns.map((c) => neutralize(c.label))).font = { bold: true };
  for (const row of table.rows) sheet.addRow(row.cells.map((c) => neutralize(c.text)));
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
