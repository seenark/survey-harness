import {
  simulate,
  type Answers,
  type AnswerValue,
  type Form,
  type Question,
  type Simulation,
} from "@survey-harness/engine";
import * as React from "react";

import { Field, GROUP_TYPES } from "./fields";
import type { FileMeta, RemoveFile, UploadFile } from "./file-field";
import { themeStyle } from "./theme";

export { themeStyle };

export type FormRendererProps = {
  form: Form;
  answers: Answers;
  onChange: (answers: Answers) => void;
  errors?: Record<string, string>;
  onSubmit?: () => void;
  submitting?: boolean;
  submitLabel?: string;
  uploadFile?: UploadFile;
  files?: FileMeta;
  removeFile?: RemoveFile;
  device?: "mobile" | "desktop";
  /** Extra content rendered under each question (e.g. design-time notes); absent for respondents. */
  renderQuestionExtras?: (q: Question) => React.ReactNode;
  /** Extra content beside each choice option (design-time notes); absent for respondents. */
  renderOptionExtras?: (q: Question, option: { value: string; label: string }) => React.ReactNode;
};

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--sh-brand)] focus-visible:ring-offset-2";
const primaryButton = `inline-flex min-h-12 items-center justify-center rounded-[var(--sh-radius)] bg-[var(--sh-brand)] px-6 text-lg font-medium text-[color:var(--sh-on-brand)] transition-opacity hover:opacity-90 disabled:opacity-60 ${focusRing}`;

function widthClass(device: FormRendererProps["device"]): string {
  if (device === "mobile") return "max-w-[390px]";
  if (device === "desktop") return "max-w-3xl";
  return "max-w-2xl";
}

/** Themed page background plus a centred, container-query-enabled column. */
function Frame({
  form,
  device,
  top,
  children,
}: {
  form: Form;
  device?: FormRendererProps["device"];
  /** Full-width strip pinned above the column (the progress bar). */
  top?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div style={themeStyle(form)} className="min-h-full w-full">
      {top}
      <div className={`@container mx-auto w-full px-5 py-12 @md:px-8 ${widthClass(device)}`}>
        {children}
      </div>
    </div>
  );
}

function Logo({ form }: { form: Form }) {
  if (!form.logo) return null;
  return (
    <img
      src={`/api/public/logos/${form.logo.fileId}`}
      alt=""
      className="mb-6 h-12 w-auto max-w-full object-contain object-left"
    />
  );
}

/** Vertically centred intro/outro screen. */
function Screen({ form, children }: { form: Form; children: React.ReactNode }) {
  return (
    <Frame form={form}>
      <div className="flex min-h-[70svh] flex-col justify-center">
        <Logo form={form} />
        {children}
      </div>
    </Frame>
  );
}

export function WelcomeCard({ form, onStart }: { form: Form; onStart: () => void }) {
  return (
    <Screen form={form}>
      <h1 className="text-4xl font-semibold tracking-tight text-balance @md:text-5xl">
        {form.welcome?.title ?? form.title}
      </h1>
      {form.welcome?.body ? (
        <p className="mt-4 max-w-prose whitespace-pre-wrap text-lg text-[color:var(--sh-muted)]">
          {form.welcome.body}
        </p>
      ) : null}
      <button type="button" onClick={onStart} className={`${primaryButton} mt-8 self-start`}>
        {form.welcome?.buttonLabel || "เริ่มเลย"}
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          className="ml-2 size-5 fill-none stroke-current stroke-2"
        >
          <path d="M5 12h14m-6-6 6 6-6 6" />
        </svg>
      </button>
    </Screen>
  );
}

export function EndingCard({ form }: { form: Form }) {
  return (
    <Screen form={form}>
      <span
        aria-hidden
        className="mb-6 flex size-14 items-center justify-center rounded-full bg-[var(--sh-brand-soft)] text-[color:var(--sh-brand)]"
      >
        <svg viewBox="0 0 24 24" className="size-7 fill-none stroke-current stroke-[2.5]">
          <path d="m5 12 5 5L20 7" />
        </svg>
      </span>
      <h1 className="text-4xl font-semibold tracking-tight text-balance @md:text-5xl" role="status">
        {form.ending?.title ?? "ขอบคุณ"}
      </h1>
      {form.ending?.body ? (
        <p className="mt-4 max-w-prose whitespace-pre-wrap text-lg text-[color:var(--sh-muted)]">
          {form.ending.body}
        </p>
      ) : null}
    </Screen>
  );
}

/** Smoothly expands and collapses its content; hidden content is inert (unfocusable, unread). */
function Reveal({ show, children }: { show: boolean; children: React.ReactNode }) {
  return (
    <div
      inert={!show}
      aria-hidden={!show}
      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
        show ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
      }`}
    >
      <div className="-mx-1 min-h-0 overflow-hidden px-1">{children}</div>
    </div>
  );
}

type Ctx = {
  sim: Simulation;
  visible: ReadonlySet<string>;
  required: ReadonlySet<string>;
  answers: Answers;
  errors: Record<string, string>;
  uid: string;
  uploadFile: UploadFile | undefined;
  files: FileMeta | undefined;
  removeFile: RemoveFile | undefined;
  setAnswer: (id: string, value: AnswerValue | undefined) => void;
  extras: ((q: Question) => React.ReactNode) | undefined;
  optionExtras: FormRendererProps["renderOptionExtras"];
};

function QuestionNode({ q, ctx, nested = false }: { q: Question; ctx: Ctx; nested?: boolean }) {
  const id = `${ctx.uid}-${q.id}`;
  const required = ctx.required.has(q.id);
  const error = ctx.errors[q.id];
  const descId = q.description ? `${id}-desc` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [descId, errorId].filter(Boolean).join(" ") || undefined;
  const options =
    "options" in q ? q.options.filter((o) => ctx.sim.visibleOptions[q.id]?.includes(o.value)) : [];

  const title = (
    <>
      {q.title}
      {required ? (
        <>
          <span aria-hidden className="ml-0.5 text-[color:var(--sh-error)]">
            *
          </span>
          <span className="sr-only"> (จำเป็น)</span>
        </>
      ) : null}
    </>
  );
  const titleClass = "block text-xl font-medium leading-snug";
  const field = (
    <Field
      q={q}
      id={id}
      value={ctx.answers[q.id]}
      onChange={(v) => ctx.setAnswer(q.id, v)}
      options={options}
      invalid={error !== undefined}
      describedBy={describedBy}
      uploadFile={ctx.uploadFile}
      files={ctx.files}
      removeFile={ctx.removeFile}
      optionExtras={ctx.optionExtras ? (o) => ctx.optionExtras?.(q, o) : undefined}
    />
  );
  const meta = (
    <>
      {q.description ? (
        <p id={descId} className="mt-1.5 text-base text-[color:var(--sh-muted)]">
          {q.description}
        </p>
      ) : null}
    </>
  );
  const errorText = error ? (
    <p id={errorId} role="alert" className="mt-3 text-base text-[color:var(--sh-error)]">
      {error}
    </p>
  ) : null;

  return (
    <Reveal show={ctx.visible.has(q.id)}>
      <div
        data-qid={q.id}
        id={`q-${q.id}`}
        className={
          nested ? "pb-8" : "mb-10 scroll-mt-20 border-b border-[color:var(--sh-border)] pb-10"
        }
      >
        {GROUP_TYPES.includes(q.type) ? (
          <fieldset aria-describedby={describedBy} aria-invalid={error !== undefined || undefined}>
            <legend className={`${titleClass} mb-0 w-full`}>{title}</legend>
            {meta}
            <div className="mt-4">{field}</div>
            {errorText}
          </fieldset>
        ) : (
          <div>
            <label htmlFor={id} className={titleClass}>
              {title}
            </label>
            {meta}
            <div className="mt-4">{field}</div>
            {errorText}
          </div>
        )}
        {ctx.extras?.(q)}
        {q.children && q.children.length > 0 ? (
          <div className="mt-8 ml-1 border-l border-[color:var(--sh-border)] pl-5 @md:ml-3 @md:pl-8">
            {q.children.map((child) => (
              <QuestionNode key={child.id} q={child} ctx={ctx} nested />
            ))}
          </div>
        ) : null}
      </div>
    </Reveal>
  );
}

function hasVisible(questions: Question[], visible: ReadonlySet<string>): boolean {
  return questions.some((q) => visible.has(q.id));
}

function isAnswered(v: Answers[string]): boolean {
  if (v === undefined || v === null || v === "" || v === false) return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v).length > 0;
  return true;
}

/** Thin bar pinned to the top; counts only questions the respondent can currently see. */
function Progress({ answered, total }: { answered: number; total: number }) {
  const pct = total === 0 ? 0 : Math.round((answered / total) * 100);
  return (
    <div
      role="progressbar"
      aria-label="คำถามที่ตอบแล้ว"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={answered}
      aria-valuetext={`ตอบแล้ว ${answered} จาก ${total} ข้อ`}
      className="sticky top-0 z-10 h-0.5 w-full bg-[var(--sh-surface)]"
    >
      <div
        className="h-full bg-[var(--sh-brand)] transition-[width] duration-300 ease-out motion-reduce:transition-none"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function FormRenderer({
  form,
  answers,
  onChange,
  errors,
  onSubmit,
  submitting,
  submitLabel,
  uploadFile,
  files,
  removeFile,
  device,
  renderQuestionExtras,
  renderOptionExtras,
}: FormRendererProps) {
  const uid = React.useId();
  const sim = React.useMemo(() => simulate(form, answers), [form, answers]);
  const visible = React.useMemo(() => new Set(sim.visibleQuestions), [sim]);
  const required = React.useMemo(() => new Set(sim.requiredQuestions), [sim]);

  // Hidden questions keep their answers in state (the server drops them); never write stale
  // closures: always build from the latest answers.
  const latest = React.useRef(answers);
  latest.current = answers;
  const setAnswer = React.useCallback(
    (id: string, value: AnswerValue | undefined) => {
      const next = { ...latest.current };
      if (value === undefined) delete next[id];
      else next[id] = value;
      latest.current = next;
      onChange(next);
    },
    [onChange],
  );

  const ctx: Ctx = {
    sim,
    visible,
    required,
    answers,
    errors: errors ?? {},
    uid,
    uploadFile,
    files,
    removeFile,
    setAnswer,
    extras: renderQuestionExtras,
    optionExtras: renderOptionExtras,
  };

  const summaryRef = React.useRef<HTMLDivElement>(null);
  const summary = React.useMemo(() => {
    const out: { id: string; title: string; message: string }[] = [];
    const walk = (qs: Question[]) => {
      for (const q of qs) {
        const message = errors?.[q.id];
        if (message) out.push({ id: q.id, title: q.title, message });
        if (q.children) walk(q.children);
      }
    };
    for (const s of form.sections) walk(s.questions);
    return out;
  }, [form, errors]);
  // Errors arrive after a failed submit: bring the summary into view and focus it.
  React.useEffect(() => {
    if (summary.length > 0) summaryRef.current?.focus();
  }, [summary.length > 0]);

  function goTo(id: string) {
    const el = document.querySelector<HTMLElement>(`[data-qid="${CSS.escape(id)}"]`);
    el?.scrollIntoView({ block: "center" });
    el?.querySelector<HTMLElement>("input,textarea,select,button")?.focus({ preventScroll: true });
  }

  return (
    <Frame
      form={form}
      device={device}
      top={
        <Progress
          answered={sim.visibleQuestions.filter((id) => isAnswered(answers[id])).length}
          total={sim.visibleQuestions.length}
        />
      }
    >
      <Logo form={form} />
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (onSubmit && !submitting) onSubmit();
        }}
      >
        <h1 className="mb-12 text-4xl font-semibold tracking-tight text-balance">{form.title}</h1>
        {summary.length > 0 ? (
          <div
            ref={summaryRef}
            tabIndex={-1}
            role="alert"
            className="mb-10 border-l-2 border-[color:var(--sh-error)] py-1 pl-4 focus-visible:outline-none"
          >
            <p className="font-medium text-[color:var(--sh-error)]">
              {`${summary.length} ข้อที่ต้องตรวจสอบ`}
            </p>
            <ul className="mt-2 space-y-1">
              {summary.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => goTo(s.id)}
                    className={`min-h-11 text-left text-base underline underline-offset-4 ${focusRing}`}
                  >
                    {s.title}: {s.message}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {form.sections.map((section) => (
          <Reveal key={section.id} show={hasVisible(section.questions, visible)}>
            {/* A lone section's title is noise to respondents; only label sections when there are several. */}
            <section
              aria-labelledby={form.sections.length > 1 ? `${uid}-${section.id}` : undefined}
              className="pb-2"
            >
              {form.sections.length > 1 ? (
                <h2 id={`${uid}-${section.id}`} className="mt-4 mb-8 text-2xl font-semibold">
                  {section.title}
                </h2>
              ) : null}
              {section.questions.map((q) => (
                <QuestionNode key={q.id} q={q} ctx={ctx} />
              ))}
            </section>
          </Reveal>
        ))}
        {onSubmit ? (
          <button
            type="submit"
            disabled={submitting}
            className={`${primaryButton} mt-2 w-full @md:w-auto`}
          >
            {submitting ? "กำลังส่ง…" : (submitLabel ?? "ส่งคำตอบ")}
          </button>
        ) : null}
      </form>
    </Frame>
  );
}
