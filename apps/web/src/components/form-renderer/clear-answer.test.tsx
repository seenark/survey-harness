import { describe, expect, test } from "bun:test";
import { parseForm, type Answers, type Question } from "@coforms/engine";
import { renderToStaticMarkup } from "react-dom/server";

import { Field } from "./fields";

const options = [{ value: "a", label: "A" }];
const r = parseForm({
  schemaVersion: 1,
  title: "T",
  language: "en",
  sections: [
    {
      id: "s_main",
      title: "Main",
      items: [
        { id: "q_d", type: "dropdown", title: "D", options },
        {
          id: "q_m",
          type: "matrix",
          title: "M",
          rows: [{ value: "r", label: "R" }],
          columns: options,
        },
      ],
    },
  ],
});
if (!r.ok) throw new Error(JSON.stringify(r.errors));
const { form } = r;
const [dropdown, matrix] = form.sections[0]!.items as Question[];

const offersClear = (q: Question, value: Answers[string]) =>
  renderToStaticMarkup(
    <Field
      q={q}
      id="f"
      form={form}
      value={value}
      onChange={() => {}}
      options={options}
      invalid={false}
      describedBy={undefined}
      uploadFile={undefined}
    />,
  ).includes("Clear selection");

const cases: [string, Question, Answers[string]][] = [
  ["dropdown", dropdown!, "a"],
  ["matrix", matrix!, { r: "a" }],
];

describe.each(cases)("%s", (_, q, answer) => {
  test("offers to clear only an answered optional question", () => {
    expect(offersClear(q, answer)).toBe(true);
    expect(offersClear(q, undefined)).toBe(false);
    expect(offersClear({ ...q, required: true }, answer)).toBe(false);
  });
});
