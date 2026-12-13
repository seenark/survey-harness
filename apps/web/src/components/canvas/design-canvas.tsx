import { walkQuestions, type Answers, type Form, type Issue } from "@survey-harness/engine";
import { Button } from "@survey-harness/ui/components/button";
import { Input } from "@survey-harness/ui/components/input";
import { Textarea } from "@survey-harness/ui/components/textarea";
import { Sheet } from "@survey-harness/ui/components/sheet";
import { useRouterState } from "@tanstack/react-router";
import {
  AlertTriangleIcon,
  BookmarkPlusIcon,
  CheckCircle2Icon,
  FlaskConicalIcon,
  MessageSquarePlusIcon,
  MonitorIcon,
  RotateCcwIcon,
  SmartphoneIcon,
  XCircleIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { FormRenderer } from "@/components/form-renderer";
import {
  buildExpectation,
  reportWrongPath,
  saveAsTest,
  submitTestResponse,
} from "@/components/preview/try-api";
import { EmptyState } from "@/components/states";
import { formatIssue, formatSeverity } from "@/lib/messages";

type Device = "mobile" | "desktop";
type Panel = "none" | "save" | "wrong";
type Notice = { tone: "ok" | "error"; text: string };

const SEVERITY_STYLES: Record<Issue["severity"], string> = {
  error: "border-destructive/40 bg-destructive/10 text-destructive",
  warning: "border-warning/40 bg-warning/10 text-foreground",
  suggestion: "border-info/40 bg-info/10 text-foreground",
};

const NETWORK_ERROR = "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้";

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
export function DesignCanvas({
  formId,
  document,
  issues,
  highlighted,
}: {
  formId: string;
  document: Form;
  issues: Issue[];
  highlighted: ReadonlySet<string>;
}) {
  const [device, setDevice] = useState<Device>("desktop");
  const [raw, setRaw] = useState<Answers>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [panel, setPanel] = useState<Panel>("none");
  const [testName, setTestName] = useState("");
  const [wrongNote, setWrongNote] = useState("");
  const [busy, setBusy] = useState(false);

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

  // Readiness sheet links land here as #q-<id>: scroll to the question and flash it once.
  const hash = useRouterState({ select: (s) => s.location.hash });
  const flashed = useRef<string | null>(null);
  useEffect(() => {
    if (!hash.startsWith("q-") || flashed.current === hash) return;
    if (!globalThis.document.getElementById(hash)) return;
    flashed.current = hash;
    flash(hash.slice(2), true);
  }, [hash]);

  // Questions the AI just changed flash too, so the admin sees what moved.
  useEffect(() => {
    for (const id of highlighted) flash(id, false);
  }, [highlighted]);

  const reset = () => {
    setRaw({});
    setErrors({});
    setNotice(null);
    setPanel("none");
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
        // message is null when there are field errors; those show in the form's own summary.
        setNotice(outcome.message ? { tone: "error", text: outcome.message } : null);
      }
    } catch {
      setNotice({ tone: "error", text: NETWORK_ERROR });
    } finally {
      setSubmitting(false);
    }
  }

  async function save() {
    setBusy(true);
    setNotice(null);
    try {
      const name = testName.trim();
      const result = await saveAsTest(formId, {
        name,
        answers,
        expect: buildExpectation(document, answers),
      });
      if (result.ok) {
        setNotice({
          tone: result.passed ? "ok" : "error",
          text: `บันทึกกรณีทดสอบ “${name}” แล้ว — ${result.passed ? "ผ่าน" : "ไม่ผ่าน"}`,
        });
        setTestName("");
        setPanel("none");
      } else {
        setNotice({ tone: "error", text: result.message });
      }
    } catch {
      setNotice({ tone: "error", text: NETWORK_ERROR });
    } finally {
      setBusy(false);
    }
  }

  async function reportWrong() {
    setBusy(true);
    setNotice(null);
    try {
      const result = await reportWrongPath(formId, { body: wrongNote.trim(), answers });
      if (result.ok) {
        setNotice({
          tone: "ok",
          text: "บันทึกแล้ว บอกผู้ช่วย AI ให้ “แก้ตามความเห็น” แล้วจะเห็นเส้นทางนี้",
        });
        setWrongNote("");
        setPanel("none");
      } else {
        setNotice({ tone: "error", text: result.message });
      }
    } catch {
      setNotice({ tone: "error", text: NETWORK_ERROR });
    } finally {
      setBusy(false);
    }
  }

  if (document.sections.length === 0 || document.sections.every((s) => s.questions.length === 0)) {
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
    <div className="space-y-4">
      <div className="sticky top-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-b bg-background/90 px-4 py-2 backdrop-blur">
        <div className="flex gap-1" role="group" aria-label="ความกว้างหน้าจอ">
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
        <div className="ml-auto flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setPanel("save")}>
            <BookmarkPlusIcon />
            บันทึกเป็นกรณีทดสอบ
          </Button>
          <Button size="sm" variant="outline" onClick={() => setPanel("wrong")}>
            <AlertTriangleIcon />
            ตรงนี้ผิด
          </Button>
          <Button size="sm" variant="ghost" onClick={reset}>
            <RotateCcwIcon />
            เริ่มใหม่
          </Button>
        </div>
      </div>

      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <FlaskConicalIcon aria-hidden className="size-4 shrink-0 text-warning" />
        โหมดทดลอง — คำตอบที่ส่งจะเป็นคำตอบทดสอบ
      </p>

      {notice ? (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm text-foreground ${
            notice.tone === "error"
              ? "border-destructive/40 bg-destructive/10"
              : "border-success/40 bg-success/10"
          }`}
        >
          {notice.tone === "error" ? (
            <XCircleIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
          ) : (
            <CheckCircle2Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
          )}
          {notice.text}
        </p>
      ) : null}

      {formLevel.length > 0 ? (
        <ul className="space-y-1.5">
          {formLevel.map((issue, i) => (
            <IssueNote key={`${issue.code}-${i}`} issue={issue} />
          ))}
        </ul>
      ) : null}

      <div className="overflow-hidden rounded-lg border">
        <FormRenderer
          form={document}
          answers={answers}
          onChange={(next) => {
            setRaw(next);
            setErrors({});
          }}
          errors={errors}
          onSubmit={submit}
          submitting={submitting}
          device={device}
          renderQuestionExtras={(q) => {
            const list = issuesByQuestion.get(q.id);
            return list ? (
              <ul className="mt-4 space-y-1.5 font-sans">
                {list.map((issue, i) => (
                  <IssueNote key={`${issue.code}-${i}`} issue={issue} />
                ))}
              </ul>
            ) : null;
          }}
        />
      </div>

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
            onChange={(e) => setTestName(e.target.value)}
            placeholder="ตั้งชื่อ เช่น “ให้ 2 ดาวแล้วถามว่าเกิดอะไรขึ้น”"
            aria-label="ชื่อกรณีทดสอบ"
            autoFocus
          />
          <Button type="submit" disabled={busy || !testName.trim()}>
            <BookmarkPlusIcon />
            {busy ? "กำลังบันทึก…" : "บันทึก"}
          </Button>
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
          <Button type="submit" disabled={busy || !wrongNote.trim()}>
            <MessageSquarePlusIcon />
            {busy ? "กำลังส่ง…" : "ส่ง"}
          </Button>
        </form>
      </Sheet>
    </div>
  );
}
