# Rich text is stored as a restricted Markdown subset

Titles, descriptions, Text block bodies, Group bodies, option labels and the welcome and ending cards hold rich text as Markdown strings limited to bold, italic, inline code, links (`https` and `mailto` only), bullet and numbered lists and line breaks; titles and option labels allow only the inline marks. Headings are structure (Sections and Groups), alignment and columns are properties of items, and raw HTML, inline images and tables are refused with an error Issue. We chose Markdown over a rich-text JSON document (ProseMirror, Portable Text) because the AI client writes almost all of the content: it writes Markdown well and cheaply, while a JSON node tree costs several times the tokens and is easier to get wrong.

## Consequences

- The renderer turns the parsed tree into React elements; it never injects HTML.
- The admin's text editing works on the same Markdown. A WYSIWYG editor later can still read and write Markdown, so it needs no data migration.
- Every plain-text view (CSV headers, the Thai Condition overlay, MCP outlines) strips the marks.
