import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_auth/forms")({
  component: FormsPage,
});

function FormsPage() {
  const { me } = Route.useRouteContext();

  return (
    <div className="container mx-auto max-w-3xl px-4 py-6">
      <h1 className="text-2xl font-bold">{me.workspace.name}</h1>
      <p className="mt-8 text-center text-muted-foreground">
        No forms yet. Ask your AI to create one.
      </p>
    </div>
  );
}
