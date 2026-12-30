import { describe, expect, test } from "bun:test";
import { parseForm } from "@coforms/engine";
import { renderToStaticMarkup } from "react-dom/server";

import { Field } from "./fields";

const r = parseForm({
  schemaVersion: 1,
  title: "T",
  sections: [
    {
      id: "s_main",
      title: "Main",
      items: [
        {
          id: "q_m",
          type: "multi_choice",
          title: "M",
          maxSelections: 2,
          options: [
            { value: "a", label: "A" },
            { value: "b", label: "B" },
            { value: "secret", label: "S" },
          ],
        },
      ],
    },
  ],
});
if (!r.ok) throw new Error(JSON.stringify(r.errors));
const q = r.form.sections[0]!.items[0]!;
if (q.type !== "multi_choice") throw new Error("expected multi_choice");

describe("a hidden selection", () => {
  test("does not use up the maximum", () => {
    const html = renderToStaticMarkup(
      <Field
        q={q}
        id="f"
        value={["a", "secret"]}
        onChange={() => {}}
        options={q.options.slice(0, 2)}
        invalid={false}
        describedBy={undefined}
        uploadFile={undefined}
      />,
    );
    expect(html).not.toContain('disabled=""');
  });
});
