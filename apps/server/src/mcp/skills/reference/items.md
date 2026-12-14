---
handle: reference/items
kind: reference
summary: Every item and question type as JSON: fields, ids, one example each, and the Form shape.
---

# Items

A Form: `{schemaVersion: 1, title, language?: "th"|"en", layout?: "scroll"|"paged", sections[], theme?, logo?, cover?, welcome?, ending?, images?}`. Objects are strict: unknown fields are errors.

## Ids

Lowercase letters, digits, underscore. Prefixes: `s_` Section, `q_` question, `g_` Group, `t_` text block, `i_` image item, `r_` row, `img_` library image. Option values are bare snake_case (`ev_tesla`), no prefix. Ids are unique across the Form. Published ids cannot be renamed.

## Containers

- Section: `{id:"s_a", title, show_if?, items[]}`. Added with add_item and no parentId.
- Group (heading, nests up to 5 deep): `{type:"group", id:"g_a", title, body?, show_if?, align?, items[]}`
- Text block: `{type:"text_block", id:"t_a", body, style?: "plain"|"note"|"warning", show_if?, align?}`
- Image: `{type:"image", id:"i_a", image:"img_x", alt, caption?, size?: "small"|"medium"|"large"|"full", align?, show_if?}`. alt is required.
- Row (2 or 3 columns, never in a row): `{type:"row", id:"r_a", columns:[[cell],[cell]], widths?: "equal"|"1:2"|"2:1", valign?, show_if?}`. A cell is a question, text block or image.
- align is "start"|"center"|"end".

## Question base (all types)

`{type, id:"q_x", title, description?, required?, required_if?, show_if?, validations?, prefill_from_url?}`. Question `children` nest follow-up questions.

## Types, one example each

- text / long_text / email / phone / url: `{type:"text", id:"q_name", title:"Name", placeholder?}`
- number: `{type:"number", id:"q_n", title:"Count", min?, max?, decimals?}` (decimals 0 = whole numbers)
- datetime: `{type:"datetime", id:"q_d", title:"Date", mode?:"date"|"time"|"datetime", minDate?:"2026-01-31", maxDate?}`
- single_choice / dropdown / ranking: `{type:"single_choice", id:"q_c", title:"Pick", options:[{value:"a", label:"A", show_if?, image?}]}`
- multi_choice: same plus `minSelections?, maxSelections?`
- rating: `{type:"rating", id:"q_r", title:"Score", scale?: 3..10}` (default 5, answers 1..scale)
- nps: `{type:"nps", id:"q_nps", title:"Recommend?"}` (0..10)
- matrix: `{type:"matrix", id:"q_m", title:"Rate", rows:[{value,label}], columns:[{value,label}]}`
- consent: `{type:"consent", id:"q_ok", title:"Agreement", label:"I agree"}`
- signature: `{type:"signature", id:"q_sig", title:"Sign"}`
- file_upload: `{type:"file_upload", id:"q_f", title:"Evidence", allowedTypes:["image/png",".pdf"], maxSizeMb: 10, maxFiles: 3}`. All three are required; maxSizeMb 0-25, maxFiles 1-10.

## Edit ops (edit_form, field `type`)

- add_item `{type:"add_item", parentId?, column?, index?, item}`. parentId: Section, Group, question (child) or row (needs column). No parentId adds a Section.
- update_item `{type:"update_item", id, patch}`. null removes a field. Cannot patch id, children, items, columns.
- move_item `{type:"move_item", id, newParentId?, column?, index?}`
- delete_item `{type:"delete_item", id, force?}`. Refused while other Conditions read it; force removes those Conditions.
- rename_id `{type:"rename_id", from, to, questionId?}`. questionId renames an option value.
- set_condition, set_validations, set_form: see reference/conditions, reference/validations, reference/layout.

A batch applies fully or not at all. A failure names the op index.
