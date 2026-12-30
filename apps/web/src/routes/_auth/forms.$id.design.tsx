import { createFileRoute } from "@tanstack/react-router";

import { DesignCanvas } from "@/components/canvas/design-canvas";
import { useFormLive } from "@/lib/form-live";

export const Route = createFileRoute("/_auth/forms/$id/design")({ component: DesignPage });

function DesignPage() {
  const data = useFormLive();

  return (
    <main className="mx-auto max-w-6xl px-4 pt-0 pb-6 xl:max-w-[88rem]">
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
