import { createFileRoute } from "@tanstack/react-router";

import { BrandingPanel } from "@/components/preview/branding-panel";

export const Route = createFileRoute("/_auth/forms/$id/settings")({ component: SettingsPage });

function SettingsPage() {
  const { id } = Route.useParams();
  return (
    <main className="mx-auto max-w-3xl px-4 py-6">
      <BrandingPanel formId={id} />
    </main>
  );
}
