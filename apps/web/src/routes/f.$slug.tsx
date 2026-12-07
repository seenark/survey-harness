import type { Answers } from "@survey-harness/engine";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { EndingCard, FormRenderer, WelcomeCard, themeStyle } from "@/components/form-renderer";
import { PublicNotFoundError, fetchPublicForm, submitPublicResponse } from "@/lib/public-api";

export const Route = createFileRoute("/f/$slug")({
  // The public API is same-origin; fetch it from the browser rather than during SSR.
  ssr: false,
  loader: ({ params }) => fetchPublicForm(params.slug),
  errorComponent: ({ error }) => (
    <div className="mx-auto max-w-xl px-4 py-16 text-center">
      <p>
        {error instanceof PublicNotFoundError
          ? "This form is not available."
          : "Could not load the form. Please try again later."}
      </p>
    </div>
  ),
  component: PublicFormPage,
});

type Stage = "welcome" | "form" | "done";

function PublicFormPage() {
  const { slug } = Route.useParams();
  const { versionNumber, document: form } = Route.useLoaderData();
  const [stage, setStage] = useState<Stage>(form.welcome ? "welcome" : "form");
  const [answers, setAnswers] = useState<Answers>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function submit() {
    setSubmitting(true);
    setFailure(null);
    try {
      const outcome = await submitPublicResponse(slug, versionNumber, answers);
      if (outcome.ok) {
        setErrors({});
        setStage("done");
      } else {
        setErrors(outcome.errors);
        if (outcome.message) setFailure(outcome.message);
      }
    } catch {
      setFailure("Could not submit. Please check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 overflow-auto" style={themeStyle(form)}>
      <main className="mx-auto w-full max-w-xl px-4 py-8 sm:py-12">
        {stage === "welcome" ? (
          <WelcomeCard form={form} onStart={() => setStage("form")} />
        ) : stage === "done" ? (
          <EndingCard form={form} />
        ) : (
          <>
            <h1 className="mb-6 text-2xl font-bold">{form.title}</h1>
            <FormRenderer
              form={form}
              answers={answers}
              onChange={(next) => {
                setAnswers(next);
                setErrors({});
              }}
              errors={errors}
              onSubmit={submit}
              submitting={submitting}
            />
            {failure ? (
              <p role="alert" className="mt-4 text-sm" style={{ color: "#dc2626" }}>
                {failure}
              </p>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}
