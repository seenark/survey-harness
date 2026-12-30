import { describe, expect, test } from "bun:test";
import { parseForm } from "@coforms/engine";
import { renderToStaticMarkup } from "react-dom/server";

import { FormRenderer } from "./index";

const r = parseForm({
  schemaVersion: 1,
  title: "T",
  sections: [{ id: "s_main", title: "Main", items: [{ id: "q_a", type: "text", title: "A" }] }],
});
if (!r.ok) throw new Error(JSON.stringify(r.errors));
const { form } = r;

const render = (submitting: boolean) =>
  renderToStaticMarkup(
    <FormRenderer
      form={form}
      answers={{}}
      onChange={() => {}}
      onSubmit={() => {}}
      submitting={submitting}
    />,
  );

describe("while a submission is in flight", () => {
  test("the whole Form is disabled, and enabled again afterwards", () => {
    expect(render(true)).toMatch(/<fieldset[^>]* disabled=""/);
    expect(render(false)).not.toMatch(/<fieldset[^>]* disabled=""/);
  });
});
