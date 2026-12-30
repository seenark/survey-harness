import { Button } from "@coforms/ui/components/button";
import { cn } from "@coforms/ui/lib/utils";
import { Link, Outlet, createFileRoute } from "@tanstack/react-router";
import { ChevronLeftIcon, RocketIcon } from "lucide-react";
import { useState } from "react";

import { ReadinessSheet } from "@/components/readiness/publish-panel";
import { ReadinessLabel } from "@/components/readiness/status-badges";
import { NotFoundError, fetchForm } from "@/lib/forms";
import { ErrorState } from "@/components/states";
import { FormLiveContext, useFormLiveData } from "@/lib/form-live";
import { FORM_WIDTH } from "@/lib/form-width";

export const Route = createFileRoute("/_auth/forms/$id")({
  loader: ({ params }) => fetchForm(params.id),
  errorComponent: ({ error }) => (
    <div className="container mx-auto max-w-6xl px-4 py-6">
      <ErrorState
        title={error instanceof NotFoundError ? "ไม่พบฟอร์มนี้" : "โหลดฟอร์มไม่สำเร็จ"}
        action={
          <Link to="/forms" className="underline">
            กลับไปฟอร์ม
          </Link>
        }
      />
    </div>
  ),
  component: FormLayout,
});

const TABS = [
  { to: "/forms/$id/design", label: "ออกแบบ" },
  { to: "/forms/$id/responses", label: "คำตอบ" },
  { to: "/forms/$id/history", label: "ประวัติ" },
  { to: "/forms/$id/settings", label: "ตั้งค่า" },
] as const;

const CONNECTION_LABELS = {
  connecting: "กำลังเชื่อมต่อ",
  open: "เชื่อมต่อสดอยู่",
  lost: "กำลังเชื่อมต่อใหม่",
} as const;

function FormLayout() {
  const initial = Route.useLoaderData();
  const data = useFormLiveData(initial);
  const [sheetOpen, setSheetOpen] = useState(false);
  const openSheet = () => setSheetOpen(true);

  const tabs = (
    <nav aria-label="เมนูฟอร์ม" className="flex gap-1">
      {TABS.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          params={{ id: initial.id }}
          className="flex-1 rounded-md px-3 py-1.5 text-center text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:flex-none"
          activeProps={{ className: "bg-muted text-foreground" }}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );

  return (
    <FormLiveContext.Provider value={{ ...data, openReadiness: openSheet }}>
      <div className="pb-24 sm:pb-0">
        <header className="bar-translucent sticky top-12 z-30 border-b">
          <div className={cn(FORM_WIDTH, "space-y-2 py-2")}>
            <div className="flex items-center gap-3">
              <Link
                to="/forms"
                aria-label="กลับไปฟอร์ม"
                className="-ml-1.5 flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <ChevronLeftIcon className="size-5" />
              </Link>
              <h1 className="min-w-0 flex-1 truncate text-base font-semibold tracking-tight">
                {data.form.document.title}
              </h1>
              <span
                role="img"
                aria-label={CONNECTION_LABELS[data.connection]}
                className={cn(
                  "size-2 shrink-0 rounded-full transition-colors",
                  data.connection === "open" ? "bg-success" : "bg-muted-foreground/40",
                )}
              />
              <ReadinessLabel
                status={data.status}
                liveVersion={data.publication?.liveVersion ?? null}
                onClick={openSheet}
              />
              <Button className="hidden sm:inline-flex" onClick={openSheet}>
                <RocketIcon />
                เผยแพร่
              </Button>
            </div>
            {tabs}
          </div>
        </header>

        <Outlet />

        <div className="bar-translucent fixed inset-x-0 bottom-0 z-30 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:hidden">
          <Button size="lg" className="w-full" onClick={openSheet}>
            <RocketIcon />
            เผยแพร่
          </Button>
        </div>

        <ReadinessSheet
          formId={initial.id}
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          status={data.status}
          publication={data.publication}
          refresh={data.refresh}
        />
      </div>
    </FormLiveContext.Provider>
  );
}
