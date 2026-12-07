import type { Form, Question } from "./schema";

/** Visits every question in document order (parents before their children). */
export function walkQuestions(
  form: Form,
  visit: (question: Question, parent: Question | undefined) => void,
): void {
  const go = (questions: readonly Question[], parent: Question | undefined) => {
    for (const q of questions) {
      visit(q, parent);
      if (q.children) go(q.children, q);
    }
  };
  for (const s of form.sections) go(s.questions, undefined);
}
