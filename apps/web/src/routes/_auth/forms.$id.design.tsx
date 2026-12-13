import { createFileRoute } from "@tanstack/react-router";

import { DesignCanvas } from "@/components/canvas/design-canvas";
import { CommentsTab } from "@/components/preview/comments-tab";
import { usePreview } from "@/lib/preview";

export const Route = createFileRoute("/_auth/forms/$id/design")({ component: DesignPage });

function DesignPage() {
  const data = usePreview();
  const formId = data.form.id;

  return (
    <main className="mx-auto max-w-6xl space-y-10 px-4 py-6">
      <DesignCanvas
        formId={formId}
        document={data.form.document}
        issues={data.status?.issues ?? []}
        highlighted={data.highlighted}
      />
      <section id="design-comments" aria-labelledby="design-comments-h" className="space-y-3">
        <h2 id="design-comments-h" className="text-sm font-medium">
          ความเห็น
        </h2>
        <CommentsTab
          formId={formId}
          document={data.form.document}
          comments={data.comments}
          targetQuestionId={null}
          onChanged={data.refresh}
        />
      </section>
    </main>
  );
}
