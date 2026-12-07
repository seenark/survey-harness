import type { Issue, Question } from "@survey-harness/engine";
import { Button } from "@survey-harness/ui/components/button";

import type { DraftStatus } from "@/lib/preview";
import type { FormDetail } from "@/lib/forms";

const SEVERITY_STYLES: Record<Issue["severity"], string> = {
  error: "border-destructive/40 bg-destructive/10 text-destructive",
  warning: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  suggestion: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
};

function IssueLine({ issue }: { issue: Issue }) {
  return (
    <li className={`border px-2 py-1.5 text-xs ${SEVERITY_STYLES[issue.severity]}`}>
      <span className="font-semibold uppercase">{issue.severity}</span>
      {issue.location.optionValue ? (
        <span className="font-mono"> [{issue.location.optionValue}]</span>
      ) : null}
      {": "}
      {issue.message}
      {issue.suggested_fix.description ? (
        <span className="mt-0.5 block opacity-80">Fix: {issue.suggested_fix.description}</span>
      ) : null}
    </li>
  );
}

function Condition({ label, source }: { label: string; source: string | undefined }) {
  if (!source) return null;
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      {label} <code className="bg-muted px-1 py-0.5 font-mono">{source}</code>
    </p>
  );
}

type Props = {
  document: FormDetail["document"];
  status: DraftStatus | null;
  highlighted: ReadonlySet<string>;
  onComment: (questionId: string) => void;
};

function QuestionNode({
  question,
  depth,
  issues,
  highlighted,
  onComment,
}: {
  question: Question;
  depth: number;
  issues: Issue[];
  highlighted: ReadonlySet<string>;
  onComment: (questionId: string) => void;
}) {
  const own = issues.filter((i) => i.location.questionId === question.id);
  const isNew = highlighted.has(question.id);
  return (
    <div className={depth > 0 ? "mt-2 ml-5 border-l-2 pl-3" : "mt-3"}>
      <div
        data-question-id={question.id}
        className={`border p-3 transition-colors duration-1000 ${
          isNew ? "border-amber-500 bg-amber-500/15" : "border-border bg-transparent"
        }`}
      >
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm font-medium">
            {question.title}
            {question.required ? <span className="text-destructive"> *</span> : null}
          </p>
          <span className="flex shrink-0 items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">
              {question.id} · {question.type}
            </span>
            <Button variant="ghost" size="xs" onClick={() => onComment(question.id)}>
              Comment
            </Button>
          </span>
        </div>
        {question.description ? (
          <p className="mt-1 text-xs text-muted-foreground">{question.description}</p>
        ) : null}
        {"options" in question && Array.isArray(question.options) ? (
          <ul className="mt-2 space-y-1 text-xs">
            {question.options.map((option: { value: string; label: string; show_if?: string }) => (
              <li key={option.value}>
                {option.label}
                <span className="ml-2 font-mono text-muted-foreground">{option.value}</span>
                <Condition label="shown when" source={option.show_if} />
              </li>
            ))}
          </ul>
        ) : null}
        <Condition label="shown when" source={question.show_if} />
        <Condition label="required when" source={question.required_if} />
        {own.length > 0 ? (
          <ul className="mt-2 space-y-1">
            {own.map((issue, i) => (
              <IssueLine key={`${issue.code}-${i}`} issue={issue} />
            ))}
          </ul>
        ) : null}
      </div>
      {question.children?.map((child) => (
        <QuestionNode
          key={child.id}
          question={child}
          depth={depth + 1}
          issues={issues}
          highlighted={highlighted}
          onComment={onComment}
        />
      ))}
    </div>
  );
}

export function StructureTab({ document, status, highlighted, onComment }: Props) {
  const issues = status?.issues ?? [];
  const formLevel = issues.filter((i) => !i.location.questionId);
  return (
    <div>
      {formLevel.length > 0 ? (
        <ul className="mb-4 space-y-1">
          {formLevel.map((issue, i) => (
            <IssueLine key={`${issue.code}-${i}`} issue={issue} />
          ))}
        </ul>
      ) : null}
      {document.sections.map((section) => (
        <section key={section.id} className="mb-6">
          <h2 className="text-sm font-semibold">
            {section.title}{" "}
            <span className="font-mono text-xs text-muted-foreground">{section.id}</span>
          </h2>
          {section.questions.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">No questions yet.</p>
          ) : (
            section.questions.map((q) => (
              <QuestionNode
                key={q.id}
                question={q}
                depth={0}
                issues={issues}
                highlighted={highlighted}
                onComment={onComment}
              />
            ))
          )}
        </section>
      ))}
    </div>
  );
}
