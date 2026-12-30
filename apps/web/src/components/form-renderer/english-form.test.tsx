import { describe, expect, test } from "bun:test";
import { parseForm, type Form } from "@coforms/engine";
import { renderToStaticMarkup } from "react-dom/server";

import { EndingCard, FormRenderer, WelcomeCard } from "./index";

const options = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Beta" },
];
const items = [
  ...(["text", "long_text", "email", "phone", "url", "number"] as const).map((type) => ({
    id: `q_${type}`,
    type,
    title: type,
  })),
  ...(["date", "time", "datetime"] as const).map((mode) => ({
    id: `q_${mode}`,
    type: "datetime",
    mode,
    title: mode,
  })),
  { id: "q_single", type: "single_choice", title: "Single", options },
  {
    id: "q_range",
    type: "multi_choice",
    title: "Range",
    minSelections: 1,
    maxSelections: 2,
    options,
  },
  {
    id: "q_exact",
    type: "multi_choice",
    title: "Exact",
    minSelections: 1,
    maxSelections: 1,
    options,
  },
  { id: "q_least", type: "multi_choice", title: "Least", minSelections: 1, options },
  { id: "q_most", type: "multi_choice", title: "Most", maxSelections: 1, options },
  { id: "q_drop", type: "dropdown", title: "Dropdown", options },
  { id: "q_rating", type: "rating", title: "Rating" },
  { id: "q_nps", type: "nps", title: "Score" },
  { id: "q_matrix", type: "matrix", title: "Matrix", rows: options, columns: options },
  { id: "q_rank", type: "ranking", title: "Ranking", options },
  { id: "q_consent", type: "consent", title: "Consent", label: "I agree" },
  { id: "q_sign", type: "signature", title: "Signature" },
  {
    id: "q_file",
    type: "file_upload",
    title: "File",
    required: true,
    allowedTypes: ["application/pdf"],
    maxSizeMb: 1,
    maxFiles: 2,
  },
];

function form(language: "th" | "en"): Form {
  const r = parseForm({
    schemaVersion: 1,
    language,
    title: "Survey",
    sections: [{ id: "s_main", title: "Main", items }],
  });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
}

/** Every screen the renderer draws, with a refusal under each question. */
function render(f: Form): string {
  const errors = Object.fromEntries(
    items.map((q) => [q.id, { code: "required" as const, message: "" }]),
  );
  const renderer = (props: { uploads: boolean; readOnly?: boolean }) => (
    <FormRenderer
      form={f}
      answers={{ q_single: "a", q_file: props.readOnly ? [] : ["f1"] }}
      onChange={() => {}}
      onSubmit={() => {}}
      errors={errors}
      readOnly={props.readOnly}
      uploadFile={props.uploads ? async () => ({ fileId: "f", filename: "f" }) : undefined}
      files={{ f1: { filename: "cv.pdf" } }}
    />
  );
  return renderToStaticMarkup(
    <>
      <WelcomeCard form={f} onStart={() => {}} />
      {renderer({ uploads: true })}
      {renderer({ uploads: false })}
      {renderer({ uploads: false, readOnly: true })}
      <EndingCard form={f} />
    </>,
  );
}

describe("fixed respondent text follows the Form's language", () => {
  test("an English Form has no Thai", () => {
    const html = render(form("en"));
    expect(html).toContain("This question is required");
    expect(html.match(/[\u0E00-\u0E7F]+/g)).toBeNull();
  });

  test("a Thai Form still reads Thai", () => {
    const html = render(form("th"));
    for (const text of [
      "จำเป็นต้องตอบ",
      "เลือกวันที่",
      "เลือก 1 ถึง 2 ข้อ",
      "ไม่แนะนำเลย",
      "ลงชื่อด้านบน",
      "เลือกไฟล์",
      "ส่งคำตอบ",
    ]) {
      expect(html).toContain(text);
    }
  });
});
