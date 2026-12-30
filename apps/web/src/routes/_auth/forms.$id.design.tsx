import { createFileRoute } from "@tanstack/react-router";

import { DesignCanvas } from "@/components/canvas/design-canvas";
import { useFormLive } from "@/lib/form-live";
import { FORM_WIDTH } from "@/lib/form-width";

export const Route = createFileRoute("/_auth/forms/$id/design")({ component: DesignPage });

function DesignPage() {
  const data = useFormLive();

  return (
    <main className={`${FORM_WIDTH} pb-6`}>
      <DesignCanvas
        formId={data.form.id}
        document={data.form.document}
        issues={data.status?.issues ?? []}
        highlighted={data.highlighted}
        comments={data.comments}
        status={data.status}
        onOpenReadiness={data.openReadiness}
        onCommentsChanged={data.refresh}
      />
    </main>
  );
}
