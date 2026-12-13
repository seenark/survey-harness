import { Button, buttonVariants } from "@survey-harness/ui/components/button";
import { Card } from "@survey-harness/ui/components/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@survey-harness/ui/components/dropdown-menu";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Download, Inbox } from "lucide-react";
import { useState } from "react";

import { ResponseCards } from "@/components/responses/response-cards";
import { ResponseSheet } from "@/components/responses/response-sheet";
import {
  fetchResponsesPage,
  type ResponsesPage,
  type TableRow,
} from "@/components/responses/responses-api";
import { ResponsesTable } from "@/components/responses/responses-table";
import { EmptyState, InlineError } from "@/components/states";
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
  const [openId, setOpenId] = useState<string | null>(null);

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
        <p className="text-sm text-muted-foreground">{total} คำตอบ</p>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
            <Download aria-hidden />
            ส่งออก
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="bg-card">
            <DropdownMenuItem render={<a href={`${base}/responses.csv`} download />}>
              ดาวน์โหลด CSV
            </DropdownMenuItem>
            <DropdownMenuItem render={<a href={`${base}/responses.xlsx`} download />}>
              ดาวน์โหลด Excel
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <main className="mt-6">
        {rows.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Inbox />}
              title="ยังไม่มีคำตอบ"
              description="แชร์ลิงก์สาธารณะของฟอร์มเพื่อเริ่มรับคำตอบ"
              action={
                <Link
                  to="/forms/$id/settings"
                  params={{ id }}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  ไปที่ตั้งค่าเพื่อดูลิงก์
                </Link>
              }
            />
          </Card>
        ) : (
          <>
            <div className="hidden md:block">
              <ResponsesTable formId={id} columns={columns} rows={rows} onOpen={setOpenId} />
            </div>
            <div className="md:hidden">
              <ResponseCards rows={rows} onOpen={setOpenId} />
            </div>
            <div className="mt-4 flex flex-col items-center gap-2">
              {error ? <InlineError message={error} onRetry={loadMore} /> : null}
              {rows.length < total ? (
                <Button variant="outline" size="sm" disabled={loading} onClick={loadMore}>
                  {loading ? "กำลังโหลด…" : "โหลดเพิ่ม"}
                </Button>
              ) : null}
            </div>
          </>
        )}
      </main>
      <ResponseSheet formId={id} responseId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
