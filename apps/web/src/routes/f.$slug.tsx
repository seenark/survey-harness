import type { Answers, Form } from "@survey-harness/engine";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { EndingCard, FormRenderer, WelcomeCard, themeStyle } from "@/components/form-renderer";
import type { FileMeta } from "@/components/form-renderer/file-field";
import {
  PartialExpiredError,
  PartialNotFoundError,
  PublicNotFoundError,
  createPartial,
  deletePartialFile,
  fetchPartial,
  forkPartial,
  fetchPublicForm,
  savePartial,
  submitPartial,
  uploadPartialFile,
  type PublicForm,
} from "@/lib/public-api";

export const Route = createFileRoute("/f/$slug")({
  // The public API is same-origin; fetch it from the browser rather than during SSR.
  ssr: false,
  loader: ({ params }) => fetchPublicForm(params.slug),
  errorComponent: ({ error }) => {
    const notFound = error instanceof PublicNotFoundError;
    return (
      <Notice
        title={notFound ? "This form is not available" : "Could not load the form"}
        body={
          notFound
            ? "It may have been closed or unpublished, or the link may be wrong. Check the link or ask the person who sent it."
            : "Please check your connection and try again in a moment."
        }
        action={
          notFound ? null : (
            <button type="button" onClick={() => window.location.reload()} className={quietButton}>
              Reload page
            </button>
          )
        }
      />
    );
  },
  component: PublicFormPage,
});

type Stage = "welcome" | "form" | "done";
type SaveState = "idle" | "saving" | "saved" | "error";

const SAVE_DELAY_MS = 800;
const tokenKey = (slug: string) => `sh:partial:${slug}`;

const quietButton =
  "inline-flex min-h-11 items-center justify-center rounded-[var(--sh-radius)] border border-[color:var(--sh-border)] px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--sh-brand)]";

function PoweredBy() {
  return (
    <p className="pb-8 text-center text-xs text-[color:var(--sh-muted)]">
      Powered by Survey Harness
    </p>
  );
}

/** Standalone message page (not found, load failure, expired) in the default branding. */
function Notice({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col" style={themeStyle({} as Form)}>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
        <p className="mt-3 text-base text-[color:var(--sh-muted)]">{body}</p>
        {action ? <div className="mt-6">{action}</div> : null}
      </main>
      <PoweredBy />
    </div>
  );
}

function PublicFormPage() {
  const { slug } = Route.useParams();
  const latest = Route.useLoaderData();
  const [checking, setChecking] = useState(true);
  const [expired, setExpired] = useState(false);
  const [live, setLive] = useState<PublicForm>(latest);
  const [stage, setStage] = useState<Stage>(latest.document.welcome ? "welcome" : "form");
  const [answers, setAnswers] = useState<Answers>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [resumeLink, setResumeLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [files, setFiles] = useState<FileMeta>({});

  const token = useRef<string | null>(null);
  const creating = useRef<Promise<string> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const answersRef = useRef<Answers>({});

  const forget = useCallback(() => {
    token.current = null;
    creating.current = null;
    localStorage.removeItem(tokenKey(slug));
  }, [slug]);

  const startFresh = useCallback(() => {
    forget();
    setExpired(false);
    setLive(latest);
    setAnswers({});
    answersRef.current = {};
    setFiles({});
    setErrors({});
    setResumeLink(null);
    setStage(latest.document.welcome ? "welcome" : "form");
  }, [forget, latest]);

  // Resume from ?resume=<token> or the token this browser stored; runs once on the client.
  useEffect(() => {
    const url = new URL(window.location.href);
    const fromUrl = url.searchParams.get("resume");
    const stored = localStorage.getItem(tokenKey(slug));
    const saved = fromUrl ?? stored;
    if (!saved) {
      setChecking(false);
      return;
    }
    // A token from a link this browser did not create is someone else's: continue on a copy, so the
    // link's owner cannot read or overwrite what is typed here.
    const foreign = fromUrl !== null && fromUrl !== stored;
    let cancelled = false;
    (foreign ? forkPartial(saved) : Promise.resolve(saved))
      .then(async (own) => ({ own, partial: await fetchPartial(own) }))
      .then(({ own, partial }) => {
        if (cancelled) return;
        token.current = own;
        localStorage.setItem(tokenKey(slug), own);
        setLive({ versionNumber: partial.versionNumber, document: partial.document });
        setAnswers(partial.answers);
        setFiles(
          Object.fromEntries(
            partial.files.map((f) => [f.fileId, { filename: f.filename, size: f.size }]),
          ),
        );
        answersRef.current = partial.answers;
        setStage(
          Object.keys(partial.answers).length > 0 || !partial.document.welcome ? "form" : "welcome",
        );
      })
      .catch((error) => {
        if (cancelled) return;
        forget();
        if (error instanceof PartialExpiredError) setExpired(true);
      })
      .finally(() => {
        if (cancelled) return;
        if (fromUrl) {
          url.searchParams.delete("resume");
          window.history.replaceState(null, "", url);
        }
        setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, forget]);

  /** The partial is created on the first answer; the Version it pins replaces what is on screen. */
  const ensureToken = useCallback(async (): Promise<string> => {
    if (token.current) return token.current;
    creating.current ??= createPartial(slug)
      .then((started) => {
        token.current = started.token;
        localStorage.setItem(tokenKey(slug), started.token);
        setLive({ versionNumber: started.versionNumber, document: started.document });
        return started.token;
      })
      .catch((error) => {
        creating.current = null;
        throw error;
      });
    return creating.current;
  }, [slug]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current ?? undefined);
    timer.current = null;
    setSaveState("saving");
    try {
      await savePartial(await ensureToken(), answersRef.current);
      setSaveState("saved");
    } catch (error) {
      setSaveState("error");
      if (error instanceof PartialExpiredError || error instanceof PartialNotFoundError) {
        forget();
        setExpired(true);
      }
      throw error;
    }
  }, [ensureToken, forget]);

  useEffect(
    () => () => {
      clearTimeout(timer.current ?? undefined);
    },
    [],
  );

  function onChange(next: Answers) {
    setAnswers(next);
    answersRef.current = next;
    setErrors({});
    setSaveState("idle");
    clearTimeout(timer.current ?? undefined);
    timer.current = setTimeout(() => void flush().catch(() => {}), SAVE_DELAY_MS);
  }

  async function uploadFile(questionId: string, file: File) {
    try {
      const res = await uploadPartialFile(await ensureToken(), questionId, file);
      setFiles((prev) => ({ ...prev, [res.fileId]: { filename: res.filename, size: file.size } }));
      return res;
    } catch (error) {
      if (error instanceof PartialExpiredError) {
        forget();
        setExpired(true);
      }
      throw error;
    }
  }

  async function removeFile(_questionId: string, fileId: string) {
    try {
      await deletePartialFile(await ensureToken(), fileId);
    } catch (error) {
      if (error instanceof PartialExpiredError) {
        forget();
        setExpired(true);
      }
      throw error;
    }
    setFiles((prev) => {
      const { [fileId]: _gone, ...rest } = prev;
      return rest;
    });
  }

  async function showResumeLink() {
    try {
      await flush();
      setResumeLink(`${window.location.origin}/f/${slug}?resume=${await ensureToken()}`);
      setCopied(false);
    } catch {
      setFailure("Could not save your answers. Please check your connection and try again.");
    }
  }

  async function copyLink() {
    if (!resumeLink) return;
    await navigator.clipboard.writeText(resumeLink);
    setCopied(true);
  }

  async function submit() {
    setSubmitting(true);
    setFailure(null);
    try {
      await flush();
      const outcome = await submitPartial(await ensureToken());
      if (outcome.ok) {
        forget();
        setErrors({});
        setResumeLink(null);
        setStage("done");
      } else {
        setErrors(outcome.errors);
        if (outcome.message) setFailure(outcome.message);
      }
    } catch (error) {
      if (error instanceof PartialExpiredError) {
        forget();
        setExpired(true);
      } else {
        setFailure("Could not submit. Please check your connection and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  const form = live.document;

  if (checking) return null;

  if (expired) {
    return (
      <Notice
        title="Your saved answers expired"
        body="Saved answers are kept for 30 days. Please start again."
        action={
          <button
            type="button"
            onClick={startFresh}
            className="inline-flex min-h-12 items-center justify-center rounded-[var(--sh-radius)] bg-[var(--sh-brand)] px-6 text-base font-medium text-[color:var(--sh-on-brand)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--sh-brand)] focus-visible:ring-offset-2"
          >
            Start again
          </button>
        }
      />
    );
  }

  return (
    <div className="flex min-h-svh flex-col" style={themeStyle(form)}>
      <div className="flex-1">
        {stage === "welcome" ? (
          <WelcomeCard form={form} onStart={() => setStage("form")} />
        ) : stage === "done" ? (
          <EndingCard form={form} />
        ) : (
          <>
            <FormRenderer
              form={form}
              answers={answers}
              onChange={onChange}
              errors={errors}
              onSubmit={submit}
              submitting={submitting}
              uploadFile={uploadFile}
              files={files}
              removeFile={removeFile}
            />
            <div className="mx-auto w-full max-w-2xl px-4 pb-12 @md:px-6">
              {failure ? (
                <p role="alert" className="mb-4 text-sm text-[color:var(--sh-error)]">
                  {failure}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-4">
                <button type="button" onClick={() => void showResumeLink()} className={quietButton}>
                  Continue later
                </button>
                <span
                  role="status"
                  aria-live="polite"
                  className="text-sm text-[color:var(--sh-muted)]"
                >
                  {saveState === "saving"
                    ? "Saving…"
                    : saveState === "saved"
                      ? "Saved"
                      : saveState === "error"
                        ? "Could not save"
                        : ""}
                </span>
              </div>
              {resumeLink ? (
                <div className="mt-4 space-y-2">
                  <p className="text-sm text-[color:var(--sh-muted)]">
                    Your answers are saved for 30 days. Open this link to pick up where you left
                    off. Anyone with the link can see your answers, so keep it private.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <input
                      readOnly
                      value={resumeLink}
                      aria-label="Link to continue later"
                      onFocus={(e) => e.currentTarget.select()}
                      className="min-h-11 min-w-0 flex-1 rounded-[var(--sh-radius)] border border-[color:var(--sh-border)] bg-transparent px-3 text-sm"
                    />
                    <button type="button" onClick={() => void copyLink()} className={quietButton}>
                      {copied ? "Copied" : "Copy link"}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </>
        )}
      </div>
      <PoweredBy />
    </div>
  );
}
