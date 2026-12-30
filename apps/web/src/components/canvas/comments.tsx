import { Button } from "@coforms/ui/components/button";
import { Sheet } from "@coforms/ui/components/sheet";
import { Textarea } from "@coforms/ui/components/textarea";
import { CheckIcon, PlayIcon, SendIcon } from "lucide-react";
import { useState } from "react";

import { formatWhen, fullDate } from "@/lib/format";
import { postComment, resolveComment, type CommentItem } from "@/lib/form-live";
import { formatRefusal } from "@/lib/messages";

/** Write a comment on one question, or on the whole form when `questionId` is null. */
function CommentBox({
  formId,
  questionId,
  onSaved,
}: {
  formId: string;
  questionId: string | null;
  onSaved: () => void;
}) {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await postComment(formId, { body: body.trim(), questionId: questionId ?? undefined });
      setBody("");
      onSaved();
    } catch (e) {
      setError(formatRefusal((e as Error).cause, "บันทึกความคิดเห็นไม่สำเร็จ"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (body.trim() && !busy) void submit();
      }}
    >
      <Textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="อยากให้แก้อะไร แล้วบอกผู้ช่วย AI ว่า “แก้ตามความเห็น”"
        aria-label="ความคิดเห็น"
        rows={3}
        autoFocus
      />
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={busy || !body.trim()}>
          <SendIcon />
          {busy ? "กำลังส่ง…" : "ส่งความคิดเห็น"}
        </Button>
        {error ? (
          <span role="alert" className="text-xs text-destructive">
            {error}
          </span>
        ) : null}
      </div>
    </form>
  );
}

export function QuestionCommentSheet({
  formId,
  question,
  onClose,
  onSaved,
}: {
  formId: string;
  question: { id: string; title: string } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Sheet
      open={question !== null}
      onOpenChange={(open) => !open && onClose()}
      title="ความคิดเห็นต่อข้อนี้"
      description={question?.title}
    >
      {question ? (
        <CommentBox
          formId={formId}
          questionId={question.id}
          onSaved={() => {
            onSaved();
            onClose();
          }}
        />
      ) : null}
    </Sheet>
  );
}

function CommentRow({
  comment,
  title,
  onGo,
  onReplay,
  onResolve,
}: {
  comment: CommentItem;
  /** Title of the question it points at; null when it is general or the question is gone. */
  title: string | null;
  onGo: (questionId: string) => void;
  onReplay: (answers: Record<string, unknown>) => void;
  onResolve?: () => void;
}) {
  const { questionId, answers } = comment;
  return (
    <li className="space-y-1.5 rounded-lg border bg-card p-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 text-xs text-muted-foreground">
          {comment.kind === "wrong_path" ? <span className="font-medium">ตรงนี้ผิด · </span> : null}
          {questionId && title ? (
            <button
              type="button"
              onClick={() => onGo(questionId)}
              className="underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {title}
            </button>
          ) : (
            "ทั้งฟอร์ม"
          )}
        </div>
        {onResolve ? (
          <Button variant="outline" size="xs" onClick={onResolve}>
            <CheckIcon />
            แก้แล้ว
          </Button>
        ) : null}
      </div>
      <p className="whitespace-pre-wrap">{comment.body}</p>
      <div className="flex items-center gap-3">
        <time
          className="text-xs text-muted-foreground"
          dateTime={comment.createdAt}
          title={fullDate(comment.createdAt)}
        >
          {formatWhen(comment.createdAt)}
        </time>
        {comment.kind === "wrong_path" && answers ? (
          <Button variant="ghost" size="xs" onClick={() => onReplay(answers)}>
            <PlayIcon />
            เล่นซ้ำ
          </Button>
        ) : null}
      </div>
      {comment.resolution ? (
        <p className="text-xs text-muted-foreground">ผู้ช่วย AI: {comment.resolution}</p>
      ) : null}
    </li>
  );
}

export function CommentsSheet({
  open,
  onClose,
  formId,
  comments,
  titles,
  onGo,
  onReplay,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  formId: string;
  comments: CommentItem[];
  /** Titles of the questions that exist now. */
  titles: ReadonlyMap<string, string>;
  onGo: (questionId: string) => void;
  onReplay: (answers: Record<string, unknown>) => void;
  onChanged: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const openOnes = comments.filter((c) => c.status === "open");
  const resolved = comments.filter((c) => c.status === "resolved");

  async function resolve(id: string) {
    setError(null);
    try {
      await resolveComment(formId, id);
      onChanged();
    } catch (e) {
      setError(formatRefusal((e as Error).cause, "ปิดความคิดเห็นไม่สำเร็จ"));
    }
  }

  const row = (c: CommentItem, onResolve?: () => void) => (
    <CommentRow
      key={c.id}
      comment={c}
      title={c.questionId ? (titles.get(c.questionId) ?? null) : null}
      onGo={(id) => {
        onClose();
        onGo(id);
      }}
      onReplay={(answers) => {
        onReplay(answers);
        onClose();
      }}
      onResolve={onResolve}
    />
  );

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="ความคิดเห็น"
      description="จดสิ่งที่ควรแก้ แล้วบอกผู้ช่วย AI ว่า “แก้ตามความเห็น”"
    >
      <div className="space-y-6">
        <CommentBox formId={formId} questionId={null} onSaved={onChanged} />
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
        <section>
          <h3 className="mb-2 text-sm font-medium">ยังเปิดอยู่ ({openOnes.length})</h3>
          {openOnes.length === 0 ? (
            <p className="text-xs text-muted-foreground">ไม่มีความคิดเห็นค้างอยู่</p>
          ) : (
            <ul className="space-y-2">{openOnes.map((c) => row(c, () => void resolve(c.id)))}</ul>
          )}
        </section>
        {resolved.length > 0 ? (
          <section>
            <h3 className="mb-2 text-sm font-medium">แก้แล้ว ({resolved.length})</h3>
            <ul className="space-y-2 opacity-70">{resolved.map((c) => row(c))}</ul>
          </section>
        ) : null}
      </div>
    </Sheet>
  );
}
