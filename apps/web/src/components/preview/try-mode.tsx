import { walkQuestions, type Answers, type Form } from "@survey-harness/engine";
import { Button } from "@survey-harness/ui/components/button";
import { Input } from "@survey-harness/ui/components/input";
import { Textarea } from "@survey-harness/ui/components/textarea";
import {
  AlertTriangleIcon,
  BookmarkPlusIcon,
  CheckCircle2Icon,
  FlaskConicalIcon,
  MonitorIcon,
  RotateCcwIcon,
  SmartphoneIcon,
  XCircleIcon,
} from "lucide-react";
import { useMemo, useState } from "react";

import { FormRenderer } from "@/components/form-renderer";
import {
  buildExpectation,
  reportWrongPath,
  saveAsTest,
  submitTestResponse,
} from "@/components/preview/try-api";

type Device = "mobile" | "desktop";
type Panel = "none" | "save" | "wrong";
type Notice = { tone: "ok" | "error"; text: string };

/** Walks the Draft as a respondent would; nothing here reaches the real Responses. */
export function TryMode({ formId, document }: { formId: string; document: Form }) {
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
        setNotice({
          tone: "ok",
          text: "Test response saved. It is not counted as a real response.",
        });
      } else {
        setErrors(outcome.errors);
        // message is null when there are field errors; those show in the form's own summary.
        setNotice(outcome.message ? { tone: "error", text: outcome.message } : null);
      }
    } catch {
      setNotice({ tone: "error", text: "Could not reach the server." });
    } finally {
      setSubmitting(false);
    }
  }

  async function save() {
    setBusy(true);
    setNotice(null);
    try {
      const result = await saveAsTest(formId, {
        name: testName.trim(),
        answers,
        expect: buildExpectation(document, answers),
      });
      if (result.ok) {
        setNotice({
          tone: "ok",
          text: `Saved test "${testName.trim()}" (${result.passed ? "passing" : "failing"}).`,
        });
        setTestName("");
        setPanel("none");
      } else {
        setNotice({ tone: "error", text: result.message });
      }
    } catch {
      setNotice({ tone: "error", text: "Could not reach the server." });
    } finally {
      setBusy(false);
    }
  }

  async function reportWrong() {
    setBusy(true);
    setNotice(null);
    try {
      const result = await reportWrongPath(formId, {
        body: wrongNote.trim(),
        answers,
      });
      if (result.ok) {
        setNotice({
          tone: "ok",
          text: "Recorded. Ask your AI to 'fix per comments' and it will see this path.",
        });
        setWrongNote("");
        setPanel("none");
      } else {
        setNotice({ tone: "error", text: result.message });
      }
    } catch {
      setNotice({ tone: "error", text: "Could not reach the server." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div
        role="status"
        className="flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm text-foreground"
      >
        <FlaskConicalIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
        <p>
          <strong className="font-medium">Test mode.</strong> Submitting creates a Test response. It
          is kept apart from real Responses and is discarded when you publish.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1" role="group" aria-label="Device">
          {(["desktop", "mobile"] as const).map((d) => (
            <Button
              key={d}
              size="sm"
              variant={device === d ? "secondary" : "ghost"}
              aria-pressed={device === d}
              onClick={() => setDevice(d)}
            >
              {d === "desktop" ? <MonitorIcon /> : <SmartphoneIcon />}
              {d === "desktop" ? "Desktop" : "Mobile"}
            </Button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setPanel(panel === "save" ? "none" : "save")}
          >
            <BookmarkPlusIcon />
            Save as test
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setPanel(panel === "wrong" ? "none" : "wrong")}
          >
            <AlertTriangleIcon />
            This is wrong
          </Button>
          <Button size="sm" variant="ghost" onClick={reset}>
            <RotateCcwIcon />
            Reset
          </Button>
        </div>
      </div>

      {panel === "save" ? (
        <form
          className="flex gap-2 rounded-lg border bg-card p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (testName.trim() && !busy) void save();
          }}
        >
          <Input
            value={testName}
            onChange={(e) => setTestName(e.target.value)}
            placeholder="Name this test, e.g. 'rating 2 asks what went wrong'"
            aria-label="Test name"
            autoFocus
          />
          <Button type="submit" size="sm" disabled={busy || !testName.trim()}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </form>
      ) : null}

      {panel === "wrong" ? (
        <form
          className="space-y-2 rounded-lg border bg-card p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (wrongNote.trim() && !busy) void reportWrong();
          }}
        >
          <Textarea
            value={wrongNote}
            onChange={(e) => setWrongNote(e.target.value)}
            placeholder="What should have happened with these answers?"
            aria-label="What is wrong"
            rows={3}
            autoFocus
          />
          <Button type="submit" size="sm" disabled={busy || !wrongNote.trim()}>
            {busy ? "Sending…" : "Send"}
          </Button>
        </form>
      ) : null}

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
        />
      </div>
    </div>
  );
}
