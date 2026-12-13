import { createFileRoute } from "@tanstack/react-router";

import { ActivityTab } from "@/components/preview/activity-tab";
import { RevisionsTab } from "@/components/preview/revisions-tab";
import { usePreview } from "@/lib/preview";

export const Route = createFileRoute("/_auth/forms/$id/history")({ component: HistoryPage });

function HistoryPage() {
  const data = usePreview();
  return (
    <main className="mx-auto max-w-6xl space-y-10 px-4 py-6">
      <section aria-labelledby="history-revisions" className="space-y-3">
        <h2 id="history-revisions" className="text-sm font-medium">
          การแก้ไข
        </h2>
        <RevisionsTab formId={data.form.id} revisions={data.revisions} onChanged={data.refresh} />
      </section>
      <section aria-labelledby="history-activity" className="space-y-3">
        <h2 id="history-activity" className="text-sm font-medium">
          กิจกรรม
        </h2>
        <ActivityTab entries={data.activity} />
      </section>
    </main>
  );
}
