import { Button } from "@coforms/ui/components/button";
import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { SparklesIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { ConnectSteps } from "@/components/connect-steps";
import { EmptyState, InlineError, SkeletonRows } from "@/components/states";
import { formatWhen } from "@/lib/format";
import { fetchForms } from "@/lib/forms";
import type { FormSummary } from "@/lib/forms";
import { formatActivity } from "@/lib/messages";
import { useWorkspaceEvents } from "@/lib/workspace-events";

export const Route = createFileRoute("/_auth/forms/")({
  loader: fetchForms,
  pendingComponent: () => (
    <div className="container mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">ฟอร์ม</h1>
      <SkeletonRows rows={4} className="mt-6" />
    </div>
  ),
  errorComponent: ({ reset }) => {
    const router = useRouter();
    return (
      <div className="container mx-auto max-w-3xl px-4 py-8">
        <InlineError
          message="โหลดรายการฟอร์มไม่สำเร็จ"
          onRetry={() => {
            reset();
            void router.invalidate();
          }}
        />
      </div>
    );
  },
  component: FormsPage,
});

function FormState({ form }: { form: FormSummary }) {
  if (form.liveVersion === null) {
    return <span className="text-muted-foreground">ฉบับร่าง</span>;
  }
  return (
    <span>
      เผยแพร่แล้ว v{form.liveVersion}
      {form.draftDiffers ? (
        <span className="ml-2 inline-flex items-center gap-1 text-primary">
          <span aria-hidden className="size-1.5 rounded-full bg-primary" />
          มีการแก้ไขที่ยังไม่เผยแพร่
        </span>
      ) : null}
    </span>
  );
}

function FormsPage() {
  const forms = Route.useLoaderData();
  const router = useRouter();
  const [created, setCreated] = useState<string[]>([]);

  useWorkspaceEvents(
    (e) => {
      if (e.type === "client_used" || e.type === "client_revoked") return;
      if (e.type === "form_created" && e.formId) {
        const id = e.formId;
        setCreated((c) => (c.includes(id) ? c : [...c, id]));
      }
      void router.invalidate();
    },
    () => void router.invalidate(),
  );

  const cards = created
    .map((id) => forms.find((f) => f.id === id))
    .filter((f): f is FormSummary => f !== undefined);

  return (
    <div className="container mx-auto max-w-3xl space-y-4 px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">ฟอร์ม</h1>

      {cards.map((form) => (
        <div
          key={form.id}
          role="status"
          className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3 pl-4"
        >
          <SparklesIcon className="size-4 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-muted-foreground">ผู้ช่วย AI สร้างฟอร์มใหม่</p>
            <p className="truncate font-medium">{form.title}</p>
          </div>
          <Button
            size="sm"
            className="h-11 active:scale-[0.97] sm:h-8"
            render={<Link to="/forms/$id" params={{ id: form.id }} />}
          >
            เปิด
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-11 active:scale-[0.97] sm:size-8"
            aria-label="ปิด"
            onClick={() => setCreated((c) => c.filter((id) => id !== form.id))}
          >
            <XIcon />
          </Button>
        </div>
      ))}

      {forms.length === 0 ? (
        <>
          <EmptyState
            title="ยังไม่มีฟอร์ม"
            description="เชื่อมต่อผู้ช่วย AI ด้านล่าง แล้วบอกให้สร้างฟอร์มแรกของคุณ"
          />
          <ConnectSteps />
        </>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {forms.map((form) => (
            <li key={form.id}>
              <Link
                to="/forms/$id"
                params={{ id: form.id }}
                className="flex min-h-11 flex-col gap-1 px-4 py-3 transition-[background-color,transform] hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset active:scale-[0.99] active:bg-muted"
              >
                <span className="truncate font-medium">{form.title}</span>
                <span className="text-sm">
                  <FormState form={form} />
                  <span className="text-muted-foreground"> · {form.responseCount} รายการ</span>
                </span>
                {form.latestActivity ? (
                  <span className="truncate text-sm text-muted-foreground">
                    {formatActivity(form.latestActivity)} ·{" "}
                    <time dateTime={form.latestActivity.createdAt}>
                      {formatWhen(form.latestActivity.createdAt)}
                    </time>
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
