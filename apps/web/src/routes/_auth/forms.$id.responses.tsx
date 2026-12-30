import { Button, buttonVariants } from "@coforms/ui/components/button";
import { Card } from "@coforms/ui/components/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@coforms/ui/components/dropdown-menu";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { useState } from "react";

import { ResponseCards } from "@/components/responses/response-cards";
import { ResponseSheet } from "@/components/responses/response-sheet";
import {
  appendPage,
  fetchResponsesPage,
  type ResponsesPage,
} from "@/components/responses/responses-api";
import { ResponsesTable } from "@/components/responses/responses-table";
import { EmptyState, ErrorState, InlineError } from "@/components/states";
import { FORM_WIDTH } from "@/lib/form-width";
import { NotFoundError } from "@/lib/forms";

export const Route = createFileRoute("/_auth/forms/$id/responses")({
  loader: ({ params }) => fetchResponsesPage(params.id),
  errorComponent: ({ error }) => (
    <div className="container mx-auto max-w-3xl px-4 py-6">
      <ErrorState title={error instanceof NotFoundError ? "ไม่พบฟอร์มนี้" : "โหลดคำตอบไม่สำเร็จ"} />
    </div>
  ),
  component: ResponsesPage,
});

function ResponsesPage() {
  const loaded = Route.useLoaderData();
  const { id } = Route.useParams();
  // Loaded-more pages belong to the loader data they grew from; fresh loader data replaces them.
  const [grown, setGrown] = useState<{ from: ResponsesPage; page: ResponsesPage } | null>(null);
  const page = grown?.from === loaded ? grown.page : loaded;
  const { columns, rows, total, nextCursor } = page;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  async function loadMore() {
    if (!nextCursor) return;
    setLoading(true);
    setError(null);
    try {
      const next = await fetchResponsesPage(id, nextCursor);
      const merged = appendPage(page, next) ?? (await fetchResponsesPage(id));
      setGrown({ from: loaded, page: merged });
    } catch {
      setError("โหลดคำตอบเพิ่มไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }

  const base = `/api/forms/${encodeURIComponent(id)}`;

  return (
    <div className={`${FORM_WIDTH} py-6`}>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">{total} รายการ</p>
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
              {nextCursor ? (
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
