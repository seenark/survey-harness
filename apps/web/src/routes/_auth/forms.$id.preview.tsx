import type { Question } from "@survey-harness/engine";
import { Link, createFileRoute } from "@tanstack/react-router";

import { NotFoundError, fetchForm } from "@/lib/forms";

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

function ConditionText({ label, source }: { label: string; source: string | undefined }) {
  if (!source) return null;
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      {label} <code className="rounded bg-muted px-1 py-0.5 font-mono">{source}</code>
    </p>
  );
}

function QuestionView({ question, depth }: { question: Question; depth: number }) {
  return (
    <div className={depth > 0 ? "mt-3 ml-6 border-l-2 pl-4" : "mt-4"}>
      <div className="rounded-lg border p-4">
        <div className="flex items-baseline justify-between gap-3">
          <p className="font-medium">
            {question.title}
            {question.required ? <span className="text-destructive"> *</span> : null}
          </p>
          <span className="font-mono text-xs text-muted-foreground">
            {question.id} · {question.type}
          </span>
        </div>
        {question.description ? (
          <p className="mt-1 text-sm text-muted-foreground">{question.description}</p>
        ) : null}
        {question.type === "single_choice" ? (
          <ul className="mt-2 space-y-1 text-sm">
            {question.options.map((option) => (
              <li key={option.value}>
                <span className="mr-2 inline-block size-3 rounded-full border align-middle" />
                {option.label}
                <span className="ml-2 font-mono text-xs text-muted-foreground">{option.value}</span>
                <ConditionText label="shown when" source={option.show_if} />
              </li>
            ))}
          </ul>
        ) : null}
        <ConditionText label="shown when" source={question.show_if} />
        <ConditionText label="required when" source={question.required_if} />
      </div>
      {question.children?.map((child) => (
        <QuestionView key={child.id} question={child} depth={depth + 1} />
      ))}
    </div>
  );
}

function PreviewPage() {
  const form = Route.useLoaderData();

  return (
    <div className="container mx-auto max-w-3xl px-4 py-6">
      <Link to="/forms" className="text-sm text-muted-foreground underline">
        All forms
      </Link>
      <h1 className="mt-2 text-2xl font-bold">{form.document.title}</h1>
      {form.document.sections.map((section) => (
        <section key={section.id} className="mt-8">
          <h2 className="text-lg font-semibold">{section.title}</h2>
          {section.questions.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">No questions yet.</p>
          ) : (
            section.questions.map((q) => <QuestionView key={q.id} question={q} depth={0} />)
          )}
        </section>
      ))}
    </div>
  );
}
