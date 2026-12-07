import { Elysia, t } from "elysia";

import { getPublicForm, submitResponse } from "../domain/responses";
import type { RouteDeps } from "./publish";

export const publicRoutes = ({ db }: RouteDeps) =>
  new Elysia()
    .get("/api/public/forms/:slug", async ({ params, status }) => {
      const form = await getPublicForm(db, params.slug);
      if (!form) return status(404, { error: "Form not found" });
      return form;
    })
    .post(
      "/api/public/forms/:slug/responses",
      async ({ params, body, status }) => {
        const result = await submitResponse(db, {
          slug: params.slug,
          versionNumber: body.versionNumber,
          answers: body.answers,
        });
        if (result.ok) return status(201, { responseId: result.responseId });
        if (result.kind === "not_found") return status(404, { error: "Form not found" });
        return status(422, { errors: result.errors });
      },
      {
        body: t.Object({
          versionNumber: t.Integer(),
          answers: t.Record(t.String(), t.Unknown()),
        }),
      },
    );
