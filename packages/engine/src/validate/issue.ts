import type { Operation } from "../operations";

export type IssueSeverity = "error" | "warning" | "suggestion";

export type Params = Record<string, string | number | boolean | string[]>;

/** Every `Issue.code` validate() can produce. */
export const ISSUE_CODES = [
  "condition_syntax",
  "condition_unknown_question",
  "condition_self_reference",
  "condition_forward_reference",
  "condition_type_mismatch",
  "condition_unknown_option",
  "condition_unsupported",
  "condition_cycle",
  "question_never_visible",
  "no_visible_options",
  "required_but_hidden",
  "condition_gap",
  "path_too_long",
  "exploration_capped",
  "rich_text_unsupported",
  "link_scheme_not_allowed",
  "image_missing_alt",
  "unknown_image",
  "validation_syntax",
  "validation_type_mismatch",
  "validation_forward_reference",
  "row_column_count",
  "section_never_visible",
  "group_empty",
  "no_cover",
  "no_logo",
  "long_form_not_paged",
  "prefill_member_type_mismatch",
] as const;

export type Issue = {
  code: (typeof ISSUE_CODES)[number];
  severity: IssueSeverity;
  /** English, built from `params`; for MCP and logs. */
  message: string;
  /** The values `message` interpolates, for clients that render their own text. */
  params: Params;
  location: {
    questionId?: string;
    /** A group, text block, image or row. */
    itemId?: string;
    optionValue?: string;
    sectionId?: string;
    field?: string;
  };
  suggested_fix: { description: string; operation?: Operation };
};
