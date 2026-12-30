import { stripRichText, type Form, type Issue } from "@coforms/engine";
import { Button } from "@coforms/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@coforms/ui/components/popover";
import { Sheet } from "@coforms/ui/components/sheet";
import {
  AlertTriangleIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  LightbulbIcon,
  MessageSquareIcon,
  XCircleIcon,
} from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { ReadinessLabel } from "@/components/readiness/status-badges";
import { formatIssue, formatSeverity } from "@/lib/messages";
import type { DraftStatus } from "@/lib/form-live";

export type OutlinePage = {
  id: string;
  /** 1-based position. */
  number: number;
  /** Title without rich text; empty when the Section has none. */
  title: string;
  /** Hidden for the current test answers. */
  hidden: boolean;
  errors: number;
  warnings: number;
  suggestions: number;
  openComments: number;
};

export type Outline = { pages: OutlinePage[]; formIssues: Issue[] };

type OpenComment = { questionId?: string | null };

/** One model for both the side panel and the compact bar. */
export function buildOutline(input: {
  form: Form;
  issues: Issue[];
  /** Questions' open comments, as question ids. */
  openComments: OpenComment[];
  sectionOf: ReadonlyMap<string, string>;
  visibleSections: Iterable<string>;
}): Outline {
  const visible = new Set(input.visibleSections);
  const byId = new Map<string, OutlinePage>();
  const pages = input.form.sections.map((s, i): OutlinePage => {
    const page = {
      id: s.id,
      number: i + 1,
      title: stripRichText(s.title),
      hidden: !visible.has(s.id),
      errors: 0,
      warnings: 0,
      suggestions: 0,
      openComments: 0,
    };
    byId.set(s.id, page);
    return page;
  });
  const formIssues: Issue[] = [];
  for (const issue of input.issues) {
    const at = issue.location.questionId ?? issue.location.itemId ?? issue.location.sectionId;
    const page = at ? byId.get(input.sectionOf.get(at) ?? "") : undefined;
    if (!issue.location.questionId) formIssues.push(issue);
    if (!page) continue;
    if (issue.severity === "error") page.errors++;
    else if (issue.severity === "warning") page.warnings++;
    else page.suggestions++;
  }
  for (const c of input.openComments) {
    const page = c.questionId ? byId.get(input.sectionOf.get(c.questionId) ?? "") : undefined;
    if (page) page.openComments++;
  }
  return { pages, formIssues };
}

const SEVERITIES = ["error", "warning", "suggestion"] as const;

const SEVERITY_ICON = {
  error: <XCircleIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />,
  warning: <AlertTriangleIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />,
  suggestion: <LightbulbIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-info" />,
} satisfies Record<Issue["severity"], React.ReactNode>;

const focusRing =
  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none";

function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (notify) => {
      const mq = matchMedia(query);
      mq.addEventListener("change", notify);
      return () => mq.removeEventListener("change", notify);
    },
    () => matchMedia(query).matches,
    () => false,
  );
}

function Count({
  n,
  tone,
  label,
  icon,
}: {
  n: number;
  tone: string;
  label: string;
  icon?: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex min-w-5 shrink-0 items-center justify-center gap-0.5 rounded-full px-1.5 text-xs tabular-nums ${tone}`}
    >
      {icon}
      <span aria-hidden>{n}</span>
      <span className="sr-only">
        {label} {n}
      </span>
    </span>
  );
}

function PageBadges({ page }: { page: OutlinePage }) {
  return (
    <>
      {page.errors > 0 ? (
        <Count n={page.errors} label="ข้อผิดพลาด" tone="bg-destructive/10 text-destructive" />
      ) : null}
      {page.warnings > 0 ? (
        <Count n={page.warnings} label="คำเตือน" tone="bg-warning/15 text-foreground" />
      ) : null}
      {page.openComments > 0 ? (
        <Count
          n={page.openComments}
          label="ความคิดเห็นที่ยังเปิดอยู่"
          tone="bg-muted text-muted-foreground"
          icon={<MessageSquareIcon aria-hidden className="size-3" />}
        />
      ) : null}
    </>
  );
}

/** Every page, one tap away with no validation. */
function PageList({
  pages,
  current,
  onSelect,
}: {
  pages: OutlinePage[];
  current: string;
  onSelect: (id: string) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  // Keep the current row in view without moving the page itself.
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({
      block: "nearest",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }, [current]);

  return (
    <ul ref={list} className="space-y-0.5">
      {pages.map((p) => {
        const active = p.id === current;
        return (
          <li key={p.id}>
            <button
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onSelect(p.id)}
              className={`flex min-h-9 w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-150 motion-reduce:transition-none ${focusRing} ${
                active
                  ? "bg-primary/10 font-medium text-foreground ring-1 ring-primary/30"
                  : "hover:bg-muted"
              } ${p.hidden && !active ? "text-muted-foreground" : ""}`}
            >
              <span
                className={`mt-px w-5 shrink-0 text-right tabular-nums ${
                  active ? "text-primary" : "text-muted-foreground"
                }`}
              >
                {p.number}
              </span>
              <span className="line-clamp-2 min-w-0 flex-1 break-words">
                {p.title || <span className="text-muted-foreground">ไม่มีชื่อหน้า</span>}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {p.hidden ? (
                  <span className="rounded-full border bg-muted px-1.5 text-xs text-foreground">
                    ซ่อน
                  </span>
                ) : null}
                <PageBadges page={p} />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function IssueRow({ issue }: { issue: Issue }) {
  const { title, fix } = formatIssue(issue);
  const label = (
    <>
      {issue.location.optionValue ? (
        <span className="font-mono">[{issue.location.optionValue}] </span>
      ) : null}
      {title}
    </>
  );
  if (!fix) {
    return (
      <li className="flex gap-2 rounded-md px-2 py-1.5 text-sm">
        {SEVERITY_ICON[issue.severity]}
        <span className="min-w-0 break-words">{label}</span>
      </li>
    );
  }
  return (
    <li>
      <details className="group rounded-md">
        <summary
          className={`flex cursor-pointer list-none gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted [&::-webkit-details-marker]:hidden ${focusRing}`}
        >
          {SEVERITY_ICON[issue.severity]}
          <span className="min-w-0 flex-1 break-words">{label}</span>
          <ChevronDownIcon
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <p className="mt-0.5 mb-1 ml-8 mr-2 text-sm text-muted-foreground">วิธีแก้: {fix}</p>
      </details>
    </li>
  );
}

/** Form-level Issues, worst first, each opening to its suggested fix. */
function IssueList({ issues }: { issues: Issue[] }) {
  if (issues.length === 0) {
    return <p className="px-2 py-1.5 text-sm text-muted-foreground">ไม่มีประเด็นระดับฟอร์ม</p>;
  }
  return (
    <div className="space-y-3">
      {SEVERITIES.map((sev) => {
        const group = issues.filter((i) => i.severity === sev);
        if (group.length === 0) return null;
        return (
          <section key={sev} aria-label={`${formatSeverity(sev)} ${group.length}`}>
            <h4 className="px-2 pb-0.5 text-xs font-medium text-muted-foreground">
              {formatSeverity(sev)} · {group.length}
            </h4>
            <ul>
              {group.map((issue, i) => (
                <IssueRow key={`${issue.code}-${i}`} issue={issue} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export type Readiness = { status: DraftStatus | null; onOpen: () => void };

/** Same label as the Form header; opens the readiness sheet. */
function ReadinessRow({ readiness }: { readiness: Readiness }) {
  return (
    <div className="flex items-center justify-between gap-2 px-2 pb-3">
      <span className="text-sm text-muted-foreground">ความพร้อมเผยแพร่</span>
      <ReadinessLabel status={readiness.status} liveVersion={null} onClick={readiness.onOpen} />
    </div>
  );
}

/** Suggestions are advice; anything worse is a problem. */
const issuesTitle = (issues: Issue[]) =>
  issues.every((i) => i.severity === "suggestion") ? "คำแนะนำของฟอร์ม" : "ปัญหาของฟอร์ม";

const issuesShort = (issues: Issue[]) =>
  issues.every((i) => i.severity === "suggestion") ? "คำแนะนำ" : "ปัญหา";

/** Fades at the edges that have more content, so a cut-off list is never silent. */
function FadeScroll({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ top: false, bottom: false });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () =>
      setEdge({
        top: el.scrollTop > 1,
        bottom: el.scrollTop + el.clientHeight < el.scrollHeight - 1,
      });
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    for (const child of el.children) ro.observe(child);
    return () => {
      el.removeEventListener("scroll", measure);
      ro.disconnect();
    };
  }, []);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div ref={box} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {children}
      </div>
      <div
        aria-hidden
        style={{ background: "linear-gradient(to bottom, var(--card), transparent)" }}
        className={`pointer-events-none absolute inset-x-0 top-0 z-10 h-10 transition-opacity motion-reduce:transition-none ${edge.top ? "opacity-100" : "opacity-0"}`}
      />
      <div
        aria-hidden
        style={{ background: "linear-gradient(to top, var(--card), transparent)" }}
        className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 h-12 transition-opacity motion-reduce:transition-none ${edge.bottom ? "opacity-100" : "opacity-0"}`}
      />
    </div>
  );
}

/** Wide screens (xl): pages and Form-level Issues beside the Form, scrolling on their own. */
export function OutlinePanel({
  outline,
  paged,
  current,
  onSelect,
  top,
  readiness,
}: {
  outline: Outline;
  paged: boolean;
  current: string | undefined;
  onSelect: (id: string) => void;
  /** Distance from the viewport top to the sticky header's bottom. */
  top: number;
  readiness: Readiness;
}) {
  const { pages, formIssues } = outline;
  const offset = top + 56;
  return (
    <aside
      aria-label="ภาพรวมฟอร์ม"
      className="sticky hidden self-start flex-col overflow-hidden rounded-lg border bg-card pt-3 xl:flex"
      style={{ top: offset, maxHeight: `calc(100dvh - ${offset + 16}px)` }}
    >
      <FadeScroll>
        <div className="px-2 pb-3">
          <ReadinessRow readiness={readiness} />
          <section aria-labelledby="outline-issues" className="border-t pt-3">
            <h3 id="outline-issues" className="px-2 pb-1 text-sm font-semibold">
              {issuesTitle(formIssues)}{" "}
              <span className="font-normal text-muted-foreground">{formIssues.length}</span>
            </h3>
            <IssueList issues={formIssues} />
          </section>
          {paged && current ? (
            <nav aria-label="หน้าของแบบสอบถาม" className="mt-3 border-t pt-3">
              <h3 className="px-2 pb-1 text-sm font-semibold">
                หน้า <span className="font-normal text-muted-foreground">{pages.length}</span>
              </h3>
              <PageList pages={pages} current={current} onSelect={onSelect} />
            </nav>
          ) : null}
        </div>
      </FadeScroll>
    </aside>
  );
}

const PILL_TONE: Record<Issue["severity"], string> = {
  error: "border-destructive/40 bg-destructive/10 text-destructive",
  warning: "border-warning/40 bg-warning/10 text-foreground",
  suggestion: "border-info/40 bg-info/10 text-foreground",
};

/** Below xl: one slim row above the Form. */
export function OutlineBar({
  outline,
  paged,
  current,
  onSelect,
  readiness,
}: {
  outline: Outline;
  paged: boolean;
  current: string | undefined;
  onSelect: (id: string) => void;
  readiness: Readiness;
}) {
  const { pages, formIssues } = outline;
  const [nav, setNav] = useState<HTMLElement | null>(null);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const phone = !useMediaQuery("(min-width: 640px)");

  const at = pages.findIndex((p) => p.id === current);
  const page = pages[at];
  const worst = SEVERITIES.find((s) => formIssues.some((i) => i.severity === s));
  if (!(paged && page) && !worst) return null;

  const select = (id: string) => {
    onSelect(id);
    setPagesOpen(false);
  };
  const arrow = `flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none ${focusRing}`;

  const switcherButton = page ? (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={phone ? () => setPagesOpen(true) : undefined}
      className={`flex min-h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-sm hover:bg-muted ${focusRing}`}
    >
      <span className="shrink-0 tabular-nums">
        หน้า {page.number}/{pages.length}
      </span>
      {page.title ? (
        <>
          <span aria-hidden className="text-muted-foreground">
            ·
          </span>
          <span className="truncate text-muted-foreground">{page.title}</span>
        </>
      ) : null}
      <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </button>
  ) : null;

  return (
    <div className="flex items-center gap-2 xl:hidden">
      {paged && page && current ? (
        <nav
          ref={setNav}
          aria-label="หน้าของแบบสอบถาม"
          className="flex min-w-0 flex-1 items-center rounded-lg border bg-card"
        >
          <button
            type="button"
            aria-label="หน้าก่อนหน้า"
            disabled={at <= 0}
            onClick={() => select(pages[at - 1]!.id)}
            className={arrow}
          >
            <ChevronLeftIcon className="size-4" />
          </button>
          {phone ? (
            switcherButton
          ) : (
            <Popover open={pagesOpen} onOpenChange={setPagesOpen}>
              <PopoverTrigger render={switcherButton!} />
              <PopoverContent
                aria-label="หน้าของแบบสอบถาม"
                anchor={nav}
                align="start"
                className="max-h-[min(60vh,var(--available-height))] w-(--anchor-width) max-w-90 min-w-70 p-2"
              >
                <PageList pages={pages} current={current} onSelect={select} />
              </PopoverContent>
            </Popover>
          )}
          <button
            type="button"
            aria-label="หน้าถัดไป"
            disabled={at >= pages.length - 1}
            onClick={() => select(pages[at + 1]!.id)}
            className={arrow}
          >
            <ChevronRightIcon className="size-4" />
          </button>
        </nav>
      ) : (
        <span className="flex-1" />
      )}
      {worst ? (
        <Button
          size="sm"
          variant="outline"
          className={`shrink-0 rounded-full ${PILL_TONE[worst]}`}
          aria-haspopup="dialog"
          aria-label={`${issuesTitle(formIssues)} ${formIssues.length}`}
          title={`${issuesTitle(formIssues)} ${formIssues.length}`}
          onClick={() => setIssuesOpen(true)}
        >
          {SEVERITY_ICON[worst]}
          <span className="sm:hidden" aria-hidden>
            {issuesShort(formIssues)} {formIssues.length}
          </span>
          <span className="hidden sm:inline">
            {issuesTitle(formIssues)} {formIssues.length}
          </span>
        </Button>
      ) : null}

      {phone ? (
        <Sheet open={pagesOpen} onOpenChange={setPagesOpen} title="หน้า">
          {current ? (
            <div className="pb-[max(1rem,env(safe-area-inset-bottom))]">
              <PageList pages={pages} current={current} onSelect={select} />
            </div>
          ) : null}
        </Sheet>
      ) : null}
      <Sheet
        open={issuesOpen}
        onOpenChange={setIssuesOpen}
        title={`${issuesTitle(formIssues)} · ${formIssues.length}`}
      >
        <ReadinessRow readiness={readiness} />
        <IssueList issues={formIssues} />
      </Sheet>
    </div>
  );
}
