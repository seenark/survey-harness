import { Button } from "@survey-harness/ui/components/button";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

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
    <div className="container mx-auto max-w-3xl px-4 py-6">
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

function PreviewPage() {
  const initial = Route.useLoaderData();
  const data = usePreviewData(initial);
  const [tab, setTab] = useState<TabId>("structure");
  const [commentTarget, setCommentTarget] = useState<string | null>(null);

  const openComments = data.comments.filter((c) => c.status === "open").length;
  const tabs: { id: TabId; label: string }[] = [
    { id: "structure", label: "Structure" },
    { id: "activity", label: "Activity" },
    { id: "comments", label: openComments > 0 ? `Comments (${openComments})` : "Comments" },
    { id: "revisions", label: "Revisions" },
    { id: "try", label: "Try" },
    { id: "branding", label: "Branding" },
  ];

  return (
    <div className="mx-auto flex h-full max-w-4xl flex-col px-4 py-4">
      <header className="space-y-3 border-b pb-4">
        <div className="flex items-baseline justify-between gap-4">
          <div className="min-w-0">
            <Link to="/forms" className="text-xs text-muted-foreground underline">
              All forms
            </Link>
            <h1 className="truncate text-xl font-bold">{data.form.document.title}</h1>
          </div>
          <div className="flex shrink-0 items-baseline gap-4">
            <a href={`/forms/${initial.id}/responses`} className="text-xs underline">
              Responses
            </a>
            <span
              className={`text-xs ${data.connected ? "text-emerald-600" : "text-muted-foreground"}`}
              title={data.connected ? "Live updates connected" : "Reconnecting…"}
            >
              {data.connected ? "● Live" : "○ Reconnecting"}
            </span>
          </div>
        </div>
        <StatusBadges status={data.status} />
        <PublishPanel formId={initial.id} />
      </header>

      <nav className="mt-4 flex gap-1 border-b" role="tablist">
        {tabs.map((t) => (
          <Button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            variant={tab === t.id ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </Button>
        ))}
      </nav>

      <main className="mt-4 flex-1 overflow-y-auto pb-8" role="tabpanel">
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
          <RevisionsTab formId={initial.id} revisions={data.revisions} onChanged={data.refresh} />
        ) : null}
        {tab === "try" ? <TryMode formId={initial.id} document={data.form.document} /> : null}
        {tab === "branding" ? <BrandingPanel formId={initial.id} /> : null}
      </main>
    </div>
  );
}
