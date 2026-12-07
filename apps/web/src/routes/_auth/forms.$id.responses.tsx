import { Button, buttonVariants } from "@survey-harness/ui/components/button";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import {
  fetchResponsesPage,
  type ResponsesPage,
  type TableRow,
} from "@/components/responses/responses-api";
import { ResponsesTable } from "@/components/responses/responses-table";
import { NotFoundError, fetchForm } from "@/lib/forms";

export const Route = createFileRoute("/_auth/forms/$id/responses")({
  loader: async ({ params }) => {
    const [form, page] = await Promise.all([
      fetchForm(params.id),
      fetchResponsesPage(params.id, 0),
    ]);
    return { form, page };
  },
  errorComponent: ({ error }) => (
    <div className="container mx-auto max-w-3xl px-4 py-6">
      <p className="text-muted-foreground">
        {error instanceof NotFoundError
          ? "This form does not exist."
          : "Could not load the responses."}
      </p>
      <Link to="/forms" className="mt-4 inline-block underline">
        Back to forms
      </Link>
    </div>
  ),
  component: ResponsesPage,
});

function ResponsesPage() {
  const { form, page } = Route.useLoaderData();
  const [columns] = useState(page.columns);
  const [rows, setRows] = useState<TableRow[]>(page.rows);
  const [total, setTotal] = useState(page.total);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadMore() {
    setLoading(true);
    setError(null);
    try {
      const next: ResponsesPage = await fetchResponsesPage(form.id, rows.length);
      setRows((prev) => [...prev, ...next.rows]);
      setTotal(next.total);
    } catch {
      setError("Could not load more responses.");
    } finally {
      setLoading(false);
    }
  }

  const base = `/api/forms/${encodeURIComponent(form.id)}`;

  return (
    <div className="mx-auto max-w-6xl px-4 py-4">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-4">
        <div className="min-w-0">
          <Link
            to="/forms/$id/preview"
            params={{ id: form.id }}
            className="text-xs text-muted-foreground underline"
          >
            Back to preview
          </Link>
          <h1 className="truncate text-xl font-bold">{form.title}</h1>
          <p className="text-sm text-muted-foreground">
            {total === 1 ? "1 response" : `${total} responses`}
          </p>
        </div>
        <div className="flex gap-2">
          <a
            href={`${base}/responses.csv`}
            download
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Export CSV
          </a>
          <a
            href={`${base}/responses.xlsx`}
            download
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Export Excel
          </a>
        </div>
      </header>

      <main className="mt-4">
        {rows.length === 0 ? (
          <p className="py-16 text-center text-muted-foreground">
            No responses yet. Share the form link once it is published.
          </p>
        ) : (
          <>
            <ResponsesTable formId={form.id} columns={columns} rows={rows} />
            <div className="mt-4 flex flex-col items-center gap-2">
              {error ? <p className="text-sm text-destructive">{error}</p> : null}
              {rows.length < total ? (
                <Button variant="outline" size="sm" disabled={loading} onClick={loadMore}>
                  {loading ? "Loading…" : "Load more"}
                </Button>
              ) : null}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
