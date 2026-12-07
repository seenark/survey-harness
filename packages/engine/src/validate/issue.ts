import type { Operation } from "../operations";

export type IssueSeverity = "error" | "warning" | "suggestion";

export type Issue = {
  code: string;
  severity: IssueSeverity;
  message: string;
  location: { questionId?: string; optionValue?: string; sectionId?: string; field?: string };
  suggested_fix: { description: string; operation?: Operation };
};
