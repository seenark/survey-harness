---
handle: workflow/large-forms
kind: workflow
summary: Build long Forms (50-1000 items): batches, sections first, paged layout, ids, checking as you go.
---

# Large Forms

1. Get the structure from the admin first: parts, order, rules across parts. Write the section list and which parts depend on which answers.
2. Create ALL Sections first in one batch: `add_item` with no parentId and `item:{id:"s_part1", title, items:[]}`.
3. Fill Section by Section. One edit_form call of about 20-50 ops. Larger batches make failures hard to locate and answers slow.
4. After each batch read the Issue delta and fix before the next one.
5. Set `layout: "paged"` early; one Section per page. A Form with more than 30 questions on a path wants it (long_form_not_paged, path_too_long).
6. Use Groups for sub-headings and text blocks for part instructions.
7. Put answers other parts depend on early; Conditions read earlier questions only.
8. Patterns repeat: build one question block, then clone it with new ids in a batch. Keep an id scheme: q_p1_name, q_p1_evidence.
9. Write tests per part, covering true and false of each Condition (workflow/before-publish).

## Limits and care

- A failed op fails the whole batch; you lose nothing, resend.
- Nested questions: put follow-ups under a parent question (child questions) or in a Group with show_if.
- Do not call get_form for the whole Form each time; use the outline, then `ids` for the part you edit.
- delete_item removes contents; use force only when you mean to strip dependent Conditions.
- Evidence uploads: pattern/evidence-per-option.
