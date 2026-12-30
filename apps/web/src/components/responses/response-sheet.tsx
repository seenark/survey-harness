import { stripRichText } from "@coforms/engine";
import { Sheet } from "@coforms/ui/components/sheet";
import { useEffect, useState } from "react";

import { SkeletonText, InlineError } from "@/components/states";

import {
  answerText,
  fetchResponse,
  formatSubmitted,
  type ResponseAnswer,
  type ResponseDetail,
} from "./responses-api";

function Answer({ a }: { a: ResponseAnswer }) {
  const files = a.files ?? [];
  return (
    <div className="flex flex-col gap-1" style={{ paddingLeft: `${a.depth * 16}px` }}>
      <dt className="text-xs text-muted-foreground">{stripRichText(a.title)}</dt>
      <dd className="text-sm break-words whitespace-pre-wrap">
        {a.signatureUrl ? (
          // Drawings are black ink on a transparent ground, so they need white in dark mode too.
          <img
            src={a.signatureUrl}
            alt="ลายเซ็น"
            className="max-h-40 max-w-full rounded-md border bg-white"
          />
        ) : (
          answerText(a)
        )}
        {files.length ? (
          <span className="mt-1 flex flex-wrap gap-2">
            {files.map((f) =>
              f.contentType.startsWith("image/") ? (
                <a key={f.fileId} href={f.url} target="_blank" rel="noreferrer">
                  <img
                    src={f.url}
                    alt={f.filename}
                    loading="lazy"
                    className="size-24 rounded-md border object-cover"
                  />
                </a>
              ) : (
                <a
                  key={f.fileId}
                  href={f.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {f.filename}
                </a>
              ),
            )}
          </span>
        ) : null}
      </dd>
    </div>
  );
}

function Detail({ detail }: { detail: ResponseDetail }) {
  const groups: { title: string | null; items: ResponseAnswer[] }[] = [];
  for (const a of detail.answers) {
    if (!a.text.trim() && !a.files?.length) continue;
    const last = groups.at(-1);
    if (last && last.title === a.sectionTitle) last.items.push(a);
    else groups.push({ title: a.sectionTitle, items: [a] });
  }
  if (!groups.length) return <p className="text-sm text-muted-foreground">ไม่มีคำตอบ</p>;
  return (
    <div className="flex flex-col gap-5">
      {groups.map((g, i) => (
        <section key={i} className="flex flex-col gap-3">
          {g.title ? <h3 className="text-sm font-medium">{stripRichText(g.title)}</h3> : null}
          <dl className="flex flex-col gap-3">
            {g.items.map((a) => (
              <Answer key={a.questionId} a={a} />
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

export function ResponseSheet({
  formId,
  responseId,
  onClose,
}: {
  formId: string;
  responseId: string | null;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<ResponseDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!responseId) return;
    let live = true;
    setDetail(null);
    setFailed(false);
    fetchResponse(formId, responseId)
      .then((d) => live && setDetail(d))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [formId, responseId, attempt]);

  return (
    <Sheet
      open={responseId !== null}
      onOpenChange={(o) => !o && onClose()}
      title="คำตอบ"
      description={
        detail ? `เวอร์ชัน ${detail.version} · ${formatSubmitted(detail.submittedAt)}` : undefined
      }
    >
      {failed ? (
        <InlineError message="โหลดคำตอบไม่สำเร็จ" onRetry={() => setAttempt((n) => n + 1)} />
      ) : detail ? (
        <Detail detail={detail} />
      ) : (
        <SkeletonText lines={6} />
      )}
    </Sheet>
  );
}
