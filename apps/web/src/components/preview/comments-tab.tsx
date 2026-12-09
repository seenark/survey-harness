import { walkQuestions } from "@survey-harness/engine";
import { Button } from "@survey-harness/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@survey-harness/ui/components/empty";
import { Textarea } from "@survey-harness/ui/components/textarea";
import { CheckIcon, MessageSquareIcon, SendIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { formatWhen, fullDate } from "@/lib/format";
import type { FormDetail } from "@/lib/forms";
import { postComment, resolveComment, type CommentItem } from "@/lib/preview";

type Props = {
  formId: string;
  document: FormDetail["document"];
  comments: CommentItem[];
  /** Question the box is aimed at (set by the Comment button in the Structure tab). */
  targetQuestionId: string | null;
  onChanged: () => void;
};

function CommentRow({ comment, onResolve }: { comment: CommentItem; onResolve?: () => void }) {
  return (
    <li className="rounded-lg border bg-card p-3 text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
          {comment.kind === "wrong_path" ? "wrong path" : (comment.questionId ?? "general")}
          {comment.kind === "wrong_path" && comment.questionId ? ` · ${comment.questionId}` : ""}
        </span>
        {onResolve ? (
          <Button variant="outline" size="xs" onClick={onResolve}>
            <CheckIcon />
            Mark resolved
          </Button>
        ) : null}
      </div>
      <p className="mt-1 whitespace-pre-wrap">{comment.body}</p>
      <time
        className="mt-1 block text-xs text-muted-foreground"
        dateTime={comment.createdAt}
        title={fullDate(comment.createdAt)}
      >
        {formatWhen(comment.createdAt)}
      </time>
      {comment.resolution ? (
        <p className="mt-1 text-xs text-muted-foreground">Resolution: {comment.resolution}</p>
      ) : null}
    </li>
  );
}

export function CommentsTab({ formId, document, comments, targetQuestionId, onChanged }: Props) {
  const questions = useMemo(() => {
    const list: { id: string; title: string }[] = [];
    walkQuestions(document, (q) => list.push({ id: q.id, title: q.title }));
    return list;
  }, [document]);
  const [questionId, setQuestionId] = useState(targetQuestionId ?? "");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (targetQuestionId) setQuestionId(targetQuestionId);
  }, [targetQuestionId]);

  const open = comments.filter((c) => c.status === "open");
  const resolved = comments.filter((c) => c.status === "resolved");

  const submit = async () => {
    if (!body.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await postComment(formId, {
        body: body.trim(),
        questionId: questionId || undefined,
      });
      setBody("");
      onChanged();
    } catch {
      setError("Could not save the comment.");
    } finally {
      setBusy(false);
    }
  };

  const resolve = async (id: string) => {
    try {
      await resolveComment(formId, id);
      onChanged();
    } catch {
      setError("Could not resolve the comment.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2 rounded-lg border bg-card p-3">
        <select
          aria-label="Comment on"
          className="h-8 w-full rounded-md border bg-background px-2 text-xs outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
          value={questionId}
          onChange={(e) => setQuestionId(e.target.value)}
        >
          <option value="">General (whole form)</option>
          {questions.map((q) => (
            <option key={q.id} value={q.id}>
              {q.id} — {q.title}
            </option>
          ))}
        </select>
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="What should change? Then tell your AI: “fix per comments”."
        />
        <div className="flex items-center gap-3">
          <Button size="sm" disabled={busy || !body.trim()} onClick={submit}>
            <SendIcon />
            Add comment
          </Button>
          {error ? <span className="text-xs text-destructive">{error}</span> : null}
        </div>
      </div>

      <section>
        <h3 className="mb-2 text-sm font-medium">Open ({open.length})</h3>
        {open.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MessageSquareIcon />
              </EmptyMedia>
              <EmptyTitle>No open comments</EmptyTitle>
              <EmptyDescription>
                Note what should change above, then tell your AI: “fix per comments”.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="space-y-2">
            {open.map((c) => (
              <CommentRow key={c.id} comment={c} onResolve={() => void resolve(c.id)} />
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3 className="mb-2 text-sm font-medium">Resolved ({resolved.length})</h3>
        {resolved.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nothing resolved yet.</p>
        ) : (
          <ul className="space-y-2 opacity-70">
            {resolved.map((c) => (
              <CommentRow key={c.id} comment={c} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
