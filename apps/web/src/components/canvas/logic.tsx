import { stripRichText, type Form, type Question } from "@coforms/engine";
import { Tooltip, TooltipContent, TooltipTrigger } from "@coforms/ui/components/tooltip";

import { formatCondition } from "@/lib/messages";

/** A condition in Thai; the raw CEL shows on hover and keyboard focus. */
export function ConditionChip({
  form,
  label,
  source,
}: {
  form: Form;
  label: string;
  source: string;
}) {
  const { text, raw } = formatCondition(form, source);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className="max-w-full rounded-md border border-dashed bg-muted/50 px-2 py-0.5 text-left text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          />
        }
      >
        <span className="text-muted-foreground">{label} </span>
        {text}
      </TooltipTrigger>
      <TooltipContent className="font-mono">{raw}</TooltipContent>
    </Tooltip>
  );
}

/** The id and conditions of any item or section (questions also show `required_if`). */
export function QuestionLogic({
  form,
  q,
}: {
  form: Form;
  q: { id: string; show_if?: string; required_if?: string };
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 font-sans">
      <code className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{q.id}</code>
      {q.show_if ? <ConditionChip form={form} label="แสดงเมื่อ" source={q.show_if} /> : null}
      {q.required_if ? (
        <ConditionChip form={form} label="ต้องตอบเมื่อ" source={q.required_if} />
      ) : null}
    </div>
  );
}

/** Questions the current answers hide; the renderer collapses them, so the admin reads them here. */
export function HiddenQuestions({ form, questions }: { form: Form; questions: Question[] }) {
  if (questions.length === 0) return null;
  return (
    <section aria-label="คำถามที่ซ่อนอยู่" className="space-y-2 rounded-lg border border-dashed p-3">
      <h2 className="text-sm font-medium text-muted-foreground">ซ่อนอยู่ตอนนี้ ({questions.length})</h2>
      <ul className="space-y-2">
        {questions.map((q) => (
          <li key={q.id} className="space-y-1 opacity-60">
            <p className="text-sm">{stripRichText(q.title)}</p>
            <QuestionLogic form={form} q={q} />
          </li>
        ))}
      </ul>
    </section>
  );
}
