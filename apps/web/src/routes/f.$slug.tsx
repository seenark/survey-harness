import { prefillFromMember, prefillFromParams, type Answers, type Form } from "@coforms/engine";
import { createFileRoute } from "@tanstack/react-router";
import { AnimatePresence, motion, useDragControls, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { EndingCard, FormRenderer, WelcomeCard, themeStyle } from "@/components/form-renderer";
import type { FileMeta } from "@/components/form-renderer/file-field";
import { strings, type FieldError } from "@/components/form-renderer/strings";
import { authClient } from "@/lib/auth-client";
import { fetchMe, type Me } from "@/lib/me";
import {
  claimResponse,
  forgetClaim,
  resumeMemberPartial,
  storeClaim,
  storedClaim,
} from "@/lib/member-api";
import {
  forgetPartial,
  openForm,
  partialFollower,
  rememberMember,
  rememberPartial,
} from "@/lib/open-form";
import {
  AnswersTooLargeError,
  PartialExpiredError,
  PartialNotFoundError,
  PublicNotFoundError,
  createPartial,
  deletePartialFile,
  discardPartial,
  fetchPartial,
  forkPartial,
  fetchPublicForm,
  savePartial,
  submitPartial,
  uploadPartialFile,
  type PartialFile,
  type PublicForm,
} from "@/lib/public-api";
import { createSaveQueue, safeStorage, type SaveStatus } from "@/lib/save-queue";

export const Route = createFileRoute("/f/$slug")({
  // The public API is same-origin; fetch it from the browser rather than during SSR.
  ssr: false,
  loader: ({ params }) => fetchPublicForm(params.slug),
  errorComponent: ({ error }) => {
    const notFound = error instanceof PublicNotFoundError;
    return (
      <Notice
        title={notFound ? "ไม่พบแบบฟอร์มนี้" : "โหลดแบบฟอร์มไม่สำเร็จ"}
        body={
          notFound
            ? "แบบฟอร์มอาจถูกปิดรับคำตอบหรือยกเลิกการเผยแพร่ หรือลิงก์อาจไม่ถูกต้อง โปรดตรวจสอบลิงก์หรือสอบถามผู้ที่ส่งให้คุณ"
            : "โปรดตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้ง"
        }
        action={
          notFound ? null : (
            <button type="button" onClick={() => window.location.reload()} className={quietButton}>
              โหลดหน้านี้ใหม่
            </button>
          )
        }
      />
    );
  },
  component: PublicFormPage,
});

type Stage = "welcome" | "form" | "done";
/** The ending card's offer to keep a copy: open, taken (the Response is the Member's) or turned down. */
type CopyOffer = "offer" | "kept" | "dismissed";
/** The notice about a newer Version: closed, open, or asking to confirm starting over. */
type VersionPrompt = null | "notice" | "confirm";
/** Whether the Form is on screen, and if not, why. */
type Phase = "opening" | "ready" | "failed" | "expired" | "missing";

/** A new partial starts from the Member's profile and the link's prefilled answers; the link wins. */
function freshAnswers(form: Form, me: Me | null, params: URLSearchParams): Answers {
  return {
    ...(me ? prefillFromMember(form, me.user) : {}),
    ...prefillFromParams(form, Object.fromEntries(params)),
  };
}

const storage = safeStorage(() => localStorage);
const network = { fetchMe, resumeMemberPartial, fetchPartial, forkPartial };
const fileMeta = (files: PartialFile[]): FileMeta =>
  Object.fromEntries(files.map((f) => [f.fileId, { filename: f.filename, size: f.size }]));

const quietButton =
  "inline-flex min-h-11 items-center justify-center rounded-[var(--co-radius)] border border-[color:var(--co-border)] px-4 text-base font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--co-brand)]";

const primaryButton =
  "inline-flex min-h-11 items-center justify-center rounded-[var(--co-radius)] bg-[var(--co-brand)] px-4 text-base font-medium text-[color:var(--co-on-brand)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--co-brand)] focus-visible:ring-offset-2 disabled:opacity-60";

function KeepCopy({
  slug,
  state,
  onDismiss,
}: {
  slug: string;
  state: CopyOffer;
  onDismiss: () => void;
}) {
  if (state === "dismissed") return null;
  if (state === "kept") {
    return (
      <p role="status" className="mt-8 text-lg">
        เก็บสำเนาแล้ว ดูได้ที่{" "}
        <a href="/me/responses" className="font-medium underline underline-offset-4">
          คำตอบของฉัน
        </a>
      </p>
    );
  }
  return (
    <section aria-labelledby="keep-copy" className="mt-10 max-w-prose space-y-3">
      <h2 id="keep-copy" className="text-xl font-medium">
        เก็บสำเนาคำตอบนี้ไว้ดูภายหลัง
      </h2>
      <p className="text-base text-[color:var(--co-muted)]">ผู้สร้างฟอร์มจะไม่รู้ว่าคุณคือใคร</p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() =>
            void authClient.signIn.social({
              provider: "google",
              callbackURL: `/f/${slug}?keep=1`,
            })
          }
          className="inline-flex min-h-12 items-center justify-center rounded-[var(--co-radius)] bg-[var(--co-brand)] px-6 text-lg font-medium text-[color:var(--co-on-brand)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--co-brand)] focus-visible:ring-offset-2"
        >
          เข้าสู่ระบบด้วย Google
        </button>
        <button type="button" onClick={onDismiss} className={quietButton}>
          ไม่เป็นไร
        </button>
      </div>
    </section>
  );
}

function PoweredBy() {
  return (
    <p className="pb-8 text-center text-xs text-[color:var(--co-muted)]">ขับเคลื่อนโดย coforms</p>
  );
}

/** Bottom sheet: backdrop tap, Escape, or dragging the handle down dismisses it. */
function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const reduce = useReducedMotion();
  const controls = useDragControls();
  const panel = useRef<HTMLDivElement>(null);
  const transition = reduce
    ? { duration: 0 }
    : { type: "spring" as const, duration: 0.4, bounce: 0 };

  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-30 flex items-end justify-center">
          <motion.div
            aria-hidden
            className="absolute inset-0 bg-black/40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={reduce ? { duration: 0 } : { duration: 0.2 }}
            onClick={onClose}
          />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            tabIndex={-1}
            className="relative w-full max-w-xl rounded-t-3xl bg-[var(--co-bg)] px-5 pb-8 shadow-2xl focus-visible:outline-none"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={transition}
            drag="y"
            dragListener={false}
            dragControls={controls}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 100 || info.velocity.y > 500) onClose();
            }}
          >
            <div
              className="flex h-11 cursor-grab touch-none items-center justify-center"
              onPointerDown={(e) => controls.start(e)}
            >
              <span aria-hidden className="h-1 w-10 rounded-full bg-[var(--co-border)]" />
            </div>
            <h2 className="text-2xl font-semibold">{title}</h2>
            {children}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}

/** Standalone message page (not found, load failure, expired) in the default branding. */
function Notice({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col" style={themeStyle({} as Form)}>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-4 py-16 text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-balance">{title}</h1>
        {body ? (
          <p className="mt-4 max-w-prose text-lg text-[color:var(--co-muted)]">{body}</p>
        ) : null}
        {action ? <div className="mt-8">{action}</div> : null}
      </main>
      <PoweredBy />
    </div>
  );
}

function PublicFormPage() {
  const { slug } = Route.useParams();
  const latest = Route.useLoaderData();
  const [phase, setPhase] = useState<Phase>("opening");
  const [attempt, setAttempt] = useState(0);
  const [brokenLink, setBrokenLink] = useState(false);
  const [live, setLive] = useState<PublicForm>(latest);
  const [stage, setStage] = useState<Stage>(latest.document.welcome ? "welcome" : "form");
  const [answers, setAnswers] = useState<Answers>({});
  const [errors, setErrors] = useState<Record<string, FieldError>>({});
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveStatus>("idle");
  const [resumeLink, setResumeLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const laterButton = useRef<HTMLButtonElement>(null);
  const [files, setFiles] = useState<FileMeta>({});
  const [initialSectionId, setInitialSectionId] = useState<string | undefined>();
  const [copyOffer, setCopyOffer] = useState<CopyOffer>("dismissed");
  const member = useRef<Me | null>(null);
  const [versionPrompt, setVersionPrompt] = useState<VersionPrompt>(null);
  const [discardError, setDiscardError] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [startKey, setStartKey] = useState(0);

  const token = useRef<string | null>(null);
  const creating = useRef<Promise<string> | null>(null);
  /** The document on screen, readable by a save before React has rendered it. */
  const shown = useRef<Form>(latest.document);

  const show = useCallback((next: PublicForm) => {
    shown.current = next.document;
    setLive(next);
  }, []);

  const [onPartial] = useState(() =>
    partialFollower({
      slug,
      network,
      current: () => token.current,
      member: () => member.current,
      // The renderer stays mounted, so the respondent keeps their page and focus.
      moved: (from, to, partial) => {
        token.current = to;
        rememberPartial(storage, slug, to, member.current);
        show({ versionNumber: partial.versionNumber, document: partial.document });
        setAnswers(saver.bind(to, partial.answers, from));
        setFiles(fileMeta(partial.files));
      },
    }),
  );

  const [saver] = useState(() =>
    createSaveQueue({
      slug,
      storage,
      send: async (_answers, sectionId) => {
        await onPartial(await ensureToken(), (own) => {
          // A Section kept from before the Partial response pinned its Version may not exist in it.
          const known = shown.current.sections.some((s) => s.id === sectionId);
          // Read late: a first save or a resume may have merged in another device's answers.
          return savePartial(own, saver.current(), known ? sectionId : undefined);
        });
      },
      failed: (error) => {
        if (error instanceof AnswersTooLargeError) return "too_large";
        if (error instanceof PublicNotFoundError) return "refused";
        if (error instanceof PartialExpiredError || error instanceof PartialNotFoundError) {
          expire(error);
          return "gone";
        }
        return "retry";
      },
      onStatus: setSaveState,
    }),
  );

  const forget = useCallback(() => {
    token.current = null;
    creating.current = null;
    forgetPartial(storage, slug);
  }, [slug]);

  /** The Partial response stopped existing; only an expired one takes its unsaved changes along. */
  const expire = useCallback(
    (error: unknown) => {
      forget();
      const expired = error instanceof PartialExpiredError;
      if (expired) saver.clear();
      setPhase(expired ? "expired" : "missing");
    },
    [forget, saver],
  );

  /** Opens the latest Version as for someone who has not started. */
  const startFresh = useCallback(() => {
    forget();
    saver.clear();
    setPhase("ready");
    show(latest);
    const prefilled = freshAnswers(
      latest.document,
      member.current,
      new URL(window.location.href).searchParams,
    );
    setAnswers(saver.open(null, prefilled).answers);
    setFiles({});
    setErrors({});
    setResumeLink(null);
    setInitialSectionId(undefined);
    setStartKey((k) => k + 1);
    setVersionPrompt(null);
    setStage(latest.document.welcome ? "welcome" : "form");
  }, [forget, latest, saver, show]);

  // Opens the Form once on the client, and again on "try again".
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const url = new URL(window.location.href);

      // Back from "keep a copy" sign-in: link the Response just sent, then show the ending again.
      if (url.searchParams.has("keep") && (await fetchMe().catch(() => null))) {
        if (cancelled) return;
        url.searchParams.delete("keep");
        window.history.replaceState(null, "", url);
        const claim = storedClaim(slug);
        const kept = claim ? await claimResponse(claim.token).catch(() => false) : false;
        if (cancelled) return;
        if (claim && kept) forgetClaim(slug);
        setCopyOffer(kept ? "kept" : "dismissed");
        setStage("done");
        setPhase("ready");
        return;
      }

      const link = url.searchParams.get("resume");
      const opening = await openForm({ slug, link, storage, network });
      if (cancelled) return;
      if (opening.kind === "failed") {
        setPhase("failed");
        return;
      }
      // The link stays in the address until opening worked, so that trying again still has it.
      if (link !== null) {
        url.searchParams.delete("resume");
        window.history.replaceState(null, "", url);
      }
      member.current = opening.me;
      setBrokenLink(opening.brokenLink);
      if (opening.kind === "gone") {
        if (opening.reason === "expired") saver.clear(opening.token);
        setPhase(opening.reason);
        return;
      }
      if (opening.kind === "fresh") {
        const opened = saver.open(
          null,
          freshAnswers(latest.document, opening.me, url.searchParams),
        );
        setAnswers(opened.answers);
        if (opened.restored) {
          setInitialSectionId(opened.sectionId);
          setStage("form");
        }
        setPhase("ready");
        return;
      }
      const { partial } = opening;
      token.current = opening.token;
      rememberPartial(storage, slug, opening.token, opening.me);
      show({ versionNumber: partial.versionNumber, document: partial.document });
      if (opening.carryFrom !== undefined) {
        saver.bind(opening.token, partial.answers, opening.carryFrom);
      }
      const opened = saver.open(opening.token, partial.answers, partial.sectionId ?? undefined);
      setAnswers(opened.answers);
      setFiles(fileMeta(partial.files));
      setInitialSectionId(opened.sectionId);
      setStage(
        Object.keys(opened.answers).length > 0 || !partial.document.welcome ? "form" : "welcome",
      );
      if (partial.newerVersionNumber !== null) setVersionPrompt("notice");
      setPhase("ready");
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, attempt, saver, show]);

  /** The partial is created on the first answer; the Version it pins replaces what is on screen. */
  const ensureToken = useCallback(async (): Promise<string> => {
    if (token.current) return token.current;
    creating.current ??= createPartial(slug)
      .then((started) => {
        token.current = started.token;
        rememberPartial(storage, slug, started.token, member.current);
        show(started);
        // A Member may have a Partial response already: merge with it, never save over it.
        setAnswers(saver.bind(started.token, { ...saver.current(), ...started.answers }));
        if (Object.keys(started.answers).length > 0) {
          // Only names the files already attached; the answers do not wait for it.
          void fetchPartial(started.token)
            .then((p) => setFiles((prev) => ({ ...fileMeta(p.files), ...prev })))
            .catch(() => {});
        }
        return started.token;
      })
      .catch((error) => {
        creating.current = null;
        throw error;
      });
    return creating.current;
  }, [slug, saver, show]);

  // The local copy is what keeps a closing tab safe; these only shorten the wait.
  useEffect(() => {
    const saveNow = () => saver.now();
    const onHidden = () => {
      if (document.visibilityState === "hidden") saver.now();
    };
    window.addEventListener("online", saveNow);
    window.addEventListener("pagehide", saveNow);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("online", saveNow);
      window.removeEventListener("pagehide", saveNow);
      document.removeEventListener("visibilitychange", onHidden);
      saver.stop();
    };
  }, [saver]);

  function onChange(next: Answers) {
    // Changes made before the first save are kept under no token: note whose they are.
    if (!token.current) rememberMember(storage, slug, member.current);
    setAnswers(next);
    saver.change(next);
  }

  function expireIfGone(error: unknown) {
    if (error instanceof PartialExpiredError || error instanceof PartialNotFoundError) {
      expire(error);
    }
  }

  async function uploadFile(questionId: string, file: File) {
    try {
      const res = await onPartial(await ensureToken(), (own) =>
        uploadPartialFile(own, questionId, file),
      );
      setFiles((prev) => ({ ...prev, [res.fileId]: { filename: res.filename, size: file.size } }));
      return res;
    } catch (error) {
      expireIfGone(error);
      throw error;
    }
  }

  async function removeFile(_questionId: string, fileId: string) {
    try {
      await onPartial(await ensureToken(), (own) => deletePartialFile(own, fileId));
    } catch (error) {
      expireIfGone(error);
      throw error;
    }
    setFiles((prev) => {
      const { [fileId]: _gone, ...rest } = prev;
      return rest;
    });
  }

  const closeSheet = useCallback(() => {
    setSheetOpen(false);
    laterButton.current?.focus();
  }, []);

  const closeVersionPrompt = useCallback(() => {
    setVersionPrompt((prompt) => (prompt === "confirm" ? "notice" : null));
    setDiscardError(false);
  }, []);

  async function startOver() {
    const own = token.current;
    setDiscarding(true);
    setDiscardError(false);
    // A save landing after the discard would read as expired answers.
    saver.hold();
    try {
      if (own) {
        await onPartial(own, discardPartial).catch((error) => {
          if (!(error instanceof PartialNotFoundError || error instanceof PartialExpiredError)) {
            throw error;
          }
        });
      }
      startFresh();
    } catch {
      setDiscardError(true);
    } finally {
      saver.release();
      setDiscarding(false);
    }
  }

  async function showResumeLink() {
    setSheetOpen(true);
    setSheetError(null);
    setResumeLink(null);
    try {
      await saver.flush();
      setResumeLink(`${window.location.origin}/f/${slug}?resume=${await ensureToken()}`);
      setCopied(false);
    } catch (error) {
      setSheetError(
        error instanceof AnswersTooLargeError
          ? strings(live.document).answersTooLarge
          : "บันทึกคำตอบไม่สำเร็จ โปรดตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้ง",
      );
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
      await saver.flush();
      // Answers changed while submitting must not reach, or recreate, the submitted token.
      saver.hold();
      const outcome = await onPartial(await ensureToken(), submitPartial);
      if (outcome.ok) {
        // A signed-in Member's Response is linked already; anyone else may keep a copy later.
        if (member.current) setCopyOffer("kept");
        else {
          try {
            storeClaim(slug, outcome.claimToken, outcome.claimExpiresAt);
            setCopyOffer("offer");
          } catch {
            // Without local storage there is no claim to come back to after signing in.
          }
        }
        forget();
        saver.clear();
        setErrors({});
        setResumeLink(null);
        setStage("done");
      } else {
        setErrors(outcome.errors);
        if (outcome.message) setFailure(outcome.message);
      }
    } catch (error) {
      if (error instanceof PartialExpiredError || error instanceof PartialNotFoundError) {
        expire(error);
      } else {
        setFailure(
          error instanceof AnswersTooLargeError
            ? strings(live.document).answersTooLarge
            : "ส่งคำตอบไม่สำเร็จ โปรดตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้ง",
        );
      }
    } finally {
      saver.release();
      setSubmitting(false);
    }
  }

  const form = live.document;
  const t = strings(form);

  if (phase === "opening") return null;

  if (phase === "failed") {
    return (
      <Notice
        title={t.loadFailed}
        action={
          <button
            type="button"
            onClick={() => {
              setPhase("opening");
              setAttempt((n) => n + 1);
            }}
            className={primaryButton}
          >
            {t.retry}
          </button>
        }
      />
    );
  }

  if (phase === "expired" || phase === "missing") {
    return (
      <Notice
        title={phase === "expired" ? t.answersExpired : t.answersGone}
        body={phase === "expired" ? t.expiryRule : undefined}
        action={
          <button
            type="button"
            onClick={startFresh}
            className="inline-flex min-h-12 items-center justify-center rounded-[var(--co-radius)] bg-[var(--co-brand)] px-6 text-lg font-medium text-[color:var(--co-on-brand)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--co-brand)] focus-visible:ring-offset-2"
          >
            {t.startAgain}
          </button>
        }
      />
    );
  }

  return (
    <div className="flex min-h-svh flex-col" style={themeStyle(form)}>
      <div className="flex-1">
        {brokenLink && stage !== "done" ? (
          <p
            role="alert"
            className="mx-auto w-full max-w-2xl px-5 pt-6 text-base text-[color:var(--co-error)] @md:px-8"
          >
            {t.brokenLink}
          </p>
        ) : null}
        {stage === "welcome" ? (
          <WelcomeCard form={form} onStart={() => setStage("form")} />
        ) : stage === "done" ? (
          <EndingCard form={form}>
            <KeepCopy slug={slug} state={copyOffer} onDismiss={() => setCopyOffer("dismissed")} />
          </EndingCard>
        ) : (
          <>
            <FormRenderer
              key={startKey}
              form={form}
              answers={answers}
              onChange={onChange}
              errors={errors}
              onSubmit={submit}
              submitting={submitting}
              uploadFile={uploadFile}
              files={files}
              removeFile={removeFile}
              defaultPage={initialSectionId}
              onPageChange={saver.move}
            />
            <div className="mx-auto w-full max-w-2xl px-5 pb-16 @md:px-8">
              {failure ? (
                <p role="alert" className="mb-4 text-base text-[color:var(--co-error)]">
                  {failure}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-4">
                <button
                  ref={laterButton}
                  type="button"
                  onClick={() => void showResumeLink()}
                  className={quietButton}
                >
                  ทำต่อภายหลัง
                </button>
                <span
                  role="status"
                  aria-live="polite"
                  className="text-sm text-[color:var(--co-muted)]"
                >
                  {
                    {
                      idle: "",
                      saving: t.saving,
                      saved: t.saved,
                      retrying: t.saveRetrying,
                      too_large: t.answersTooLarge,
                      failed: t.saveFailed,
                    }[saveState]
                  }
                </span>
              </div>
            </div>
            <Sheet open={sheetOpen} onClose={closeSheet} title="ทำต่อภายหลัง">
              {sheetError ? (
                <p role="alert" className="mt-3 text-base text-[color:var(--co-error)]">
                  {sheetError}
                </p>
              ) : resumeLink ? (
                <div className="mt-3 space-y-4">
                  <p className="text-base text-[color:var(--co-muted)]">
                    คำตอบของคุณถูกบันทึกไว้ 30 วัน เปิดลิงก์นี้เพื่อทำต่อจากเดิม ทุกคนที่มีลิงก์จะเห็นคำตอบของคุณได้
                    โปรดเก็บลิงก์ไว้เป็นความลับ
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <input
                      readOnly
                      value={resumeLink}
                      aria-label="ลิงก์สำหรับทำต่อภายหลัง"
                      onFocus={(e) => e.currentTarget.select()}
                      className="min-h-12 min-w-0 flex-1 rounded-[var(--co-radius)] border border-[color:var(--co-border)] bg-transparent px-3 text-base"
                    />
                    <button type="button" onClick={() => void copyLink()} className={quietButton}>
                      {copied ? "คัดลอกแล้ว" : "คัดลอกลิงก์"}
                    </button>
                  </div>
                </div>
              ) : (
                <p role="status" className="mt-3 text-base text-[color:var(--co-muted)]">
                  {t.saving}
                </p>
              )}
            </Sheet>
          </>
        )}
      </div>
      <PoweredBy />
      <Sheet open={versionPrompt !== null} onClose={closeVersionPrompt} title="ฟอร์มนี้มีเวอร์ชันใหม่">
        {versionPrompt === "confirm" ? (
          <div className="mt-3 space-y-5">
            <p className="text-base text-[color:var(--co-muted)]">
              คำตอบและไฟล์ที่กรอกไว้จะถูกลบ และกู้คืนไม่ได้
            </p>
            {discardError ? (
              <p role="alert" className="text-base text-[color:var(--co-error)]">
                ลบคำตอบไม่สำเร็จ โปรดตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้ง
              </p>
            ) : null}
            <div className="flex flex-col gap-3 sm:flex-row-reverse">
              <button
                type="button"
                disabled={discarding}
                onClick={() => void startOver()}
                className={primaryButton}
              >
                ลบและเริ่มใหม่
              </button>
              <button
                type="button"
                disabled={discarding}
                onClick={closeVersionPrompt}
                className={quietButton}
              >
                ยกเลิก
              </button>
            </div>
          </div>
        ) : versionPrompt === "notice" ? (
          <div className="mt-3 space-y-5">
            <p className="text-base text-[color:var(--co-muted)]">
              คำตอบที่กรอกไว้เป็นของเวอร์ชันเดิม คุณตอบต่อในเวอร์ชันเดิมได้ หรือเริ่มตอบใหม่ในเวอร์ชันใหม่
            </p>
            <div className="flex flex-col gap-3 sm:flex-row-reverse">
              <button type="button" onClick={closeVersionPrompt} className={primaryButton}>
                ตอบต่อในเวอร์ชันเดิม
              </button>
              <button
                type="button"
                onClick={() => setVersionPrompt("confirm")}
                className={quietButton}
              >
                เริ่มใหม่ในเวอร์ชันใหม่
              </button>
            </div>
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}
