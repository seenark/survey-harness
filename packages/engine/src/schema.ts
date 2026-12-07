import { z } from "zod";

/** CEL string deciding visibility or requiredness. Syntax is checked by the conditions module. */
const condition = z.string().min(1, "A Condition must not be empty");

export const questionId = z
  .string()
  .regex(
    /^q_[a-z0-9_]+$/,
    "Question id must start with 'q_' and use only lowercase letters, digits and underscores (e.g. q_has_car)",
  );

export const sectionId = z
  .string()
  .regex(
    /^s_[a-z0-9_]+$/,
    "Section id must start with 's_' and use only lowercase letters, digits and underscores (e.g. s_vehicle)",
  );

export const optionValue = z
  .string()
  .regex(
    /^[a-z0-9_]+$/,
    "Option value must be lowercase snake_case: letters, digits and underscores (e.g. ev_tesla)",
  );

/** Fields every question type shares. Spread into each type's object. */
const questionBase = {
  id: questionId,
  title: z.string().min(1),
  description: z.string().optional(),
  required: z.boolean().optional(),
  required_if: condition.optional(),
  show_if: condition.optional(),
};

export const option = z.strictObject({
  value: optionValue,
  label: z.string().min(1),
  show_if: condition.optional(),
});

const textQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("text"),
});

const numberQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("number"),
});

const singleChoiceQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("single_choice"),
  options: z.array(option).min(1, "A choice question needs at least one option"),
});

type QuestionBody = z.infer<
  typeof textQuestion | typeof numberQuestion | typeof singleChoiceQuestion
>;

/** A question of any type, with optional nested child questions. */
export type Question = QuestionBody & { children?: Question[] };
export type QuestionType = Question["type"];

const childrenShape = {
  children: z.lazy((): z.ZodType<Question[]> => z.array(questionUnion)).optional(),
};

/**
 * To add a question type: define its object above (spread `questionBase`), add `.extend(childrenShape)` of it to this list, and add its entry to `answerKinds` below.
 */
const questionUnion = z.discriminatedUnion("type", [
  textQuestion.extend(childrenShape),
  numberQuestion.extend(childrenShape),
  singleChoiceQuestion.extend(childrenShape),
]);
export const Question: z.ZodType<Question> = questionUnion;
/** The question type names the schema accepts, for error messages. */
export const questionTypes: readonly QuestionType[] = questionUnion.options.map(
  (o) => o.shape.type.value,
);

export const Section = z.strictObject({
  id: sectionId,
  title: z.string().min(1),
  questions: z.array(Question),
});
export type Section = z.infer<typeof Section>;

export const Form = z.strictObject({
  schemaVersion: z.literal(1),
  title: z.string().min(1),
  sections: z.array(Section),
  // Room for later phases: logo, theme, welcome card, ending card.
});
export type Form = z.infer<typeof Form>;

/** The CEL value kind a question's answer has when a Condition reads `q_id`. */
export type AnswerKind = "string" | "number" | "list" | "bool";

const answerKinds = {
  text: "string",
  number: "number",
  single_choice: "string",
} satisfies Record<QuestionType, AnswerKind>;

export function answerKind(question: Question): AnswerKind {
  return answerKinds[question.type];
}

/** A respondent's answer as a Condition sees it. */
export type AnswerValue = string | number | bigint | boolean | readonly string[];
export type Answers = Readonly<Record<string, AnswerValue | null | undefined>>;
