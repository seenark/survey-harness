import { Button, buttonVariants } from "@survey-harness/ui/components/button";
import { Card } from "@survey-harness/ui/components/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@survey-harness/ui/components/empty";
import { createFileRoute } from "@tanstack/react-router";
import { Download, Inbox } from "lucide-react";
import { useState } from "react";

import {
  fetchResponsesPage,
  type ResponsesPage,
  type TableRow,
} from "@/components/responses/responses-api";
import { ResponsesTable } from "@/components/responses/responses-table";
import { NotFoundError } from "@/lib/forms";

export const Route = createFileRoute("/_auth/forms/$id/responses")({
  loader: ({ params }) => fetchResponsesPage(params.id, 0),
  errorComponent: ({ error }) => (
    <div className="container mx-auto max-w-3xl px-4 py-6">
      <p className="text-muted-foreground">
        {error instanceof NotFoundError ? "ไม่พบฟอร์มนี้" : "โหลดคำตอบไม่สำเร็จ"}
      </p>
    </div>
  ),
  component: ResponsesPage,
});

function ResponsesPage() {
  const page = Route.useLoaderData();
  const { id } = Route.useParams();
  const [columns] = useState(page.columns);
  const [rows, setRows] = useState<TableRow[]>(page.rows);
  const [total, setTotal] = useState(page.total);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadMore() {
    setLoading(true);
    setError(null);
    try {
      const next: ResponsesPage = await fetchResponsesPage(id, rows.length);
      setRows((prev) => [...prev, ...next.rows]);
      setTotal(next.total);
    } catch {
      setError("โหลดคำตอบเพิ่มไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }

  const base = `/api/forms/${encodeURIComponent(id)}`;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">{total} รายการ</p>
        <div className="flex gap-2">
          <a
            href={`${base}/responses.csv`}
            download
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Download aria-hidden />
            ส่งออก CSV
          </a>
          <a
            href={`${base}/responses.xlsx`}
            download
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Download aria-hidden />
            ส่งออก Excel
          </a>
        </div>
      </header>

      <main className="mt-6">
        {rows.length === 0 ? (
          <Card>
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Inbox />
                </EmptyMedia>
                <EmptyTitle>ยังไม่มีคำตอบ</EmptyTitle>
                <EmptyDescription>เผยแพร่ฟอร์มแล้วแชร์ลิงก์ คำตอบจะมาแสดงที่นี่</EmptyDescription>
              </EmptyHeader>
            </Empty>
          </Card>
        ) : (
          <>
            <ResponsesTable formId={id} columns={columns} rows={rows} />
            <div className="mt-4 flex flex-col items-center gap-2">
              {error ? <p className="text-sm text-destructive">{error}</p> : null}
              {rows.length < total ? (
                <Button variant="outline" size="sm" disabled={loading} onClick={loadMore}>
                  {loading ? "กำลังโหลด…" : "โหลดเพิ่ม"}
                </Button>
              ) : null}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
