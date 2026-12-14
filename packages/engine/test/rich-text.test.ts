import { describe, expect, test } from "bun:test";
import { parseRichText, richTextProblems, stripRichText } from "../src/rich-text";

describe("rich text", () => {
  test("accepted marks", () => {
    expect(parseRichText("**b** *i* `c` [l](https://x.io) <mailto:a@b.co>", "inline")).toEqual([
      { type: "strong", children: [{ type: "text", value: "b" }] },
      { type: "text", value: " " },
      { type: "emphasis", children: [{ type: "text", value: "i" }] },
      { type: "text", value: " " },
      { type: "code", value: "c" },
      { type: "text", value: " " },
      { type: "link", href: "https://x.io", children: [{ type: "text", value: "l" }] },
      { type: "text", value: " " },
      { type: "link", href: "mailto:a@b.co", children: [{ type: "text", value: "mailto:a@b.co" }] },
    ]);
    expect(richTextProblems("**a _b_** [x](https://y.z)", "inline")).toEqual([]);
  });

  test("block lists and hard breaks", () => {
    expect(parseRichText("- a\n- b\n\n1. c\\\nd", "block")).toEqual([
      {
        type: "list",
        ordered: false,
        items: [[{ type: "text", value: "a" }], [{ type: "text", value: "b" }]],
      },
      {
        type: "list",
        ordered: true,
        items: [[{ type: "text", value: "c" }, { type: "break" }, { type: "text", value: "d" }]],
      },
    ]);
    expect(richTextProblems("- a\n- b", "block")).toEqual([]);
  });

  test.each([
    ["# Title", "heading"],
    ["<b>x</b>", "html"],
    ["a <i>x</i>", "html"],
    ["![alt](https://x.io/a.png)", "image"],
    ["a | b\n---|---\n1 | 2", "table"],
    ["> quote", "blockquote"],
    ["```\ncode\n```", "code_block"],
  ])("refuses %j as %s and keeps literal text", (md, detail) => {
    expect(richTextProblems(md, "block")).toContainEqual({ code: "rich_text_unsupported", detail });
    const text = stripRichText(md);
    expect(text).toContain(detail === "code_block" ? "```" : md.split("\n")[0]!.slice(0, 3));
    expect(JSON.stringify(parseRichText(md, "block"))).not.toContain('"html"');
  });

  test("javascript: link refused, shown literally", () => {
    const md = "[x](javascript:alert(1))";
    expect(richTextProblems(md, "inline")).toEqual([
      { code: "link_scheme_not_allowed", detail: "javascript:" },
    ]);
    expect(parseRichText(md, "inline")).toEqual([{ type: "text", value: md }]);
  });

  test("inline mode refuses lists", () => {
    expect(richTextProblems("- a\n- b", "inline")).toContainEqual({
      code: "rich_text_unsupported",
      detail: "list_in_inline",
    });
    expect(parseRichText("- a", "inline")).toEqual([{ type: "text", value: "- a" }]);
  });

  test("strip output", () => {
    expect(stripRichText("**Hi** [there](https://x.io)\n\n- a\n- b")).toBe("Hi there\na\nb");
  });

  test("Thai text unaffected", () => {
    expect(stripRichText("**สวัสดี** ครับ")).toBe("สวัสดี ครับ");
    expect(richTextProblems("แบบสอบถาม ความพึงพอใจ", "inline")).toEqual([]);
  });
});
