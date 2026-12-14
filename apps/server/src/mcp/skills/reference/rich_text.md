---
handle: reference/rich_text
kind: reference
summary: Allowed Markdown in titles, descriptions and bodies; what is refused.
---

# Rich text

Text is a small safe Markdown subset.

## Allowed

**bold** `**x**`, _italic_ `*x*`, inline code (backticks), links `[text](https://...)` and `[text](mailto:a@b.c)`, bullet lists (`- a`), numbered lists (`1. a`), hard line breaks.

## Refused (code rich_text_unsupported)

Headings, raw HTML, images, tables, block quotes, code fences, horizontal rules. They show as literal text. Use a Group title instead of a heading, an image item instead of an image.

Links must be https or mailto. Others raise link_scheme_not_allowed (relative links, http, javascript).

## Inline fields (one line, no lists)

Form, Section, Group and question titles, option labels, image captions, welcome title, ending title.

## Block fields (paragraphs and lists allowed)

Group body, text block body, question description, welcome body, ending body.

## Examples

```
{"type":"text_block","id":"t_intro","style":"note","body":"Please read **before** you start:\n\n- Have your ID ready\n- Takes about 5 minutes\n\nQuestions? [Email us](mailto:help@example.com)"}
```

Question with a title that carries emphasis: `"title": "Your **main** reason"`.

Style for a text block: `plain`, `note` (info), `warning`.
Write the same language as the Form's `language`.
