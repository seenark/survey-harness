import { Button } from "@survey-harness/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@survey-harness/ui/components/empty";
import { Link, createFileRoute } from "@tanstack/react-router";
import { FileTextIcon, MessagesSquareIcon } from "lucide-react";

import { fetchForms } from "@/lib/forms";
import { formatWhen } from "@/lib/format";

export const Route = createFileRoute("/_auth/forms/")({
  loader: fetchForms,
  component: FormsPage,
});

function FormsPage() {
  const { me } = Route.useRouteContext();
  const forms = Route.useLoaderData();

  return (
    <div className="container mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">{me.workspace.name}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Forms your AI client has built in this workspace.
      </p>
      {forms.length === 0 ? (
        <Empty className="mt-8 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileTextIcon />
            </EmptyMedia>
            <EmptyTitle>No forms yet</EmptyTitle>
            <EmptyDescription>
              Ask your AI client to create one. Not connected yet? Copy the MCP URL from the welcome
              page.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm" render={<Link to="/" />}>
              Show MCP URL
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <ul className="mt-6 divide-y overflow-hidden rounded-lg border bg-card">
          {forms.map((form) => (
            <li
              key={form.id}
              className="flex items-center gap-2 transition-colors hover:bg-muted/60"
            >
              <Link
                to="/forms/$id/preview"
                params={{ id: form.id }}
                className="flex min-w-0 flex-1 flex-col gap-0.5 px-4 py-3 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
              >
                <span className="truncate font-medium">{form.title}</span>
                <span className="text-sm text-muted-foreground">
                  Updated{" "}
                  <time dateTime={form.updatedAt} title={new Date(form.updatedAt).toLocaleString()}>
                    {formatWhen(form.updatedAt)}
                  </time>
                </span>
              </Link>
              <Button
                variant="outline"
                size="sm"
                className="mr-4 shrink-0"
                render={<Link to="/forms/$id/responses" params={{ id: form.id }} />}
              >
                <MessagesSquareIcon />
                Responses
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
