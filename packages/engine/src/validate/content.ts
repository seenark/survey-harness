import { richTextProblems, type RichMode } from "../rich-text";
import { isQuestion, type Form } from "../schema";
import { walkItems } from "../tree";
import type { Issue, Params } from "./issue";
import { optionsOf } from "./model";

type Location = Issue["location"];

/** The only question type each member profile field can fill. */
const MEMBER_PREFILL_TYPE = { email: "email", name: "text" } as const;

/** Issues in the Form's own content: Markdown fields, images, rows, groups and the missing cover or logo. */
export function contentIssues(form: Form): Issue[] {
  const issues: Issue[] = [];
  const imageIds = new Set((form.images ?? []).map((i) => i.id));

  const where = (location: Location) =>
    location.questionId ?? location.itemId ?? location.sectionId ?? "the Form";
  const params = (location: Location, extra: Params = {}): Params => ({
    ...location,
    ...extra,
  });

  const markdown = (md: string | undefined, mode: RichMode, location: Location) => {
    if (md === undefined) return;
    const seen = new Set<string>();
    for (const p of richTextProblems(md, mode)) {
      const key = `${p.code}:${p.detail}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const field = location.field;
      if (p.code === "rich_text_unsupported") {
        issues.push({
          code: p.code,
          severity: "error",
          message: `${field} of ${where(location)} uses unsupported Markdown (${p.detail}). Only bold, italic, links, lists and code spans are allowed.`,
          params: params(location, { detail: p.detail }),
          location,
          suggested_fix: {
            description: `Rewrite ${field} of ${where(location)} using only bold, italic, links, lists and code spans.`,
          },
        });
      } else {
        issues.push({
          code: p.code,
          severity: "error",
          message: `A link in ${field} of ${where(location)} uses a scheme that is not allowed (${p.detail}). Links must start with https: or mailto:.`,
          params: params(location, { scheme: p.detail }),
          location,
          suggested_fix: {
            description: `Change the link in ${field} of ${where(location)} to start with https:// or mailto:.`,
          },
        });
      }
    }
  };

  const unknownImage = (image: string, location: Location) => {
    if (imageIds.has(image)) return;
    issues.push({
      code: "unknown_image",
      severity: "error",
      message: `${location.field} of ${where(location)} uses image ${image}, which is not in the Form's image library.`,
      params: params(location, { image }),
      location,
      suggested_fix: {
        description: `Use an image id from the library${imageIds.size ? ` (${[...imageIds].join(", ")})` : ""}, or add ${image} to the library first.`,
      },
    });
  };

  const missingAlt = (location: Location) =>
    issues.push({
      code: "image_missing_alt",
      severity: "error",
      message: `${location.field} of ${where(location)} has no alt text for screen readers.`,
      params: params(location),
      location,
      suggested_fix: { description: "Describe the image in a short alt text." },
    });

  markdown(form.title, "inline", { field: "title" });
  markdown(form.welcome?.title, "inline", { field: "welcome.title" });
  markdown(form.welcome?.body, "block", { field: "welcome.body" });
  markdown(form.ending?.title, "inline", { field: "ending.title" });
  markdown(form.ending?.body, "block", { field: "ending.body" });
  if (form.logo) unknownImage(form.logo.image, { field: "logo.image" });
  if (form.cover) {
    unknownImage(form.cover.image, { field: "cover.image" });
    if (form.cover.alt.trim() === "") missingAlt({ field: "cover.alt" });
  }
  for (const s of form.sections) markdown(s.title, "inline", { sectionId: s.id, field: "title" });

  walkItems(form, (item) => {
    switch (item.type) {
      case "group":
        markdown(item.title, "inline", { itemId: item.id, field: "title" });
        markdown(item.body, "block", { itemId: item.id, field: "body" });
        if (item.items.length === 0) {
          issues.push({
            code: "group_empty",
            severity: "warning",
            message: `Group ${item.id} has no items.`,
            params: { itemId: item.id },
            location: { itemId: item.id, field: "items" },
            suggested_fix: { description: `Add items to ${item.id}, or delete it.` },
          });
        }
        return;
      case "text_block":
        markdown(item.body, "block", { itemId: item.id, field: "body" });
        return;
      case "image":
        markdown(item.caption, "inline", { itemId: item.id, field: "caption" });
        unknownImage(item.image, { itemId: item.id, field: "image" });
        if (item.alt.trim() === "") missingAlt({ itemId: item.id, field: "alt" });
        return;
      case "row":
        if (item.columns.length < 2 || item.columns.length > 3) {
          issues.push({
            code: "row_column_count",
            severity: "error",
            message: `Row ${item.id} has ${item.columns.length} column(s); a row needs 2 or 3.`,
            params: { itemId: item.id, count: item.columns.length },
            location: { itemId: item.id, field: "columns" },
            suggested_fix: {
              description: `Add or remove columns so ${item.id} has 2 or 3.`,
            },
          });
        }
        return;
    }
    if (!isQuestion(item)) return;
    if (item.prefill_from_member && item.type !== MEMBER_PREFILL_TYPE[item.prefill_from_member]) {
      const want = MEMBER_PREFILL_TYPE[item.prefill_from_member];
      issues.push({
        code: "prefill_member_type_mismatch",
        severity: "error",
        message: `Question ${item.id} is ${item.type} but prefill_from_member "${item.prefill_from_member}" needs a ${want} question.`,
        params: {
          questionId: item.id,
          prefill: item.prefill_from_member,
          type: item.type,
          expected: want,
        },
        location: { questionId: item.id, field: "prefill_from_member" },
        suggested_fix: {
          description: `Change ${item.id} to ${want}, or remove prefill_from_member.`,
        },
      });
    }
    markdown(item.title, "inline", { questionId: item.id, field: "title" });
    markdown(item.description, "block", { questionId: item.id, field: "description" });
    for (const o of optionsOf(item) ?? []) {
      const option = o as { value: string; label: string; image?: string };
      markdown(option.label, "inline", {
        questionId: item.id,
        optionValue: option.value,
        field: "label",
      });
      if (option.image !== undefined) {
        unknownImage(option.image, {
          questionId: item.id,
          optionValue: option.value,
          field: "image",
        });
      }
    }
  });

  if (!form.cover) {
    issues.push({
      code: "no_cover",
      severity: "suggestion",
      message: "The Form has no cover image.",
      params: { field: "cover" },
      location: { field: "cover" },
      suggested_fix: { description: "Add a cover image to make the Form more inviting." },
    });
  }
  if (!form.logo) {
    issues.push({
      code: "no_logo",
      severity: "suggestion",
      message: "The Form has no logo.",
      params: { field: "logo" },
      location: { field: "logo" },
      suggested_fix: { description: "Add a logo so respondents know who the Form is from." },
    });
  }
  return issues;
}
