import type { Issue, Question } from "@survey-harness/engine";
import { Button } from "@survey-harness/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@survey-harness/ui/components/empty";
import {
  AlignLeftIcon,
  CalendarIcon,
  CheckSquareIcon,
  ChevronDownIcon,
  CircleDotIcon,
  FileUpIcon,
  GaugeIcon,
  GridIcon,
  HashIcon,
  ListOrderedIcon,
  ListTreeIcon,
  MailIcon,
  MessageSquareIcon,
  PenLineIcon,
  PhoneIcon,
  ShieldCheckIcon,
  StarIcon,
  TypeIcon,
  type LucideIcon,
} from "lucide-react";

import type { DraftStatus } from "@/lib/preview";
import type { FormDetail } from "@/lib/forms";
import { formatIssue, formatSeverity } from "@/lib/messages";

const TYPE_ICONS: Record<string, LucideIcon> = {
  text: TypeIcon,
  long_text: AlignLeftIcon,
  number: HashIcon,
  email: MailIcon,
  phone: PhoneIcon,
  datetime: CalendarIcon,
  single_choice: CircleDotIcon,
  multi_choice: CheckSquareIcon,
  dropdown: ChevronDownIcon,
  rating: StarIcon,
  nps: GaugeIcon,
  matrix: GridIcon,
  ranking: ListOrderedIcon,
  consent: ShieldCheckIcon,
  signature: PenLineIcon,
  file_upload: FileUpIcon,
};

const SEVERITY_STYLES: Record<Issue["severity"], string> = {
  error: "border-destructive/40 bg-destructive/10 text-destructive",
  warning: "border-warning/40 bg-warning/10 text-foreground",
  suggestion: "border-info/40 bg-info/10 text-foreground",
};

function IssueLine({ issue }: { issue: Issue }) {
  const { title, fix } = formatIssue(issue);
  return (
    <li className={`rounded-md border px-2.5 py-1.5 text-xs ${SEVERITY_STYLES[issue.severity]}`}>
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

function Condition({ label, source }: { label: string; source: string | undefined }) {
  if (!source) return null;
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      {label}{" "}
      <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">{source}</code>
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
  const Icon = TYPE_ICONS[question.type] ?? ListTreeIcon;
  return (
    <div className={depth > 0 ? "mt-2 ml-4 border-l-2 pl-3 sm:ml-5" : "mt-3"}>
      <div
        id={`q-${question.id}`}
        data-question-id={question.id}
        className={`group scroll-mt-32 rounded-lg border p-3 transition-colors duration-1000 ${
          isNew ? "border-primary bg-primary/10" : "border-border bg-card"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
              title={question.type}
            >
              <Icon aria-hidden className="size-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium">
                {question.title}
                {question.required ? (
                  <span className="text-destructive" title="Required">
                    {" "}
                    *<span className="sr-only"> (required)</span>
                  </span>
                ) : null}
              </p>
              <p className="font-mono text-xs text-muted-foreground">
                {question.id} · {question.type}
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="xs"
            className="shrink-0 transition-opacity focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
            onClick={() => onComment(question.id)}
          >
            <MessageSquareIcon />
            Comment
          </Button>
        </div>
        {question.description ? (
          <p className="mt-2 text-xs text-muted-foreground">{question.description}</p>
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
  if (document.sections.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ListTreeIcon />
          </EmptyMedia>
          <EmptyTitle>No sections yet</EmptyTitle>
          <EmptyDescription>Ask your AI to add questions; they appear here live.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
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
