import { Link, createFileRoute } from "@tanstack/react-router";

import { fetchForms } from "@/lib/forms";

export const Route = createFileRoute("/_auth/forms/")({
  loader: fetchForms,
  component: FormsPage,
});

function FormsPage() {
  const { me } = Route.useRouteContext();
  const forms = Route.useLoaderData();

  return (
    <div className="container mx-auto max-w-3xl px-4 py-6">
      <h1 className="text-2xl font-bold">{me.workspace.name}</h1>
      {forms.length === 0 ? (
        <p className="mt-8 text-center text-muted-foreground">
          No forms yet. Ask your AI to create one.
        </p>
      ) : (
        <ul className="mt-6 divide-y rounded-lg border">
          {forms.map((form) => (
            <li key={form.id}>
              <Link
                to="/forms/$id/preview"
                params={{ id: form.id }}
                className="flex items-baseline justify-between gap-4 px-4 py-3 hover:bg-muted"
              >
                <span className="font-medium">{form.title}</span>
                <span className="text-sm text-muted-foreground">
                  Updated {new Date(form.updatedAt).toLocaleString()}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
