import {
  isQuestion,
  simulate,
  stripRichText,
  walkItems,
  walkQuestions,
  type Answers,
  type AnswerValue,
  type Form,
  type Group,
  type ImageItem,
  type Item,
  type Question,
  type Row,
  type Section,
  type Simulation,
  type TextBlock,
} from "@coforms/engine";
import * as React from "react";

import { RichText } from "@/components/rich-text";
import { collectErrors } from "./collect-errors";
import { Field, GROUP_TYPES } from "./fields";
import type { FileMeta, RemoveFile, UploadFile } from "./file-field";
import { formImage, formImageUrl } from "./images";
import { fieldErrorText, strings, type FieldError, type Strings } from "./strings";
import { themeStyle } from "./theme";

export { themeStyle };
/** Alias kept for the settings page, which previews the logo. */
export const imageSrc = formImageUrl;

/** Items of a Form that are not questions; the design canvas hangs notes and pins on them. */
export type Block = Section | Exclude<Item, Question>;

export type TextTarget = {
  id: string;
  field: "title" | "description" | "body" | "caption";
};

export type FormRendererProps = {
  form: Form;
  answers: Answers;
  onChange: (answers: Answers) => void;
  errors?: Record<string, FieldError>;
  onSubmit?: () => void;
  submitting?: boolean;
  submitLabel?: string;
  uploadFile?: UploadFile;
  files?: FileMeta;
  removeFile?: RemoveFile;
  device?: "mobile" | "desktop";
  /** Shows the answers as sent: every Section on one page, controls disabled, no progress, no submit. */
  readOnly?: boolean;
  /** Paged layout, controlled: the Section shown. Moves arrive through `onPageChange`. */
  page?: string;
  /** Paged layout, uncontrolled: the Section to open first (falls back to the first visible one). */
  defaultPage?: string;
  /** Paged layout: called when the shown page changes (uncontrolled) or is asked to change (controlled). */
  onPageChange?: (sectionId: string) => void;
  /** Paged layout: any Section can be shown, including one its `show_if` hides (design preview). */
  freePages?: boolean;
  /** Extra content rendered under each question (e.g. design-time notes); absent for respondents. */
  renderQuestionExtras?: (q: Question) => React.ReactNode;
  /** Extra content under each section heading, group, text block, image and row; absent for respondents. */
  renderBlockExtras?: (block: Block) => React.ReactNode;
  /** Extra content beside each choice option (design-time notes); absent for respondents. */
  renderOptionExtras?: (q: Question, option: { value: string; label: string }) => React.ReactNode;
  /** Wraps each editable text (title, description, body, caption) with the item's id and field; the design canvas adds inline editing here. Absent for respondents. */
  renderText?: (target: TextTarget, node: React.ReactNode) => React.ReactNode;
};

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--co-brand)] focus-visible:ring-offset-2";
const primaryButton = `inline-flex min-h-12 items-center justify-center rounded-[var(--co-radius)] bg-[var(--co-brand)] px-6 text-lg font-medium text-[color:var(--co-on-brand)] transition-opacity hover:opacity-90 disabled:opacity-60 ${focusRing}`;
const secondaryButton = `inline-flex min-h-12 items-center justify-center rounded-[var(--co-radius)] border border-[color:var(--co-border)] px-6 text-lg font-medium transition-colors hover:border-[color:var(--co-brand)] ${focusRing}`;

type Align = "start" | "center" | "end";
const TEXT_ALIGN: Record<Align, string> = {
  start: "text-start",
  center: "text-center",
  end: "text-end",
};
const SELF_ALIGN: Record<Align, string> = { start: "mr-auto", center: "mx-auto", end: "ml-auto" };
const IMAGE_WIDTH = { small: "25%", medium: "50%", large: "75%", full: "100%" } as const;
const LOGO_HEIGHT = { small: "h-12", medium: "h-20", large: "h-32" } as const;
const COVER_HEIGHT = { short: "h-32 @md:h-44", tall: "h-56 @md:h-80" } as const;
const GROUP_HEADING = ["h3", "h4", "h5", "h6"] as const;
const GROUP_HEADING_CLASS = ["text-xl", "text-lg", "text-lg", "text-base"] as const;
const VALIGN = { top: "items-start", center: "items-center", bottom: "items-end" } as const;

function widthClass(device: FormRendererProps["device"]): string {
  if (device === "mobile") return "max-w-[390px]";
  if (device === "desktop") return "max-w-3xl";
  return "max-w-2xl";
}

function Cover({ form }: { form: Form }) {
  const src = form.cover && formImageUrl(form, form.cover.image);
  if (!form.cover || !src) return null;
  return (
    <img
      src={src}
      alt={form.cover.alt}
      className={`block w-full object-cover ${COVER_HEIGHT[form.cover.height ?? "short"]}`}
    />
  );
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
    <div
      style={themeStyle(form)}
      lang={form.language ?? "th"}
      className="@container min-h-full w-full"
    >
      {top}
      <Cover form={form} />
      <div className={`mx-auto w-full ${widthClass(device)}`}>
        <div className="px-5 py-12 @md:px-8">{children}</div>
      </div>
    </div>
  );
}

function Logo({ form }: { form: Form }) {
  const src = form.logo && formImageUrl(form, form.logo.image);
  if (!form.logo || !src) return null;
  const centered = form.logo.align === "center";
  return (
    <img
      src={src}
      alt={formImage(form, form.logo.image)?.alt ?? ""}
      className={`mb-6 block w-auto max-w-full object-contain ${LOGO_HEIGHT[form.logo.size ?? "small"]} ${
        centered ? "mx-auto object-center" : "object-left"
      }`}
    />
  );
}

/** Vertically centred intro/outro screen. */
function Screen({ form, children }: { form: Form; children: React.ReactNode }) {
  const centered = form.logo?.align === "center";
  return (
    <Frame form={form}>
      {/* Under a Cover the content starts right below it; centring would leave a gap above the logo. */}
      <div
        className={`flex flex-col ${centered ? "items-center text-center" : "items-start"} ${
          form.cover ? "" : "min-h-[70svh] justify-center"
        }`}
      >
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
        <RichText md={form.welcome?.title ?? form.title} mode="inline" />
      </h1>
      {form.welcome?.body ? (
        <RichText
          md={form.welcome.body}
          mode="block"
          className="mt-4 max-w-prose text-lg text-[color:var(--co-muted)]"
        />
      ) : null}
      <button type="button" onClick={onStart} className={`${primaryButton} mt-8`}>
        {form.welcome?.buttonLabel || strings(form).start}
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

/** The thank-you screen; `children` renders under the message (the Member's offer to keep a copy). */
export function EndingCard({ form, children }: { form: Form; children?: React.ReactNode }) {
  return (
    <Screen form={form}>
      <span
        aria-hidden
        className="mb-6 flex size-14 items-center justify-center rounded-full bg-[var(--co-brand-soft)] text-[color:var(--co-brand)]"
      >
        <svg viewBox="0 0 24 24" className="size-7 fill-none stroke-current stroke-[2.5]">
          <path d="m5 12 5 5L20 7" />
        </svg>
      </span>
      <h1 className="text-4xl font-semibold tracking-tight text-balance @md:text-5xl" role="status">
        <RichText md={form.ending?.title ?? strings(form).thanks} mode="inline" />
      </h1>
      {form.ending?.body ? (
        <RichText
          md={form.ending.body}
          mode="block"
          className="mt-4 max-w-prose text-lg text-[color:var(--co-muted)]"
        />
      ) : null}
      {children}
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

/** Lets the host wrap an editable text (design canvas); respondents get the text as is. */
function withText(ctx: Ctx, id: string, field: TextTarget["field"], node: React.ReactNode) {
  return ctx.text ? ctx.text({ id, field }, node) : node;
}

type Ctx = {
  form: Form;
  t: Strings;
  sim: Simulation;
  visible: ReadonlySet<string>;
  visibleItems: ReadonlySet<string>;
  required: ReadonlySet<string>;
  answers: Answers;
  errors: Record<string, string>;
  /** Whether Validation rule messages show for this question yet (touched, or after Next/submit). */
  rulesShown: (id: string) => boolean;
  touch: (id: string) => void;
  uid: string;
  uploadFile: UploadFile | undefined;
  files: FileMeta | undefined;
  removeFile: RemoveFile | undefined;
  readOnly: boolean;
  setAnswer: (id: string, value: AnswerValue | undefined) => void;
  extras: ((q: Question) => React.ReactNode) | undefined;
  blockExtras: ((b: Block) => React.ReactNode) | undefined;
  optionExtras: FormRendererProps["renderOptionExtras"];
  text: FormRendererProps["renderText"];
};

function QuestionNode({ q, ctx, nested = false }: { q: Question; ctx: Ctx; nested?: boolean }) {
  const id = `${ctx.uid}-${q.id}`;
  const required = ctx.required.has(q.id);
  const error = ctx.errors[q.id];
  const rules = ctx.rulesShown(q.id)
    ? (ctx.sim.failedRules[q.id] ?? []).filter((r) => r.message !== error)
    : [];
  const invalid = error !== undefined || rules.length > 0;
  const descId = q.description ? `${id}-desc` : undefined;
  const errorId = invalid ? `${id}-error` : undefined;
  const describedBy = [descId, errorId].filter(Boolean).join(" ") || undefined;
  const options =
    "options" in q ? q.options.filter((o) => ctx.sim.visibleOptions[q.id]?.includes(o.value)) : [];

  const title = (
    <>
      {withText(ctx, q.id, "title", <RichText md={q.title} mode="inline" />)}
      {required ? (
        <>
          <span aria-hidden className="ml-0.5 text-[color:var(--co-error)]">
            *
          </span>
          <span className="sr-only"> ({ctx.t.required})</span>
        </>
      ) : null}
    </>
  );
  const titleClass = "block text-xl font-medium leading-snug";
  const field = (
    <Field
      q={q}
      id={id}
      form={ctx.form}
      value={ctx.answers[q.id]}
      onChange={(v) => ctx.setAnswer(q.id, v)}
      options={options}
      invalid={invalid}
      describedBy={describedBy}
      uploadFile={ctx.uploadFile}
      files={ctx.files}
      removeFile={ctx.removeFile}
      readOnly={ctx.readOnly}
      optionExtras={ctx.optionExtras ? (o) => ctx.optionExtras?.(q, o) : undefined}
    />
  );
  const meta = q.description ? (
    <div id={descId} className="mt-1.5 text-base text-[color:var(--co-muted)]">
      {withText(ctx, q.id, "description", <RichText md={q.description} mode="block" />)}
    </div>
  ) : null;
  const errorText = invalid ? (
    <div
      id={errorId}
      role="alert"
      className="mt-3 space-y-1 text-base text-[color:var(--co-error)]"
    >
      {error ? <p>{error}</p> : null}
      {rules.map((r) => (
        <p key={r.index}>{r.message}</p>
      ))}
    </div>
  ) : null;

  return (
    <Reveal show={ctx.visible.has(q.id)}>
      <div
        data-qid={q.id}
        id={`q-${q.id}`}
        onBlur={(e) => {
          // Child questions live inside this element; only react to this question's own controls.
          const target = e.target as HTMLElement;
          if (
            target.closest("[data-qid]") === e.currentTarget &&
            !e.currentTarget.contains(e.relatedTarget as Node | null)
          )
            ctx.touch(q.id);
        }}
        className={
          nested ? "pb-8" : "mb-10 scroll-mt-20 border-b border-[color:var(--co-border)] pb-10"
        }
      >
        {GROUP_TYPES.includes(q.type) ? (
          <fieldset aria-describedby={describedBy} aria-invalid={invalid || undefined}>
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
          <div className="mt-8 ml-1 border-l border-[color:var(--co-border)] pl-5 @md:ml-3 @md:pl-8">
            {q.children.map((child) => (
              <QuestionNode key={child.id} q={child} ctx={ctx} nested />
            ))}
          </div>
        ) : null}
      </div>
    </Reveal>
  );
}

function GroupNode({ group, ctx, depth }: { group: Group; ctx: Ctx; depth: number }) {
  const level = Math.min(depth, GROUP_HEADING.length - 1);
  const H = GROUP_HEADING[level]!;
  const align = TEXT_ALIGN[group.align ?? "start"];
  return (
    <>
      <H className={`${GROUP_HEADING_CLASS[level]} font-semibold ${align}`}>
        {withText(ctx, group.id, "title", <RichText md={group.title} mode="inline" />)}
      </H>
      {group.body
        ? withText(
            ctx,
            group.id,
            "body",
            <RichText
              md={group.body}
              mode="block"
              className={`mt-1.5 text-base text-[color:var(--co-muted)] ${align}`}
            />,
          )
        : null}
      <div className="mt-6 ml-1 border-l border-[color:var(--co-border)] pl-5 @md:ml-3 @md:pl-8">
        {group.items.map((child) => (
          <ItemNode key={child.id} item={child} ctx={ctx} depth={depth + 1} />
        ))}
      </div>
    </>
  );
}

function TextBlockNode({ block, ctx }: { block: TextBlock; ctx: Ctx }) {
  const style = block.style ?? "plain";
  const box =
    style === "note"
      ? "rounded-[var(--co-radius)] border-l-4 border-[color:var(--co-brand)] bg-[var(--co-brand-soft)] p-4"
      : style === "warning"
        ? "rounded-[var(--co-radius)] border-l-4 border-[color:var(--co-warning)] bg-[var(--co-warning-soft)] p-4"
        : "";
  return withText(
    ctx,
    block.id,
    "body",
    <RichText
      md={block.body}
      mode="block"
      className={`text-lg ${box} ${TEXT_ALIGN[block.align ?? "start"]}`}
    />,
  );
}

function ImageNode({ item, ctx, inRow }: { item: ImageItem; ctx: Ctx; inRow: boolean }) {
  const form = ctx.form;
  const src = formImageUrl(form, item.image);
  if (!src) return null;
  const meta = formImage(form, item.image);
  const align = item.align ?? "start";
  return (
    <figure
      className={`max-w-full ${SELF_ALIGN[align]}`}
      // A row cell is already a column: the image fills it; `size` only applies outside rows.
      style={{ width: inRow ? "100%" : IMAGE_WIDTH[item.size ?? "medium"] }}
    >
      <img
        src={src}
        alt={item.alt}
        width={meta?.width}
        height={meta?.height}
        className="h-auto w-full"
      />
      {item.caption ? (
        <figcaption className={`mt-2 text-sm text-[color:var(--co-muted)] ${TEXT_ALIGN[align]}`}>
          {withText(ctx, item.id, "caption", <RichText md={item.caption} mode="inline" />)}
        </figcaption>
      ) : null}
    </figure>
  );
}

function RowNode({ row, ctx, depth }: { row: Row; ctx: Ctx; depth: number }) {
  const widths = row.widths ?? "equal";
  const [first, rest] = widths === "2:1" ? [2, 1] : [1, 2];
  const tracks = row.columns
    .map((_, i) => `minmax(0,${widths === "equal" ? 1 : i === 0 ? first : rest}fr)`)
    .join(" ");
  return (
    <div
      className={`grid grid-cols-1 gap-x-8 @[640px]:grid-cols-[var(--row-cols)] ${VALIGN[row.valign ?? "top"]}`}
      style={{ "--row-cols": tracks } as React.CSSProperties}
    >
      {row.columns.map((cell, c) => (
        <div key={c} className="min-w-0">
          {cell.map((item) => (
            <ItemNode key={item.id} item={item} ctx={ctx} depth={depth} inRow />
          ))}
        </div>
      ))}
    </div>
  );
}

/** `depth` counts the Groups around the item (heading level and indentation). */
function ItemNode({
  item,
  ctx,
  depth = 0,
  inRow = false,
}: {
  item: Item;
  ctx: Ctx;
  depth?: number;
  inRow?: boolean;
}) {
  if (isQuestion(item)) return <QuestionNode q={item} ctx={ctx} nested={inRow} />;
  let body: React.ReactNode;
  switch (item.type) {
    case "group":
      body = <GroupNode group={item} ctx={ctx} depth={depth} />;
      break;
    case "text_block":
      body = <TextBlockNode block={item} ctx={ctx} />;
      break;
    case "image":
      body = <ImageNode item={item} ctx={ctx} inRow={inRow} />;
      break;
    case "row":
      body = <RowNode row={item} ctx={ctx} depth={depth} />;
      break;
  }
  return (
    <Reveal show={ctx.visibleItems.has(item.id)}>
      <div data-qid={item.id} id={`q-${item.id}`} className={inRow ? "mb-6" : "mb-10"}>
        {body}
        {ctx.blockExtras?.(item)}
      </div>
    </Reveal>
  );
}

function isAnswered(v: Answers[string]): boolean {
  if (v === undefined || v === null || v === "" || v === false) return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v).length > 0;
  return true;
}

/** Thin bar pinned to the top; counts only questions the respondent can currently see. */
function Progress({ answered, total, t }: { answered: number; total: number; t: Strings }) {
  const pct = total === 0 ? 0 : Math.round((answered / total) * 100);
  return (
    <div
      role="progressbar"
      aria-label={t.answeredLabel}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={answered}
      aria-valuetext={t.answeredText(answered, total)}
      className="sticky top-0 z-10 h-0.5 w-full bg-[var(--co-surface)]"
    >
      <div
        className="h-full bg-[var(--co-brand)] transition-[width] duration-300 ease-out motion-reduce:transition-none"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/** Keeps the focused field focused on press: its blur would reveal a rule message, shift the layout and make the click miss the button. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

/** The visible Section to show: `wanted` when visible, else the nearest visible one (later wins a tie). */
function pickPage(form: Form, visible: readonly string[], wanted: string | undefined) {
  if (visible.length === 0) return undefined;
  if (wanted && visible.includes(wanted)) return wanted;
  const at = Math.max(
    0,
    form.sections.findIndex((s) => s.id === wanted),
  );
  const pos = (id: string) => form.sections.findIndex((s) => s.id === id);
  return visible.reduce((best, id) =>
    Math.abs(pos(id) - at) <= Math.abs(pos(best) - at) ? id : best,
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
  readOnly = false,
  page: controlledPage,
  defaultPage,
  onPageChange,
  freePages = false,
  renderQuestionExtras,
  renderBlockExtras,
  renderOptionExtras,
  renderText,
}: FormRendererProps) {
  const uid = React.useId();
  const t = strings(form);
  const sim = React.useMemo(() => simulate(form, answers), [form, answers]);
  // Question ids per Section, for validating one page at a time.
  const idsBySection = React.useMemo(() => {
    // Every Section gets an entry, even one without questions: a missing entry would make a page
    // check fall back to the whole Form and block Next on errors from other pages.
    const map = new Map<string, Set<string>>(form.sections.map((s) => [s.id, new Set<string>()]));
    walkItems(form, (item, { section }) => {
      if (!isQuestion(item)) return;
      map.get(section.id)!.add(item.id);
    });
    return map;
  }, [form]);

  const paged = form.layout === "paged" && !readOnly;
  const controlled = controlledPage !== undefined;
  const [ownPage, setOwnPage] = React.useState(defaultPage);
  const wantedPage = controlled ? controlledPage : ownPage;
  const setWantedPage = (id: string) => (controlled ? onPageChange?.(id) : setOwnPage(id));
  const page = !paged
    ? undefined
    : freePages
      ? (form.sections.find((s) => s.id === wantedPage) ?? form.sections[0])?.id
      : pickPage(form, sim.visibleSections, wantedPage);
  // Navigation skips Sections hidden by their conditions, even when one of them is the page shown.
  const at = form.sections.findIndex((s) => s.id === page);
  const before = (id: string) => form.sections.findIndex((s) => s.id === id) < at;
  const prevPage = sim.visibleSections.filter(before).at(-1);
  const nextPage = sim.visibleSections.find((id) => !before(id) && id !== page);
  const pageIndex = page ? sim.visibleSections.indexOf(page) : -1;
  const pageHidden = paged && freePages && page !== undefined && pageIndex < 0;
  // A hidden page previews with its own condition lifted; its items keep theirs.
  const view = React.useMemo(
    () =>
      pageHidden
        ? simulate(
            {
              ...form,
              sections: form.sections.map((s) =>
                s.id === page ? { ...s, show_if: undefined } : s,
              ),
            },
            answers,
          )
        : sim,
    [pageHidden, page, form, answers, sim],
  );
  const visible = React.useMemo(() => new Set(view.visibleQuestions), [view]);
  const visibleItems = React.useMemo(() => new Set(view.visibleItems), [view]);
  const required = React.useMemo(() => new Set(view.requiredQuestions), [view]);
  // A page that became hidden hands over to the nearest visible one.
  React.useEffect(() => {
    if (page && page !== wantedPage) setWantedPage(page);
  }, [page, wantedPage]);
  const reportedPage = React.useRef(page);
  const frameTop = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!page || page === reportedPage.current) return;
    reportedPage.current = page;
    if (!controlled) onPageChange?.(page);
    frameTop.current?.scrollIntoView({ block: "start" });
  }, [page]);

  // Validation rule messages show once a question was touched, and for everything after Next/submit.
  const [touched, setTouched] = React.useState<ReadonlySet<string>>(new Set());
  const [allShown, setAllShown] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const touch = React.useCallback(
    (id: string) => setTouched((s) => (s.has(id) ? s : new Set(s).add(id))),
    [],
  );
  const [pageErrors, setPageErrors] = React.useState<Record<string, string>>({});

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
      setPageErrors((p) => (Object.keys(p).length > 0 ? {} : p));
      onChange(next);
    },
    [onChange],
  );

  const serverErrors = React.useMemo(
    () =>
      Object.fromEntries(Object.entries(errors ?? {}).map(([id, e]) => [id, fieldErrorText(t, e)])),
    [errors, t],
  );

  const ctx: Ctx = {
    form,
    t,
    sim: view,
    visible,
    visibleItems,
    required,
    answers,
    errors: { ...pageErrors, ...serverErrors },
    rulesShown: (id) => allShown || touched.has(id),
    touch,
    uid,
    uploadFile,
    files,
    removeFile,
    readOnly,
    setAnswer,
    extras: renderQuestionExtras,
    blockExtras: renderBlockExtras,
    optionExtras: renderOptionExtras,
    text: renderText,
  };

  const pageIds = page ? idsBySection.get(page) : undefined;
  const summaryRef = React.useRef<HTMLDivElement>(null);
  const summary = React.useMemo(() => {
    const out: { id: string; title: string; message: string }[] = [];
    walkQuestions(form, (q) => {
      if (paged && !pageIds?.has(q.id)) return;
      const error = ctx.errors[q.id];
      const rules = allShown || touched.has(q.id) ? (view.failedRules[q.id] ?? []) : [];
      const messages = [error, ...rules.map((r) => r.message).filter((m) => m !== error)];
      for (const message of messages) {
        if (message) out.push({ id: q.id, title: stripRichText(q.title), message });
      }
    });
    return out;
  }, [form, serverErrors, pageErrors, view, touched, allShown, paged, pageIds]);
  // Errors arrive after a failed submit: bring the summary into view and focus it.
  // Also re-run per attempt and per new server reply: the summary may already be showing.
  React.useEffect(() => {
    const el = summaryRef.current;
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
  }, [summary.length > 0, attempt, errors]);

  // Server errors on another page: open the first page that has one.
  React.useEffect(() => {
    if (!paged || !errors || pageIds === undefined) return;
    const ids = Object.keys(errors);
    if (ids.length === 0 || ids.some((id) => pageIds.has(id))) return;
    const target = sim.visibleSections.find((s) => ids.some((id) => idsBySection.get(s)?.has(id)));
    if (target) setWantedPage(target);
  }, [errors]);

  function goTo(id: string) {
    const el = document.querySelector<HTMLElement>(`[data-qid="${CSS.escape(id)}"]`);
    el?.scrollIntoView({ block: "center" });
    el?.querySelector<HTMLElement>("input,textarea,select,button")?.focus({ preventScroll: true });
  }

  /** Errors that block leaving the current page (or submitting, when not paged); reveals rule messages. */
  function pageBlocked(): boolean {
    if (pageIds) setTouched((s) => new Set([...s, ...pageIds]));
    const found = collectErrors(form, answers, pageIds);
    setPageErrors(
      Object.fromEntries(Object.entries(found).map(([id, e]) => [id, fieldErrorText(t, e)])),
    );
    return Object.keys(found).length > 0;
  }

  function move(delta: 1 | -1) {
    const target = delta === 1 ? nextPage : prevPage;
    if (delta === 1 && pageBlocked()) return;
    if (target) setWantedPage(target);
  }

  return (
    <Frame
      form={form}
      device={device}
      top={
        paged || readOnly ? null : (
          <Progress
            t={t}
            answered={sim.visibleQuestions.filter((id) => isAnswered(answers[id])).length}
            total={sim.visibleQuestions.length}
          />
        )
      }
    >
      <div ref={frameTop} className="scroll-mt-4" />
      <Logo form={form} />
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!onSubmit || submitting) return;
          setAllShown(true);
          setAttempt((n) => n + 1);
          if (pageBlocked()) return;
          onSubmit();
        }}
      >
        <fieldset disabled={readOnly} className="m-0 min-w-0 border-0 p-0">
          <h1
            className={`mb-12 text-4xl font-semibold tracking-tight text-balance ${
              form.logo?.align === "center" ? "text-center" : ""
            }`}
          >
            {withText(ctx, "form", "title", <RichText md={form.title} mode="inline" />)}
          </h1>
          {paged && page && !pageHidden && !freePages ? (
            <p aria-live="polite" className="-mt-8 mb-8 text-base text-[color:var(--co-muted)]">
              {t.page(pageIndex + 1, sim.visibleSections.length)}
            </p>
          ) : null}
          {pageHidden ? (
            <p
              role="status"
              className="-mt-6 mb-8 border-l-2 border-[color:var(--co-border)] py-1 pl-4 text-base text-[color:var(--co-muted)]"
            >
              หน้านี้ซ่อนอยู่ตามเงื่อนไข ผู้ตอบจะไม่เห็นหน้านี้จนกว่าเงื่อนไขจะเป็นจริง
            </p>
          ) : null}
          {summary.length > 0 ? (
            <div
              ref={summaryRef}
              tabIndex={-1}
              role="alert"
              className="mb-10 border-l-2 border-[color:var(--co-error)] py-1 pl-4 focus-visible:outline-none"
            >
              <p className="font-medium text-[color:var(--co-error)]">
                {t.toCheck(summary.length)}
              </p>
              <ul className="mt-2 space-y-1">
                {summary.map((s, i) => (
                  <li key={`${s.id}-${i}`}>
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
          {form.sections.map((section) => {
            const shown = paged ? section.id === page : sim.visibleSections.includes(section.id);
            const content = (
              // A lone section's title is noise to respondents; only label sections when there are several.
              <section
                aria-labelledby={form.sections.length > 1 ? `${uid}-${section.id}` : undefined}
                className="pb-2"
              >
                <div data-qid={section.id} id={`q-${section.id}`}>
                  {form.sections.length > 1 ? (
                    <h2 id={`${uid}-${section.id}`} className="mt-4 mb-8 text-2xl font-semibold">
                      {withText(
                        ctx,
                        section.id,
                        "title",
                        <RichText md={section.title} mode="inline" />,
                      )}
                    </h2>
                  ) : null}
                  {renderBlockExtras?.(section)}
                </div>
                {section.items.map((item) => (
                  <ItemNode key={item.id} item={item} ctx={ctx} />
                ))}
              </section>
            );
            if (paged) return shown ? <div key={section.id}>{content}</div> : null;
            return (
              <Reveal key={section.id} show={shown}>
                {content}
              </Reveal>
            );
          })}
          {paged ? (
            <div className="mt-2 flex flex-wrap gap-3">
              {prevPage !== undefined ? (
                <button type="button" onClick={() => move(-1)} className={secondaryButton}>
                  {t.back}
                </button>
              ) : null}
              {nextPage !== undefined ? (
                <button
                  key="next"
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => move(1)}
                  className={primaryButton}
                >
                  {t.next}
                </button>
              ) : onSubmit ? (
                <button
                  key="submit"
                  type="submit"
                  disabled={submitting}
                  onMouseDown={keepFocus}
                  className={primaryButton}
                >
                  {submitting ? t.submitting : (submitLabel ?? t.submit)}
                </button>
              ) : null}
            </div>
          ) : onSubmit ? (
            <button
              type="submit"
              disabled={submitting}
              onMouseDown={keepFocus}
              className={`${primaryButton} mt-2 w-full @md:w-auto`}
            >
              {submitting ? t.submitting : (submitLabel ?? t.submit)}
            </button>
          ) : null}
        </fieldset>
      </form>
    </Frame>
  );
}
