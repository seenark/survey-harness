import type { Form } from "../schema";
import { contentIssues } from "./content";
import { exploreIssues } from "./explore";
import type { Issue } from "./issue";
import { buildModel } from "./model";
import { ruleIssues } from "./rules";
import { staticIssues } from "./static";

export { ISSUE_CODES, type Issue, type IssueSeverity, type Params } from "./issue";

/**
 * Checks a Form without respondents: layer 1 (static Condition analysis) then layer 2
 * (exploration of answer combinations). Deterministic order; every issue carries a suggested fix.
 */
export function validate(form: Form): Issue[] {
  const model = buildModel(form);
  const { issues, unreliable } = staticIssues(model);
  return [
    ...issues,
    ...contentIssues(form),
    ...ruleIssues(model),
    ...exploreIssues(form, model, unreliable),
  ];
}
