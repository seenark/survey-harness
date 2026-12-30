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

const itemId = (prefix: string, example: string) =>
  z
    .string()
    .regex(
      new RegExp(`^${prefix}_[a-z0-9_]+$`),
      `Id must start with '${prefix}_' and use only lowercase letters, digits and underscores (e.g. ${example})`,
    );

export const groupId = itemId("g", "g_vehicle");
export const textBlockId = itemId("t", "t_intro");
export const imageItemId = itemId("i", "i_banner");
export const rowId = itemId("r", "r_contact");

/** Id of an image in the Form's image library. */
export const imageId = z
  .string()
  .regex(
    /^img_[a-z0-9_]+$/,
    "Image id must start with 'img_' and use only lowercase letters, digits and underscores (e.g. img_logo)",
  );

/** Id pattern by id prefix, for renames. */
export const idSchemaByPrefix: Record<string, z.ZodString> = {
  q: questionId,
  s: sectionId,
  g: groupId,
  t: textBlockId,
  i: imageItemId,
  r: rowId,
};

/** Markdown-flavoured text. Syntax is checked by the rich text module; the schema only requires strings. */
const inlineMd = z.string().min(1);
const blockMd = z.string();

const alignValue = z.enum(["start", "center", "end"]);
export type Align = z.infer<typeof alignValue>;

export const optionValue = z
  .string()
  .regex(
    /^[a-z0-9_]+$/,
    "Option value must be lowercase snake_case: letters, digits and underscores (e.g. ev_tesla)",
  );

export const validationRule = z.strictObject({
  rule: condition,
  message: z.string().min(1),
});
export type ValidationRule = z.infer<typeof validationRule>;

const placeholder = { placeholder: z.string().optional() };

/** Fields every question type shares. Spread into each type's object. */
const questionBase = {
  id: questionId,
  title: inlineMd,
  description: blockMd.optional(),
  required: z.boolean().optional(),
  required_if: condition.optional(),
  show_if: condition.optional(),
  /** Rules the answer must satisfy. Stored here; evaluated by the validation module. */
  validations: z.array(validationRule).optional(),
  /** Fill the answer from the `?<question id>=` query parameter of the public link. */
  prefill_from_url: z.boolean().optional(),
  /** Fill a new answer from the signed-in Member's profile: `email` on email questions, `name` on text questions. */
  prefill_from_member: z.enum(["email", "name"]).optional(),
};

export const option = z.strictObject({
  value: optionValue,
  label: z.string().min(1),
  show_if: condition.optional(),
  image: imageId.optional(),
});

const textQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("text"),
  ...placeholder,
});

const longTextQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("long_text"),
  ...placeholder,
});

const numberQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("number"),
  min: z.number().optional(),
  max: z.number().optional(),
  /** Most decimal places allowed. 0 = whole numbers; absent = any precision. */
  decimals: z.number().int().min(0).optional(),
  ...placeholder,
});

const emailQuestion = z.strictObject({ ...questionBase, type: z.literal("email"), ...placeholder });
const phoneQuestion = z.strictObject({ ...questionBase, type: z.literal("phone"), ...placeholder });
const urlQuestion = z.strictObject({ ...questionBase, type: z.literal("url"), ...placeholder });

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

export const datetimeModes = ["date", "time", "datetime"] as const;
const datetimeQuestion = z.strictObject({
  ...questionBase,
  type: z.literal("datetime"),
  /** What the respondent picks. Defaults to `datetime`. */
  mode: z.enum(datetimeModes).optional(),
  /** Earliest and latest allowed date, `YYYY-MM-DD`. */
  minDate: isoDate.optional(),
  maxDate: isoDate.optional(),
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
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** No SVG: it can carry scripts. */
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
/** The one builder of an image's public address. */
export const publicImageUrl = (fileId: string) => `/api/public/images/${fileId}`;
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
  | typeof urlQuestion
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
  urlQuestion.extend(childrenShape),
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
const questionTypeNames: ReadonlySet<string> = new Set(
  questionUnion.options.map((o) => o.shape.type.value),
);
export const isQuestion = (item: { type: string }): item is Question =>
  questionTypeNames.has(item.type);
/** The question type names the schema accepts, for error messages. */
export const questionTypes: readonly QuestionType[] = questionUnion.options.map(
  (o) => o.shape.type.value,
);

const textBlockObject = z.strictObject({
  type: z.literal("text_block"),
  id: textBlockId,
  body: blockMd,
  style: z.enum(["plain", "note", "warning"]).optional(),
  show_if: condition.optional(),
  align: alignValue.optional(),
});
export type TextBlock = z.infer<typeof textBlockObject>;

const imageItemObject = z.strictObject({
  type: z.literal("image"),
  id: imageItemId,
  image: imageId,
  alt: z.string(),
  caption: inlineMd.optional(),
  size: z.enum(["small", "medium", "large", "full"]).optional(),
  align: alignValue.optional(),
  show_if: condition.optional(),
});
export type ImageItem = z.infer<typeof imageItemObject>;

/** What a Row cell may hold: never a group or a row. */
export type RowCell = Question | TextBlock | ImageItem;

const rowCellUnion = z.discriminatedUnion("type", [
  ...questionUnion.options,
  textBlockObject,
  imageItemObject,
]);
export const rowCellTypes: readonly RowCell["type"][] = rowCellUnion.options.map(
  (o) => o.shape.type.value,
);

export type Row = {
  type: "row";
  id: string;
  columns: RowCell[][];
  widths?: "equal" | "1:2" | "2:1";
  valign?: "top" | "center" | "bottom";
  show_if?: string;
};
const rowObject = z.strictObject({
  type: z.literal("row"),
  id: rowId,
  /** 2 or 3 columns (checked by validate, so an AI can build a row step by step). */
  columns: z.array(z.array(rowCellUnion)),
  widths: z.enum(["equal", "1:2", "2:1"]).optional(),
  valign: z.enum(["top", "center", "bottom"]).optional(),
  show_if: condition.optional(),
});

export type Group = {
  type: "group";
  id: string;
  title: string;
  body?: string;
  show_if?: string;
  align?: Align;
  items: Item[];
};
/** Most groups that may be nested inside each other. */
export const MAX_GROUP_DEPTH = 5;
const groupObject = z.strictObject({
  type: z.literal("group"),
  id: groupId,
  title: inlineMd,
  body: blockMd.optional(),
  show_if: condition.optional(),
  align: alignValue.optional(),
  items: z.lazy((): z.ZodType<Item[]> => z.array(itemUnion)),
});

/** Anything a Section, Group or question list may hold. */
export type Item = Question | Group | TextBlock | ImageItem | Row;
export type ItemType = Item["type"];

const itemUnion = z.discriminatedUnion("type", [
  ...questionUnion.options,
  groupObject,
  textBlockObject,
  imageItemObject,
  rowObject,
]);
export const Item: z.ZodType<Item> = itemUnion;
/** The item type names the schema accepts, for error messages. */
export const itemTypes: readonly ItemType[] = itemUnion.options.map((o) => o.shape.type.value);

export const Section = z.strictObject({
  id: sectionId,
  title: inlineMd,
  show_if: condition.optional(),
  items: z.array(Item),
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
  brandColor: "#0f766e",
  textColor: "#1c1c1e",
  roundness: "medium",
  background: "#ffffff",
};

/** Id of an uploaded file (image library, upload answers, signature image). */
export const fileId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{6,64}$/, "File id must be 6-64 letters, digits, '_' or '-'");

export const FormImage = z.strictObject({
  id: imageId,
  fileId,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  alt: z.string().optional(),
});
export type FormImage = z.infer<typeof FormImage>;

export const Logo = z.strictObject({
  image: imageId,
  size: z.enum(["small", "medium", "large"]).optional(),
  align: z.enum(["start", "center"]).optional(),
});
export const Cover = z.strictObject({
  image: imageId,
  alt: z.string(),
  height: z.enum(["short", "tall"]).optional(),
});
export const Welcome = z.strictObject({
  title: inlineMd,
  body: blockMd.optional(),
  buttonLabel: z.string().optional(),
});
export const Ending = z.strictObject({
  title: inlineMd,
  body: blockMd.optional(),
});

export const formLanguages = ["th", "en"] as const;
export const formLayouts = ["scroll", "paged"] as const;

export const Form = z.strictObject({
  schemaVersion: z.literal(1),
  title: inlineMd,
  /** Defaults to `th`. */
  language: z.enum(formLanguages).optional(),
  /** Defaults to `scroll`. */
  layout: z.enum(formLayouts).optional(),
  sections: z.array(Section),
  theme: Theme.optional(),
  logo: Logo.optional(),
  cover: Cover.optional(),
  welcome: Welcome.optional(),
  ending: Ending.optional(),
  images: z.array(FormImage).optional(),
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
  url: "string",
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
