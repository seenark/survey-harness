---
handle: pattern/organisation-assessment
kind: pattern
summary: Long structured assessment: parts as Sections, Groups for topics, scored choices, evidence, totals checked by rules.
---

# Organisation assessment

Shape

- Each part is a Section (s_p1_policy...). Use paged layout.
- Inside a part: Group per topic (title), text block `note` for instructions, then questions.
- Standard question: single_choice with levels (value level_0 .. level_3) and evidence upload shown for the higher levels (pattern/evidence-per-option).
- Counts: number with `decimals: 0`, `min: 0`. Cross-checks with rules: `q_trained <= q_staff`.
- Totals: `q_total == q_a + q_b + q_c` placed on the later question.
- "Not applicable" option on every question, and hide evidence when picked.
- Notes: long_text, optional, links allowed in description.

Process (workflow/large-forms)

1. Agree parts and scoring with the admin. Do not invent criteria; request the source document and ask about unclear levels.
2. Create all Sections, set paged, then fill part by part in batches of 20-50 ops.
3. Use an id scheme: q_p1_t2_level, q_p1_t2_file.
4. Tests per part: one with all levels low, one all high, one not applicable; cover each Condition true and false.
5. before-publish; ask once about cover, logo.
