---
handle: reference/layout
kind: reference
summary: Layout: scroll vs paged, rows and columns, groups, theme, logo, cover, welcome and ending via set_form.
---

# Layout and look

## set_form

`{"type":"set_form","title"?,"language"?,"layout"?,"theme"?,"logo"?,"cover"?,"welcome"?,"ending"?}`
Absent keeps the value; `null` removes it; `theme` merges.

- `layout: "scroll"` (default) shows everything on one page. `"paged"` shows one Section per page.
- `language`: "th" (default) or "en". It is the language of the Form's chrome, not your reply.
- `theme`: `{brandColor:"#0f766e", textColor:"#1c1c1e", background:"#ffffff", roundness:"none"|"small"|"medium"|"large"}`. Hex colours. A partial theme is fine.
- `logo`: `{image:"img_logo", size?: "small"|"medium"|"large", align?: "start"|"center"}`
- `cover`: `{image:"img_cover", alt:"Describe it", height?: "short"|"tall"}`
- `welcome`: `{title, body?, buttonLabel?}` (shown before question 1)
- `ending`: `{title, body?}` (shown after submit)
  Logo and cover use library images (reference/images).

## Paged

Each Section is a page. Keep a page to 30 questions or fewer on its longest path (path_too_long). A Section's show_if skips the page.

## Rows (columns)

`{"type":"add_item","parentId":"s_a","item":{"type":"row","id":"r_name","columns":[[{"type":"text","id":"q_first","title":"First name"}],[{"type":"text","id":"q_last","title":"Last name"}]],"widths":"equal"}}`
2 or 3 columns, else row_column_count. Add a cell later: `add_item {parentId:"r_name", column:1, item}`; column one past the last starts a new column. Rows hold questions, text blocks, images, not groups or rows. Rows are for short fields; on phones columns stack.

## Groups

A Group is a titled block with its own `show_if`. Empty Groups raise group_empty. Prefer Groups over many Sections inside scroll Forms.

## Alignment

text blocks, images and Groups take `align`.
