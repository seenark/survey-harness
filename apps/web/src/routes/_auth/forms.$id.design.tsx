import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { CommentsTab } from "@/components/preview/comments-tab";
import { StructureTab } from "@/components/preview/structure-tab";
import { TryMode } from "@/components/preview/try-mode";
import { usePreview } from "@/lib/preview";

export const Route = createFileRoute("/_auth/forms/$id/design")({ component: DesignPage });

function DesignPage() {
  const data = usePreview();
  const [commentTarget, setCommentTarget] = useState<string | null>(null);
  const formId = data.form.id;

  return (
    <main className="mx-auto max-w-6xl space-y-10 px-4 py-6">
      <StructureTab
        document={data.form.document}
        status={data.status}
        highlighted={data.highlighted}
        onComment={(questionId) => {
          setCommentTarget(questionId);
          document.getElementById("design-comments")?.scrollIntoView({ block: "start" });
        }}
      />
      <section aria-labelledby="design-try" className="space-y-3">
        <h2 id="design-try" className="text-sm font-medium">
          ลองกรอก
        </h2>
        <TryMode formId={formId} document={data.form.document} />
      </section>
      <section
        id="design-comments"
        aria-labelledby="design-comments-h"
        className="scroll-mt-32 space-y-3"
      >
        <h2 id="design-comments-h" className="text-sm font-medium">
          ความเห็น
        </h2>
        <CommentsTab
          formId={formId}
          document={data.form.document}
          comments={data.comments}
          targetQuestionId={commentTarget}
          onChanged={data.refresh}
        />
      </section>
    </main>
  );
}
