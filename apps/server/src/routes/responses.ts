import { Elysia } from "elysia";

import {
  getResponseDetail,
  getResponsesTable,
  parseCursor,
  toCsv,
  toXlsx,
} from "../domain/responses-table";
import type { Storage } from "../storage";
import type { RouteDeps } from "./publish";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

function intParam(raw: string | undefined, fallback: number, min: number, max: number) {
  const n = Number(raw);
  return raw !== undefined && Number.isInteger(n) ? Math.min(Math.max(n, min), max) : fallback;
}

const attachment = (filename: string, type: string) => ({
  "content-type": type,
  "content-disposition": `attachment; filename="${filename}"`,
});

export const responsesRoutes = ({
  db,
  storage,
  sessionWorkspace,
}: RouteDeps & { storage: Storage }) =>
  new Elysia()
    .get("/api/forms/:id/responses", async ({ request, params, query, status }) => {
      const current = await sessionWorkspace(request);
      if (!current) return status(401, { error: "Unauthorized" });
      const after = query.cursor === undefined ? undefined : parseCursor(query.cursor);
      if (after === null) return status(400, { error: "Invalid cursor" });
      const table = await getResponsesTable(db, {
        workspaceId: current.workspace.id,
        formId: params.id,
        after,
        limit: intParam(query.limit, DEFAULT_LIMIT, 1, MAX_LIMIT),
      });
      if (!table) return status(404, { error: "Form not found" });
      return table;
    })
    .get("/api/forms/:id/responses/:responseId", async ({ request, params, status }) => {
      const current = await sessionWorkspace(request);
      if (!current) return status(401, { error: "Unauthorized" });
      const detail = await getResponseDetail(db, {
        workspaceId: current.workspace.id,
        formId: params.id,
        responseId: params.responseId,
      });
      if (!detail) return status(404, { error: "Response not found" });
      return detail;
    })
    .get("/api/forms/:id/responses.csv", async ({ request, params, status }) => {
      const current = await sessionWorkspace(request);
      if (!current) return status(401, { error: "Unauthorized" });
      const table = await getResponsesTable(db, {
        workspaceId: current.workspace.id,
        formId: params.id,
      });
      if (!table) return status(404, { error: "Form not found" });
      const form = await db.form.findUniqueOrThrow({
        where: { id: params.id },
        select: { slug: true },
      });
      return new Response(toCsv(table), {
        headers: attachment(`${form.slug}-responses.csv`, "text/csv; charset=utf-8"),
      });
    })
    .get("/api/forms/:id/responses.xlsx", async ({ request, params, status }) => {
      const current = await sessionWorkspace(request);
      if (!current) return status(401, { error: "Unauthorized" });
      const table = await getResponsesTable(db, {
        workspaceId: current.workspace.id,
        formId: params.id,
      });
      if (!table) return status(404, { error: "Form not found" });
      const form = await db.form.findUniqueOrThrow({
        where: { id: params.id },
        select: { slug: true },
      });
      return new Response(await toXlsx(table), {
        headers: attachment(
          `${form.slug}-responses.xlsx`,
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ),
      });
    })
    .get("/api/forms/:id/files/:fileId", async ({ request, params, status }) => {
      const current = await sessionWorkspace(request);
      if (!current) return status(401, { error: "Unauthorized" });
      const file = await db.uploadedFile.findFirst({
        where: {
          id: params.fileId,
          response: { formId: params.id, form: { workspaceId: current.workspace.id } },
        },
        select: { storageKey: true, filename: true },
      });
      if (!file) return status(404, { error: "File not found" });
      return new Response(null, {
        status: 302,
        headers: {
          location: storage.presignGet(file.storageKey, undefined, { filename: file.filename }),
        },
      });
    });
