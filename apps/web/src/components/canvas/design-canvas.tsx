import {
  isQuestion,
  simulate,
  stripRichText,
  walkItems,
  walkQuestions,
  type Answers,
  type Form,
  type Issue,
  type Question,
} from "@coforms/engine";
import { Button } from "@coforms/ui/components/button";
import { Input } from "@coforms/ui/components/input";
import { Textarea } from "@coforms/ui/components/textarea";
import { Sheet } from "@coforms/ui/components/sheet";
import { crossFade, springs } from "@coforms/ui/lib/motion";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  AlertTriangleIcon,
  ArrowDownIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  BookmarkPlusIcon,
  CheckCircle2Icon,
  FlaskConicalIcon,
  MessageSquareIcon,
  MessageSquarePlusIcon,
  MoreHorizontalIcon,
  MonitorIcon,
  RotateCcwIcon,
  SmartphoneIcon,
  WorkflowIcon,
  XCircleIcon,
} from "lucide-react";
import { animate, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@coforms/ui/components/dropdown-menu";
import { CommentsSheet, QuestionCommentSheet } from "@/components/canvas/comments";
import { ConditionChip, HiddenQuestions, QuestionLogic } from "@/components/canvas/logic";
import { OutlineBar, OutlinePanel, buildOutline } from "@/components/canvas/canvas-outline";
import { EditableText, LostTexts, OptionLabelEdit } from "@/components/canvas/text-editing";
import { RichText } from "@/components/rich-text";
import { FormRenderer, type Block } from "@/components/form-renderer";
import type { FileMeta } from "@/components/form-renderer/file-field";
import type { FieldError } from "@/components/form-renderer/strings";
import { buildExpectation, reportWrongPath, saveAsTest, submitTestResponse } from "@/lib/try-api";
import { EmptyState } from "@/components/states";
import { formatIssue, formatSeverity } from "@/lib/messages";
import type { CommentItem, DraftStatus } from "@/lib/form-live";

type Device = "mobile" | "desktop";
type Panel = "none" | "save" | "wrong";
type Notice = { tone: "ok" | "error"; text: string };

const SEVERITY_STYLES: Record<Issue["severity"], string> = {
  error: "border-destructive/40 bg-destructive/10 text-destructive",
  warning: "border-warning/40 bg-warning/10 text-foreground",
  suggestion: "border-info/40 bg-info/10 text-foreground",
};

const NETWORK_ERROR = "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้";
const LOGIC_KEY = "design.logic";

/** Keeps an outcome that appears under the submit button on screen. */
const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

function SheetError({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  ) : null;
}

function IssueNote({ issue }: { issue: Issue }) {
  const { title, fix } = formatIssue(issue);
  return (
    <li className={`rounded-md border px-3 py-2 text-sm ${SEVERITY_STYLES[issue.severity]}`}>
      <span className="font-semibold">{formatSeverity(issue.severity)}</span>
      {issue.location.optionValue ? (
        <span className="font-mono"> [{issue.location.optionValue}]</span>
      ) : null}
      {": "}
      {title}
      {fix ? <span className="mt-0.5 block opacity-80">วิธีแก้: {fix}</span> : null}
    </li>
  );
}

const FLASH = [
  { backgroundColor: "color-mix(in srgb, var(--primary) 18%, transparent)" },
  { backgroundColor: "transparent" },
];

function flash(id: string, scroll: boolean) {
  const el = document.getElementById(`q-${id}`);
  if (!el) return;
  if (scroll) el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.animate(FLASH, { duration: 1600, easing: "ease-out" });
}

/** The Draft as a respondent sees it, fillable at once. Submitting creates a Test response. */
/** The text an editable spot currently holds; `form` is the Form's own title. */
function textOf(form: Form, id: string, field: "title" | "description" | "body" | "caption") {
  if (id === "form") return form.title;
  let found: string | undefined = form.sections.find((s) => s.id === id)?.title;
  walkItems(form, (item) => {
    if (item.id === id) found = (item as Record<string, unknown>)[field] as string | undefined;
  });
  return found ?? "";
}

/** The welcome and ending cards are not part of the scrolling form; edit their text here. */
function CardTexts({ form, formId, onSaved }: { form: Form; formId: string; onSaved: () => void }) {
  const ending = form.language === "en" ? "Thank you" : "ขอบคุณ";
  const spots = [
    {
      field: "welcome.title",
      text: form.welcome?.title ?? form.title,
      block: false,
      name: "หัวข้อหน้าต้อนรับ",
    },
    { field: "welcome.body", text: form.welcome?.body ?? "", block: true, name: "ข้อความหน้าต้อนรับ" },
    { field: "ending.title", text: form.ending?.title ?? ending, block: false, name: "หัวข้อหน้าจบ" },
    { field: "ending.body", text: form.ending?.body ?? "", block: true, name: "ข้อความหน้าจบ" },
  ] as const;
  return (
    <section aria-label="หน้าต้อนรับและหน้าจบ" className="grid gap-3 sm:grid-cols-2">
      {spots.map((s) => (
        <div key={s.field} className="rounded-lg border p-3">
          <p className="mb-1 text-xs text-muted-foreground">{s.name}</p>
          <EditableText
            formId={formId}
            edit={{ id: "form", field: s.field }}
            initial={s.text}
            block={s.block}
            label={s.name}
            onSaved={onSaved}
          >
            {s.text ? (
              <RichText md={s.text} mode={s.block ? "block" : "inline"} />
            ) : (
              <span className="text-muted-foreground">เพิ่มข้อความ</span>
            )}
          </EditableText>
        </div>
      ))}
    </section>
  );
}

export function DesignCanvas({
  formId,
  document,
  issues,
  highlighted,
  comments,
  onCommentsChanged,
  status,
  onOpenReadiness,
}: {
  formId: string;
  document: Form;
  issues: Issue[];
  highlighted: ReadonlySet<string>;
  comments: CommentItem[];
  onCommentsChanged: () => void;
  status: DraftStatus | null;
  onOpenReadiness: () => void;
}) {
  const [device, setDevice] = useState<Device>("desktop");
  const [raw, setRaw] = useState<Answers>({});
  const [errors, setErrors] = useState<Record<string, FieldError>>({});
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [panel, setPanel] = useState<Panel>("none");
  const [testName, setTestName] = useState("");
  const [wrongNote, setWrongNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [wrongError, setWrongError] = useState<string | null>(null);
  const [askReplace, setAskReplace] = useState(false);
  // Stand-in files of the Test response: only their names are kept, nothing is uploaded.
  const [files, setFiles] = useState<FileMeta>({});

  async function uploadFile(_questionId: string, file: File) {
    const fileId = `test_${crypto.randomUUID()}`;
    setFiles((prev) => ({ ...prev, [fileId]: { filename: file.name, size: file.size } }));
    return { fileId, filename: file.name };
  }

  // The Draft changes while the admin chats; keep the answers of questions that still exist.
  const answers = useMemo(() => {
    const ids = new Set<string>();
    walkQuestions(document, (q) => ids.add(q.id));
    return Object.fromEntries(Object.entries(raw).filter(([id]) => ids.has(id))) as Answers;
  }, [raw, document]);

  const issuesByQuestion = useMemo(() => {
    const map = new Map<string, Issue[]>();
    for (const i of issues) {
      const id = i.location.questionId;
      if (id) map.set(id, [...(map.get(id) ?? []), i]);
    }
    return map;
  }, [issues]);
  const formLevel = issues.filter((i) => !i.location.questionId);

  // Paged Forms: the page being viewed lives here so it survives live Draft updates.
  const paged = document.layout === "paged" && document.sections.length > 1;
  const [pageId, setPageId] = useState<string>();
  const current = document.sections.find((s) => s.id === pageId)?.id ?? document.sections[0]?.id;
  const currentRef = useRef(current);
  currentRef.current = current;
  // The Section holding each item (and each Section itself), to open the right page before jumping.
  const sectionOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const sec of document.sections) map.set(sec.id, sec.id);
    walkItems(document, (item, { section }) => map.set(item.id, section.id));
    return map;
  }, [document]);
  // A deleted current page hands over to the one that took its place, else the one before.
  const order = useRef<string[]>([]);
  useEffect(() => {
    const ids = document.sections.map((s) => s.id);
    if (pageId && !ids.includes(pageId)) {
      const old = order.current;
      const at = old.indexOf(pageId);
      setPageId(
        old.slice(at + 1).find((id) => ids.includes(id)) ??
          old
            .slice(0, Math.max(at, 0))
            .reverse()
            .find((id) => ids.includes(id)) ??
          ids[0],
      );
    }
    order.current = ids;
  }, [document]);

  // Opens the page holding an item, then scrolls to it and flashes it.
  const [jump, setJump] = useState<{ id: string; scroll: boolean } | null>(null);
  const reveal = (id: string, scroll: boolean) => {
    const section = sectionOf.get(id);
    if (paged && section && section !== currentRef.current) {
      setPageId(section);
      setJump({ id, scroll });
    } else flash(id, scroll);
  };
  useEffect(() => {
    if (!jump || (paged && sectionOf.get(jump.id) !== current)) return;
    flash(jump.id, jump.scroll);
    setJump(null);
  }, [jump, current]);
  const pageNumber = (id: string) =>
    document.sections.findIndex((s) => s.id === sectionOf.get(id)) + 1;

  // Readiness sheet links land here as #q-<id>: open its page, scroll to the question and flash it.
  // The hash is then cleared, so clicking the same link again is a new navigation and jumps again.
  const hash = useRouterState({ select: (s) => s.location.hash });
  const navigate = useNavigate();
  useEffect(() => {
    if (!hash.startsWith("q-")) return;
    const id = hash.slice(2);
    const here = !paged || sectionOf.get(id) === current;
    if (!sectionOf.has(id) || (here && !globalThis.document.getElementById(hash))) return;
    reveal(id, true);
    void navigate({ to: ".", hash: "", replace: true, resetScroll: false });
  }, [hash]);

  // Questions the AI just changed: ease in and glow when in view; never scroll by itself.
  // Off screen (or on another page), offer a chip that jumps there on request.
  type Away = { id: string; dir: "up" | "down" | "page" };
  const reduced = useReducedMotion();
  const [offscreen, setOffscreen] = useState<Away | null>(null);
  useEffect(() => {
    let away: Away | null = null;
    for (const id of highlighted) {
      const section = sectionOf.get(id);
      if (paged && section && section !== currentRef.current) {
        away ??= { id, dir: "page" };
        continue;
      }
      const el = globalThis.document.getElementById(`q-${id}`);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom > headerBottomRef.current && r.top < window.innerHeight) {
        void animate(
          el,
          reduced ? { opacity: [0, 1] } : { opacity: [0, 1], y: [12, 0] },
          reduced ? crossFade : springs.default,
        );
        flash(id, false);
      } else if (!away) {
        away = { id, dir: r.top < headerBottomRef.current ? "up" : "down" };
      }
    }
    if (away) setOffscreen(away);
  }, [highlighted]);
  // The chip goes away once its question is in view or gone.
  const offscreenId = offscreen?.id;
  useEffect(() => {
    if (!offscreenId) return;
    const check = () => {
      const section = sectionOf.get(offscreenId);
      if (paged && section && section !== current) {
        return setOffscreen((prev) =>
          prev && prev.dir !== "page" ? { ...prev, dir: "page" } : prev,
        );
      }
      const el = globalThis.document.getElementById(`q-${offscreenId}`);
      const r = el?.getBoundingClientRect();
      const top = headerBottomRef.current;
      if (!r || (r.bottom > top && r.top < window.innerHeight)) return setOffscreen(null);
      const dir = r.top < top ? "up" : "down";
      setOffscreen((prev) => (prev && prev.dir !== dir ? { ...prev, dir } : prev));
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, [offscreenId, current, sectionOf]);

  // Keep the sticky toolbar under the Form home's sticky header.
  const [headerBottom, setHeaderBottom] = useState(0);
  const headerBottomRef = useRef(0);
  useEffect(() => {
    const headers = [...globalThis.document.querySelectorAll("header")].filter(
      (h) => getComputedStyle(h).position === "sticky",
    );
    const measure = () => {
      const bottom = Math.max(
        0,
        ...headers.map((h) => parseFloat(getComputedStyle(h).top) + h.offsetHeight),
      );
      headerBottomRef.current = bottom;
      setHeaderBottom(bottom);
    };
    measure();
    const ro = new ResizeObserver(measure);
    for (const h of headers) ro.observe(h);
    return () => ro.disconnect();
  }, []);

  const [logic, setLogic] = useState(() => globalThis.localStorage?.getItem(LOGIC_KEY) === "1");
  const toggleLogic = (on: boolean) => {
    setLogic(on);
    globalThis.localStorage?.setItem(LOGIC_KEY, on ? "1" : "0");
  };
  // Hidden questions stay readable in logic mode: the renderer collapses them.
  const sim = useMemo(() => simulate(document, answers), [document, answers]);
  const hidden = useMemo(() => {
    if (!logic) return [];
    const visible = new Set(sim.visibleQuestions);
    const out: Question[] = [];
    walkQuestions(document, (q) => {
      if (!visible.has(q.id)) out.push(q);
    });
    return out;
  }, [logic, sim, document]);
  // Options their own show_if hides right now; the renderer omits them, so the admin reads them here.
  const hiddenOptionsOf = (q: Question) => {
    const shown = sim.visibleOptions[q.id];
    if (!shown || !("options" in q)) return [];
    return q.options.filter((o) => !shown.includes(o.value));
  };

  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commenting, setCommenting] = useState<string | null>(null);
  // Every commentable thing: sections, groups, text blocks, images, rows and questions.
  const titles = useMemo(() => {
    const map = new Map<string, string>();
    for (const sec of document.sections) map.set(sec.id, stripRichText(sec.title));
    walkItems(document, (item) => {
      const label = isQuestion(item)
        ? item.title
        : item.type === "group"
          ? item.title
          : item.type === "text_block"
            ? item.body
            : item.type === "image"
              ? item.alt
              : item.id;
      map.set(item.id, stripRichText(label).slice(0, 80) || item.id);
    });
    return map;
  }, [document]);
  const openCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of comments) {
      if (c.status === "open" && c.questionId)
        map.set(c.questionId, (map.get(c.questionId) ?? 0) + 1);
    }
    return map;
  }, [comments]);
  const openTotal = comments.filter((c) => c.status === "open").length;

  const readiness = { status, onOpen: onOpenReadiness };
  const outline = useMemo(
    () =>
      buildOutline({
        form: document,
        issues,
        openComments: comments.filter((c) => c.status === "open"),
        sectionOf,
        visibleSections: sim.visibleSections,
      }),
    [document, sim, issues, comments, sectionOf],
  );

  const reset = () => {
    setRaw({});
    setErrors({});
    setNotice(null);
    setPanel("none");
    setFiles({});
    setSaveError(null);
    setWrongError(null);
    setAskReplace(false);
  };

  async function submit() {
    setSubmitting(true);
    setNotice(null);
    try {
      const outcome = await submitTestResponse(formId, answers);
      if (outcome.ok) {
        setErrors({});
        setNotice({ tone: "ok", text: "บันทึกคำตอบทดสอบแล้ว ไม่นับเป็นคำตอบจริง" });
      } else {
        setErrors(outcome.errors);
        // message is null when there are field errors; those show under their questions.
        setNotice(outcome.message ? { tone: "error", text: outcome.message } : null);
      }
    } catch {
      setNotice({ tone: "error", text: NETWORK_ERROR });
    } finally {
      setSubmitting(false);
    }
  }

  async function save(replace = false) {
    setBusy(true);
    setSaveError(null);
    setAskReplace(false);
    try {
      const name = testName.trim();
      const result = await saveAsTest(formId, {
        name,
        answers,
        expect: buildExpectation(document, answers),
        replace,
      });
      if (result.ok) {
        const show = result.passed ? toast.success : toast.warning;
        show(`บันทึกกรณีทดสอบ “${name}” แล้ว — ${result.passed ? "ผ่าน" : "ไม่ผ่าน"}`);
        setTestName("");
        setPanel("none");
      } else if (result.exists) {
        setAskReplace(true);
      } else {
        setSaveError(result.message);
      }
    } catch {
      setSaveError(NETWORK_ERROR);
    } finally {
      setBusy(false);
    }
  }

  async function reportWrong() {
    setBusy(true);
    setWrongError(null);
    try {
      const result = await reportWrongPath(formId, { body: wrongNote.trim(), answers });
      if (result.ok) {
        toast.success("บันทึกแล้ว บอกผู้ช่วย AI ให้ “แก้ตามความเห็น” แล้วจะเห็นเส้นทางนี้");
        setWrongNote("");
        setPanel("none");
      } else {
        setWrongError(result.message);
      }
    } catch {
      setWrongError(NETWORK_ERROR);
    } finally {
      setBusy(false);
    }
  }

  const pin = (id: string) => {
    const count = openCounts.get(id) ?? 0;
    return (
      <div className="comment-action-row mt-2 font-sans">
        <div className="flex h-7 items-center gap-2">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="comment-action opacity-0 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
            onClick={() => setCommenting(id)}
          >
            <MessageSquarePlusIcon />
            ความคิดเห็น
          </Button>
          {count > 0 ? (
            <button
              type="button"
              aria-label={`ความคิดเห็นที่ยังเปิดอยู่ ${count}`}
              onClick={() => setCommentsOpen(true)}
              className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              <MessageSquareIcon className="size-3" />
              {count}
            </button>
          ) : null}
        </div>
      </div>
    );
  };

  if (document.sections.length === 0 || document.sections.every((s) => s.items.length === 0)) {
    return (
      <div className="space-y-4">
        {formLevel.length > 0 ? (
          <ul className="space-y-1.5">
            {formLevel.map((issue, i) => (
              <IssueNote key={`${issue.code}-${i}`} issue={issue} />
            ))}
          </ul>
        ) : null}
        <EmptyState title="บอกผู้ช่วย AI ให้เพิ่มคำถาม" />
      </div>
    );
  }

  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_20rem] xl:gap-6">
      <div className="min-w-0 space-y-4">
        <div
          className="sticky z-10 -mx-4 flex items-center gap-2 border-b bg-background/90 px-4 py-2 backdrop-blur"
          style={{ top: headerBottom }}
        >
          <div className="hidden gap-1 sm:flex" role="group" aria-label="ความกว้างหน้าจอ">
            {(["desktop", "mobile"] as const).map((d) => (
              <Button
                key={d}
                size="sm"
                variant={device === d ? "secondary" : "ghost"}
                aria-pressed={device === d}
                onClick={() => setDevice(d)}
              >
                {d === "desktop" ? <MonitorIcon /> : <SmartphoneIcon />}
                {d === "desktop" ? "เดสก์ท็อป" : "โทรศัพท์"}
              </Button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button
              size="sm"
              variant={logic ? "secondary" : "ghost"}
              aria-pressed={logic}
              onClick={() => toggleLogic(!logic)}
            >
              <WorkflowIcon />
              แสดงตรรกะ
            </Button>
            <Button size="sm" variant="outline" onClick={() => setCommentsOpen(true)}>
              <MessageSquareIcon />
              ความคิดเห็น ({openTotal})
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="hidden lg:inline-flex"
              onClick={() => setPanel("save")}
            >
              <BookmarkPlusIcon />
              บันทึกเป็นกรณีทดสอบ
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="hidden lg:inline-flex"
              onClick={() => setPanel("wrong")}
            >
              <AlertTriangleIcon />
              ตรงนี้ผิด
            </Button>
            <Button size="sm" variant="ghost" className="hidden lg:inline-flex" onClick={reset}>
              <RotateCcwIcon />
              เริ่มใหม่
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button size="sm" variant="outline" className="lg:hidden" />}
              >
                <MoreHorizontalIcon />
                เพิ่มเติม
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-auto bg-card">
                <DropdownMenuItem onClick={() => setPanel("save")}>
                  <BookmarkPlusIcon />
                  บันทึกเป็นกรณีทดสอบ
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setPanel("wrong")}>
                  <AlertTriangleIcon />
                  ตรงนี้ผิด
                </DropdownMenuItem>
                <DropdownMenuItem onClick={reset}>
                  <RotateCcwIcon />
                  เริ่มใหม่
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <FlaskConicalIcon aria-hidden className="size-4 shrink-0 text-warning" />
          โหมดทดลอง — คำตอบที่ส่งจะเป็นคำตอบทดสอบ
        </p>

        <OutlineBar
          outline={outline}
          paged={paged}
          current={current}
          onSelect={setPageId}
          readiness={readiness}
        />

        <LostTexts form={document} />

        <div className="overflow-hidden rounded-lg border [&_[data-qid]:hover>.comment-action-row_.comment-action]:opacity-100 [&_[data-qid]:has([data-editing])>.comment-action-row]:hidden">
          <FormRenderer
            form={document}
            answers={answers}
            page={paged ? current : undefined}
            onPageChange={setPageId}
            freePages
            onChange={setRaw}
            errors={errors}
            onSubmit={submit}
            submitting={submitting}
            uploadFile={uploadFile}
            files={files}
            removeFile={async (_questionId, fileId) => {
              setFiles(({ [fileId]: _gone, ...rest }) => rest);
            }}
            device={device}
            renderText={(target, node) => {
              const initial = textOf(document, target.id, target.field);
              return (
                <EditableText
                  formId={formId}
                  edit={target}
                  initial={initial}
                  block={target.field === "description" || target.field === "body"}
                  label={stripRichText(initial)}
                  onSaved={onCommentsChanged}
                >
                  {node}
                </EditableText>
              );
            }}
            renderOptionExtras={(q, o) => {
              const opt = "options" in q ? q.options.find((x) => x.value === o.value) : undefined;
              return (
                <>
                  {logic && opt?.show_if ? (
                    <span className="ml-auto">
                      <ConditionChip form={document} label="แสดงเมื่อ" source={opt.show_if} />
                    </span>
                  ) : null}
                  <OptionLabelEdit
                    formId={formId}
                    questionId={q.id}
                    optionValue={o.value}
                    label={o.label}
                    onSaved={onCommentsChanged}
                  />
                </>
              );
            }}
            renderBlockExtras={(block: Block) => {
              const list = issuesByQuestion.get(block.id);
              return (
                <>
                  {logic ? (
                    <div className="mt-2">
                      <QuestionLogic form={document} q={block} />
                    </div>
                  ) : null}
                  {list ? (
                    <ul className="mt-2 space-y-1.5 font-sans">
                      {list.map((issue, i) => (
                        <IssueNote key={`${issue.code}-${i}`} issue={issue} />
                      ))}
                    </ul>
                  ) : null}
                  {pin(block.id)}
                </>
              );
            }}
            renderQuestionExtras={(q) => {
              const list = issuesByQuestion.get(q.id);
              return (
                <>
                  {logic ? (
                    <div className="mt-4 space-y-2">
                      <QuestionLogic form={document} q={q} />
                      {hiddenOptionsOf(q).length > 0 ? (
                        <ul aria-label="ตัวเลือกที่ซ่อนอยู่" className="space-y-1 font-sans opacity-60">
                          {hiddenOptionsOf(q).map((o) => (
                            <li
                              key={o.value}
                              className="flex flex-wrap items-center gap-1.5 text-sm"
                            >
                              <span>{o.label}</span>
                              {o.show_if ? (
                                <ConditionChip form={document} label="แสดงเมื่อ" source={o.show_if} />
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}
                  {list ? (
                    <ul className="mt-4 space-y-1.5 font-sans">
                      {list.map((issue, i) => (
                        <IssueNote key={`${issue.code}-${i}`} issue={issue} />
                      ))}
                    </ul>
                  ) : null}
                  {pin(q.id)}
                </>
              );
            }}
          />
        </div>

        {/* Mounted while empty, so a success that appears inside it is announced. */}
        <div role="status">
          {notice?.tone === "ok" ? (
            <p
              ref={intoView}
              className="flex items-start gap-2 rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm text-foreground"
            >
              <CheckCircle2Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
              {notice.text}
            </p>
          ) : null}
        </div>
        {notice?.tone === "error" ? (
          <p
            ref={intoView}
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-foreground"
          >
            <XCircleIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
            {notice.text}
          </p>
        ) : null}

        <CardTexts form={document} formId={formId} onSaved={onCommentsChanged} />

        {logic ? <HiddenQuestions form={document} questions={hidden} /> : null}

        <QuestionCommentSheet
          formId={formId}
          question={
            commenting ? { id: commenting, title: titles.get(commenting) ?? commenting } : null
          }
          onClose={() => setCommenting(null)}
          onSaved={onCommentsChanged}
        />

        <CommentsSheet
          open={commentsOpen}
          onClose={() => setCommentsOpen(false)}
          formId={formId}
          comments={comments}
          titles={titles}
          onGo={(id) => setTimeout(() => reveal(id, true), 250)}
          onReplay={(a) => {
            setRaw(
              Object.fromEntries(Object.entries(a).filter(([id]) => titles.has(id))) as Answers,
            );
            setErrors({});
            setNotice(null);
          }}
          onChanged={onCommentsChanged}
        />

        {offscreen ? (
          <motion.button
            type="button"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reduced ? crossFade : springs.default}
            onClick={() => {
              reveal(offscreen.id, true);
              setOffscreen(null);
            }}
            className="fixed bottom-20 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none sm:bottom-6"
          >
            {offscreen.dir === "page" ? (
              <ArrowRightIcon className="size-4" />
            ) : offscreen.dir === "up" ? (
              <ArrowUpIcon className="size-4" />
            ) : (
              <ArrowDownIcon className="size-4" />
            )}
            {offscreen.dir === "page"
              ? `มีการแก้ไขใหม่ในหน้า ${pageNumber(offscreen.id)}`
              : `มีการแก้ไขใหม่ ${offscreen.dir === "up" ? "↑" : "↓"}`}
          </motion.button>
        ) : null}

        <Sheet
          open={panel === "save"}
          onOpenChange={(open) => setPanel(open ? "save" : "none")}
          title="บันทึกเป็นกรณีทดสอบ"
          description="เก็บคำตอบชุดนี้ไว้ตรวจว่าแบบสอบถามยังทำงานถูกหลังแก้ไข"
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (testName.trim() && !busy) void save();
            }}
          >
            <Input
              value={testName}
              onChange={(e) => {
                setTestName(e.target.value);
                setAskReplace(false);
                setSaveError(null);
              }}
              placeholder="ตั้งชื่อ เช่น “ให้ 2 ดาวแล้วถามว่าเกิดอะไรขึ้น”"
              aria-label="ชื่อกรณีทดสอบ"
              autoFocus
            />
            <SheetError message={saveError} />
            {askReplace ? (
              <div className="space-y-2">
                <p role="alert" className="text-sm">
                  มีกรณีทดสอบชื่อนี้แล้ว ต้องการแทนที่ไหม
                </p>
                <div className="flex gap-2">
                  <Button type="button" disabled={busy} onClick={() => void save(true)}>
                    แทนที่
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setAskReplace(false)}
                    autoFocus
                  >
                    ยกเลิก
                  </Button>
                </div>
              </div>
            ) : (
              <Button type="submit" disabled={busy || !testName.trim()}>
                <BookmarkPlusIcon />
                {busy ? "กำลังบันทึก…" : "บันทึก"}
              </Button>
            )}
          </form>
        </Sheet>

        <Sheet
          open={panel === "wrong"}
          onOpenChange={(open) => setPanel(open ? "wrong" : "none")}
          title="ตรงนี้ผิด"
          description="บอกว่าคำตอบชุดนี้ควรเกิดอะไรขึ้น ผู้ช่วย AI จะเห็นข้อความนี้"
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (wrongNote.trim() && !busy) void reportWrong();
            }}
          >
            <Textarea
              value={wrongNote}
              onChange={(e) => setWrongNote(e.target.value)}
              placeholder="คำตอบชุดนี้ควรเกิดอะไรขึ้น"
              aria-label="สิ่งที่ผิด"
              rows={4}
              autoFocus
            />
            <SheetError message={wrongError} />
            <Button type="submit" disabled={busy || !wrongNote.trim()}>
              <MessageSquarePlusIcon />
              {busy ? "กำลังส่ง…" : "ส่ง"}
            </Button>
          </form>
        </Sheet>
      </div>
      <OutlinePanel
        outline={outline}
        paged={paged}
        current={current}
        onSelect={setPageId}
        top={headerBottom}
        readiness={readiness}
      />
    </div>
  );
}
