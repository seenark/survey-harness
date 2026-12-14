import { Button } from "@coforms/ui/components/button";
import { Sheet } from "@coforms/ui/components/sheet";
import { Link } from "@tanstack/react-router";
import {
  CheckCircle2Icon,
  ChevronRightIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  RocketIcon,
  XCircleIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import {
  formatBlocker,
  formatIssue,
  formatSeverity,
  formatTestDiff,
  type Blocker,
} from "@/lib/messages";
import type { DraftStatus, Publication } from "@/lib/preview";

type Props = {
  formId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: DraftStatus | null;
  publication: Publication | null;
  refresh: () => void;
};

function TestRow({ test: t }: { test: DraftStatus["tests"]["results"][number] }) {
  return (
    <li className="flex items-start gap-2 p-3">
      {t.passed ? (
        <CheckCircle2Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
      ) : (
        <XCircleIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
      )}
      <div className="min-w-0">
        <p>
          {t.name}
          <span className="sr-only">{t.passed ? " ผ่าน" : " ไม่ผ่าน"}</span>
        </p>
        {t.diff.map((d, i) => (
          <p key={i} className="mt-0.5 text-xs text-muted-foreground">
            {formatTestDiff(d)}
          </p>
        ))}
      </div>
    </li>
  );
}

const chevron = (
  <ChevronRightIcon
    aria-hidden
    className="size-4 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none"
  />
);

function QuestionLinks({
  formId,
  ids,
  close,
}: {
  formId: string;
  ids: string[];
  close: () => void;
}) {
  return (
    <>
      {ids.map((id) => (
        <Link
          key={id}
          to="/forms/$id/design"
          params={{ id: formId }}
          hash={`q-${id}`}
          onClick={close}
          className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-primary underline-offset-4 hover:underline"
        >
          {id}
        </Link>
      ))}
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </section>
  );
}

/** Readiness sheet: blocked, ready or published, opened over any Form sub-page. */
export function ReadinessSheet({
  formId,
  open,
  onOpenChange,
  status,
  publication,
  refresh,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<Blocker[]>([]);
  const [justPublished, setJustPublished] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) {
      setError(null);
      setRefused([]);
      setJustPublished(null);
    }
  }, [open]);

  const base = `/api/forms/${encodeURIComponent(formId)}`;
  const close = () => onOpenChange(false);
  const live = publication?.liveVersion ?? null;

  async function post(path: string) {
    setBusy(true);
    setError(null);
    setRefused([]);
    try {
      const res = await fetch(`${base}${path}`, { method: "POST", credentials: "same-origin" });
      if (res.status === 409) {
        const body: { blockers: Blocker[] } = await res.json();
        setRefused(body.blockers);
        setError("เผยแพร่ไม่ได้ เพราะฟอร์มเปลี่ยนไประหว่างนี้ ยังมีเรื่องที่ต้องแก้:");
      } else if (!res.ok) {
        setError("ทำรายการไม่สำเร็จ ลองอีกครั้ง");
      } else if (path === "/publish") {
        const body: { version: number } = await res.json();
        setJustPublished(body.version);
      }
    } finally {
      setBusy(false);
      refresh();
    }
  }

  async function copy() {
    if (!publication) return;
    await navigator.clipboard.writeText(publication.publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const issues = status?.issues ?? [];
  const nextVersion = (live ?? 0) + 1;
  const blocked = status !== null && !status.publishable;
  const showLink = publication !== null && live !== null;

  const failing = status?.tests.results.filter((t) => !t.passed) ?? [];
  const passing = status?.tests.results.filter((t) => t.passed) ?? [];

  const footer =
    justPublished !== null ? (
      <p className="flex items-center gap-2 text-sm">
        <CheckCircle2Icon aria-hidden className="size-4 text-success" />
        เผยแพร่เป็น v{justPublished} แล้ว
      </p>
    ) : status?.publishable && live !== null && !publication?.draftDiffers ? (
      <p className="flex items-center gap-2 text-sm">
        <CheckCircle2Icon aria-hidden className="size-4 text-success" />
        ฉบับร่างตรงกับ v{live} แล้ว ไม่มีอะไรใหม่ให้เผยแพร่
      </p>
    ) : status?.publishable ? (
      <div className="space-y-2">
        <p className="flex items-center gap-2 text-sm">
          <CheckCircle2Icon aria-hidden className="size-4 text-success" />
          ผ่านการตรวจครบแล้ว ผู้ตอบที่เปิดลิงก์จะเห็นฉบับนี้ทันที
        </p>
        <Button size="lg" className="w-full" disabled={busy} onClick={() => void post("/publish")}>
          <RocketIcon />
          {busy ? "กำลังเผยแพร่…" : `เผยแพร่เป็น v${nextVersion}`}
        </Button>
      </div>
    ) : blocked ? (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <XCircleIcon aria-hidden className="size-4 shrink-0 text-destructive" />
        แก้ {status.blockers.length} เรื่องด้านบนก่อน จึงจะเผยแพร่ได้
      </p>
    ) : null;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={blocked ? "ยังเผยแพร่ไม่ได้" : justPublished ? "เผยแพร่แล้ว" : "พร้อมเผยแพร่"}
      description={live === null ? "ฟอร์มนี้ยังไม่เคยเผยแพร่" : `เวอร์ชันที่เผยแพร่อยู่: v${live}`}
      footer={footer}
    >
      <div className="space-y-5 text-sm">
        {publication?.pending ? (
          <div className="rounded-lg border border-primary/40 bg-primary/10 p-3">
            <p className="flex items-start gap-2">
              <RocketIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>
                <strong>{publication.pending.requestedByLabel}</strong> ขอให้เผยแพร่ฟอร์มนี้
              </span>
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-2"
              disabled={busy}
              onClick={() => void post("/publish/cancel")}
            >
              ยกเลิกคำขอ
            </Button>
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 p-3"
          >
            <p className="text-destructive">{error}</p>
            {refused.length > 0 ? (
              <ul className="mt-1 list-disc pl-5">
                {refused.map((b) => (
                  <li key={b.code}>{formatBlocker(b)}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {blocked ? (
          <Group title="สิ่งที่ยังต้องแก้">
            <ul className="space-y-2">
              {status.blockers.map((b) => (
                <li key={b.code} className="rounded-lg border bg-card p-3">
                  <p>{formatBlocker(b)}</p>
                  {b.params.questionIds?.length ? (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <QuestionLinks formId={formId} ids={b.params.questionIds} close={close} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </Group>
        ) : null}

        {status && status.tests.results.length > 0 ? (
          <Group title={`กรณีทดสอบ: ผ่าน ${passing.length}/${status.tests.results.length}`}>
            {failing.length > 0 ? (
              <ul className="divide-y rounded-lg border">
                {failing.map((t) => (
                  <TestRow key={t.id} test={t} />
                ))}
              </ul>
            ) : null}
            {passing.length > 0 ? (
              <details className="group rounded-lg border">
                <summary className="flex cursor-pointer list-none items-center gap-2 p-3 text-muted-foreground [&::-webkit-details-marker]:hidden">
                  {chevron}
                  <CheckCircle2Icon aria-hidden className="size-4 shrink-0 text-success" />
                  ดูกรณีที่ผ่าน ({passing.length})
                </summary>
                <ul className="divide-y border-t">
                  {passing.map((t) => (
                    <TestRow key={t.id} test={t} />
                  ))}
                </ul>
              </details>
            ) : null}
          </Group>
        ) : null}

        {(["error", "warning", "suggestion"] as const).map((severity) => {
          const group = issues.filter((i) => i.severity === severity);
          if (group.length === 0 || (severity === "error" && !blocked)) return null;
          return (
            <details
              key={severity}
              open={severity === "error"}
              className="group space-y-2 [&_summary::-webkit-details-marker]:hidden"
            >
              <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium">
                {chevron}
                {formatSeverity(severity)} ({group.length})
              </summary>
              <ul className="mt-2 space-y-2">
                {group.map((issue, i) => {
                  const { title, fix } = formatIssue(issue);
                  return (
                    <li key={i} className="rounded-lg border bg-card p-3">
                      <p>{title}</p>
                      {fix ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">วิธีแก้: {fix}</p>
                      ) : null}
                      {issue.location.questionId ? (
                        <div className="mt-1.5">
                          <QuestionLinks
                            formId={formId}
                            ids={[issue.location.questionId]}
                            close={close}
                          />
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </details>
          );
        })}

        {showLink ? (
          <Group title="ลิงก์สาธารณะ">
            <div className="flex items-center gap-2">
              <a
                href={publication.publicUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-w-0 items-center gap-1 text-primary underline-offset-4 hover:underline"
              >
                <span className="truncate">{publication.publicUrl}</span>
                <ExternalLinkIcon aria-hidden className="size-3.5 shrink-0" />
                <span className="sr-only">เปิดในแท็บใหม่</span>
              </a>
              <Button variant="outline" size="sm" className="shrink-0" onClick={() => void copy()}>
                {copied ? <CheckIcon /> : <CopyIcon />}
                {copied ? "คัดลอกแล้ว" : "คัดลอก"}
              </Button>
            </div>
          </Group>
        ) : null}
      </div>
    </Sheet>
  );
}
