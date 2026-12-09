import { Button } from "@survey-harness/ui/components/button";
import { Link, createFileRoute } from "@tanstack/react-router";
import { cn } from "@survey-harness/ui/lib/utils";
import {
  ActivityIcon,
  FlaskConicalIcon,
  HistoryIcon,
  ListTreeIcon,
  MessageSquareIcon,
  PaletteIcon,
  TableIcon,
  type LucideIcon,
} from "lucide-react";
import { useState, type KeyboardEvent } from "react";

import { BrandingPanel } from "@/components/preview/branding-panel";
import { ActivityTab } from "@/components/preview/activity-tab";
import { CommentsTab } from "@/components/preview/comments-tab";
import { PublishPanel } from "@/components/preview/publish-panel";
import { RevisionsTab } from "@/components/preview/revisions-tab";
import { StatusBadges } from "@/components/preview/status-badges";
import { StructureTab } from "@/components/preview/structure-tab";
import { TryMode } from "@/components/preview/try-mode";
import { NotFoundError, fetchForm } from "@/lib/forms";
import { usePreviewData } from "@/lib/preview";

export const Route = createFileRoute("/_auth/forms/$id/preview")({
  loader: ({ params }) => fetchForm(params.id),
  errorComponent: ({ error }) => (
    <div className="container mx-auto max-w-6xl px-4 py-6">
      <p className="text-muted-foreground">
        {error instanceof NotFoundError ? "This form does not exist." : "Could not load the form."}
      </p>
      <Link to="/forms" className="mt-4 inline-block underline">
        Back to forms
      </Link>
    </div>
  ),
  component: PreviewPage,
});

type TabId = "structure" | "activity" | "comments" | "revisions" | "try" | "branding";

const TAB_DEFS: { id: TabId; label: string; Icon: LucideIcon }[] = [
  { id: "structure", label: "Structure", Icon: ListTreeIcon },
  { id: "activity", label: "Activity", Icon: ActivityIcon },
  { id: "comments", label: "Comments", Icon: MessageSquareIcon },
  { id: "revisions", label: "Revisions", Icon: HistoryIcon },
  { id: "try", label: "Try", Icon: FlaskConicalIcon },
  { id: "branding", label: "Branding", Icon: PaletteIcon },
];

function PreviewPage() {
  const initial = Route.useLoaderData();
  const data = usePreviewData(initial);
  const [tab, setTab] = useState<TabId>("structure");
  const [commentTarget, setCommentTarget] = useState<string | null>(null);

  const openComments = data.comments.filter((c) => c.status === "open").length;

  const onTabKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const edge = event.key === "Home" ? 0 : event.key === "End" ? TAB_DEFS.length - 1 : null;
    if (!step && edge === null) return;
    event.preventDefault();
    const current = TAB_DEFS.findIndex((t) => t.id === tab);
    const next = edge ?? (current + step + TAB_DEFS.length) % TAB_DEFS.length;
    setTab(TAB_DEFS[next]!.id);
    document.getElementById(`tab-${TAB_DEFS[next]!.id}`)?.focus();
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <header className="mb-6 space-y-3">
        <nav aria-label="Breadcrumb" className="text-xs text-muted-foreground">
          <Link to="/forms" className="text-primary underline-offset-4 hover:underline">
            Forms
          </Link>
          <span aria-hidden className="mx-1.5">
            /
          </span>
          <span className="text-foreground">{data.form.document.title}</span>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <h1 className="truncate text-2xl font-semibold tracking-tight">
              {data.form.document.title}
            </h1>
            <span
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground"
              title={data.connected ? "Live updates connected" : "Reconnecting…"}
            >
              <span
                aria-hidden
                className={cn(
                  "size-2 rounded-full",
                  data.connected ? "bg-success" : "bg-muted-foreground motion-safe:animate-pulse",
                )}
              />
              {data.connected ? "Live" : "Reconnecting"}
            </span>
          </div>
          <Button
            variant="outline"
            render={<Link to="/forms/$id/responses" params={{ id: initial.id }} />}
          >
            <TableIcon />
            Responses
          </Button>
        </div>
        <StatusBadges status={data.status} />
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="min-w-0">
          <div
            role="tablist"
            aria-label="Form workspace"
            className="flex gap-1 overflow-x-auto border-b"
            onKeyDown={onTabKeyDown}
          >
            {TAB_DEFS.map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  id={`tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`panel-${id}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setTab(id)}
                  className={cn(
                    "-mb-px inline-flex shrink-0 items-center gap-1.5 rounded-t-md border-b-2 px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-ring/50",
                    active
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <Icon aria-hidden className="size-4" />
                  {label}
                  {id === "comments" && openComments > 0 ? (
                    <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
                      {openComments}
                      <span className="sr-only"> open</span>
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <main
            id={`panel-${tab}`}
            role="tabpanel"
            aria-labelledby={`tab-${tab}`}
            tabIndex={0}
            className="mt-4 pb-8 outline-none"
          >
            {tab === "structure" ? (
              <StructureTab
                document={data.form.document}
                status={data.status}
                highlighted={data.highlighted}
                onComment={(questionId) => {
                  setCommentTarget(questionId);
                  setTab("comments");
                }}
              />
            ) : null}
            {tab === "activity" ? <ActivityTab entries={data.activity} /> : null}
            {tab === "comments" ? (
              <CommentsTab
                formId={initial.id}
                document={data.form.document}
                comments={data.comments}
                targetQuestionId={commentTarget}
                onChanged={data.refresh}
              />
            ) : null}
            {tab === "revisions" ? (
              <RevisionsTab
                formId={initial.id}
                revisions={data.revisions}
                onChanged={data.refresh}
              />
            ) : null}
            {tab === "try" ? <TryMode formId={initial.id} document={data.form.document} /> : null}
            {tab === "branding" ? <BrandingPanel formId={initial.id} /> : null}
          </main>
        </div>

        <aside className="order-first lg:sticky lg:top-4 lg:order-last">
          <PublishPanel formId={initial.id} />
        </aside>
      </div>
    </div>
  );
}
