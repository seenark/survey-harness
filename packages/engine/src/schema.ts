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

const longTextQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("long_text"),
});

const numberQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("number"),
  min: z.number().optional(),
  max: z.number().optional(),
  integer: z.boolean().optional(),
});

const emailQuestion = z.strictObject({ ...questionBase, type: z.literal("email") });
const phoneQuestion = z.strictObject({ ...questionBase, type: z.literal("phone") });

export const datetimeModes = ["date", "time", "datetime"] as const;
const datetimeQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("datetime"),
  /** What the respondent picks. Defaults to `datetime`. */
  mode: z.enum(datetimeModes).optional(),
});

const options = z.array(option).min(1, "A choice question needs at least one option");

const singleChoiceQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("single_choice"),
  options,
});

const selectionCount = z.number().int().min(0);
const multiChoiceQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("multi_choice"),
  options,
  minSelections: selectionCount.optional(),
  maxSelections: selectionCount.optional(),
});

const dropdownQuestion = z.strictObject({ ...questionBase, type: z.literal("dropdown"), options });

export const RATING_DEFAULT_SCALE = 5;
const ratingQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("rating"),
  /** Highest rating, 3..10. Answers are whole numbers 1..scale. Defaults to 5. */
  scale: z.number().int().min(3).max(10).optional(),
});

const npsQuestion = z.strictObject({ ...questionBase, type: z.literal("nps") });

const matrixItem = z.strictObject({
  value: optionValue,
  label: z.string().min(1),
});
const matrixQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("matrix"),
  rows: z.array(matrixItem).min(1, "A matrix needs at least one row"),
  columns: z.array(matrixItem).min(1, "A matrix needs at least one column"),
});

const rankingQuestion = z.strictObject({ ...questionBase, type: z.literal("ranking"), options });

const consentQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("consent"),
  /** The statement the respondent agrees to, shown next to the checkbox. */
  label: z.string().min(1),
});

const signatureQuestion = z.strictObject({ ...questionBase, type: z.literal("signature") });

export const MAX_UPLOAD_MB = 25;
export const MAX_UPLOAD_FILES = 10;
const fileType = z
  .string()
  .regex(
    /^(\.[A-Za-z0-9]+|[A-Za-z0-9.+-]+\/([A-Za-z0-9.+-]+|\*))$/,
    'Allowed file types are MIME types ("image/png", "image/*") or extensions (".pdf")',
  );
const fileUploadQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("file_upload"),
  allowedTypes: z
    .array(fileType, {
      error:
        'Add "allowedTypes": a non-empty list of MIME types or extensions, e.g. ["image/jpeg", "image/png"] or [".pdf"]',
    })
    .min(1, 'allowedTypes must list at least one MIME type or extension, e.g. ["image/png"]'),
  maxSizeMb: z
    .number({
      error: `Add "maxSizeMb": the largest allowed file in megabytes (greater than 0, at most ${MAX_UPLOAD_MB})`,
    })
    .gt(0, "maxSizeMb must be greater than 0")
    .max(MAX_UPLOAD_MB, `maxSizeMb must be at most ${MAX_UPLOAD_MB}`),
  maxFiles: z
    .number({
      error: `Add "maxFiles": how many files the respondent may upload (a whole number 1..${MAX_UPLOAD_FILES})`,
    })
    .int("maxFiles must be a whole number")
    .min(1, "maxFiles must be at least 1")
    .max(MAX_UPLOAD_FILES, `maxFiles must be at most ${MAX_UPLOAD_FILES}`),
});

type QuestionBody = z.infer<
  | typeof textQuestion
  | typeof longTextQuestion
  | typeof numberQuestion
  | typeof emailQuestion
  | typeof phoneQuestion
  | typeof datetimeQuestion
  | typeof singleChoiceQuestion
  | typeof multiChoiceQuestion
  | typeof dropdownQuestion
  | typeof ratingQuestion
  | typeof npsQuestion
  | typeof matrixQuestion
  | typeof rankingQuestion
  | typeof consentQuestion
  | typeof signatureQuestion
  | typeof fileUploadQuestion
>;

/** A question of any type, with optional nested child questions. */
export type Question = QuestionBody & { children?: Question[] };
export type QuestionType = Question["type"];

const childrenShape = {
  children: z.lazy((): z.ZodType<Question[]> => z.array(questionUnion)).optional(),
};

/**
 * To add a question type: define its object above (spread `questionBase`), add `.extend(childrenShape)` of it to this list, add its entry to `answerKinds` below and its answer schema in answers.ts.
 * Do not use `.refine` on these objects (it breaks `.extend`); cross-field checks live in parse-form.ts.
 */
const questionUnion = z.discriminatedUnion("type", [
  textQuestion.extend(childrenShape),
  longTextQuestion.extend(childrenShape),
  numberQuestion.extend(childrenShape),
  emailQuestion.extend(childrenShape),
  phoneQuestion.extend(childrenShape),
  datetimeQuestion.extend(childrenShape),
  singleChoiceQuestion.extend(childrenShape),
  multiChoiceQuestion.extend(childrenShape),
  dropdownQuestion.extend(childrenShape),
  ratingQuestion.extend(childrenShape),
  npsQuestion.extend(childrenShape),
  matrixQuestion.extend(childrenShape),
  rankingQuestion.extend(childrenShape),
  consentQuestion.extend(childrenShape),
  signatureQuestion.extend(childrenShape),
  fileUploadQuestion.extend(childrenShape),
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

const hexColor = z
  .string()
  .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Colors are hex strings like "#2563eb" or "#fff"');

export const Theme = z.strictObject({
  brandColor: hexColor,
  textColor: hexColor,
  roundness: z.enum(["none", "small", "medium", "large"]),
  background: hexColor,
});
export type Theme = z.infer<typeof Theme>;

export const defaultTheme: Theme = {
  brandColor: "#1e66f5",
  textColor: "#4c4f69",
  roundness: "medium",
  background: "#eff1f5",
};

/** Id of an uploaded file (logo, upload answers, signature image). */
export const fileId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{6,64}$/, "File id must be 6-64 letters, digits, '_' or '-'");

export const Logo = z.strictObject({ fileId });
export const Welcome = z.strictObject({
  title: z.string().min(1),
  body: z.string().optional(),
  buttonLabel: z.string().optional(),
});
export const Ending = z.strictObject({
  title: z.string().min(1),
  body: z.string().optional(),
});

export const Form = z.strictObject({
  schemaVersion: z.literal(1),
  title: z.string().min(1),
  sections: z.array(Section),
  theme: Theme.optional(),
  logo: Logo.optional(),
  welcome: Welcome.optional(),
  ending: Ending.optional(),
});
export type Form = z.infer<typeof Form>;

/** The CEL value kind a question's answer has when a Condition reads `q_id`. `map` is only usable with `has()`. */
export type AnswerKind = "string" | "number" | "list" | "bool" | "map";

const answerKinds = {
  text: "string",
  long_text: "string",
  number: "number",
  email: "string",
  phone: "string",
  datetime: "string",
  single_choice: "string",
  multi_choice: "list",
  dropdown: "string",
  rating: "number",
  nps: "number",
  matrix: "map",
  ranking: "list",
  consent: "bool",
  signature: "string",
  file_upload: "list",
} satisfies Record<QuestionType, AnswerKind>;

export function answerKind(question: Question): AnswerKind {
  return answerKinds[question.type];
}

/** A respondent's answer as a Condition sees it. */
export type AnswerValue =
  | string
  | number
  | bigint
  | boolean
  | readonly string[]
  | Readonly<Record<string, string>>;
export type Answers = Readonly<Record<string, AnswerValue | null | undefined>>;
