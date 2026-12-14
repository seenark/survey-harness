import { parseForm, type Form } from "../../src/index";
import { branding } from "./branding";

/**
 * An assessment-shaped Form of about 1,000 items: 10 sections, groups nested 4 deep, 300 yes/no
 * questions that each reveal an evidence upload, 30 numbers with sum rules, 20 cross-section show_ifs.
 * `plantGap` adds three sibling questions with a Condition gap (q_gap = c shows none).
 */
export function assessmentForm(opts: { plantGap?: boolean } = {}): Form {
  const sections = Array.from({ length: 10 }, (_, s) => {
    const yesNo = (n: number) => {
      const id = `q_${s}_${n}`;
      // 20 cross-section pairs: questions 10..13 of sections 0..4 show 10..13 of sections 5..9.
      const cross = s >= 5 && n >= 10 && n < 14 ? `q_${s - 5}_${n} == 'yes'` : undefined;
      return [
        {
          id,
          type: "single_choice",
          title: `Control ${s}.${n}`,
          required: true,
          ...(cross && { show_if: cross }),
          options: [
            { value: "yes", label: "Yes" },
            { value: "no", label: "No" },
          ],
          children: [
            {
              id: `q_${s}_${n}_evidence`,
              type: "file_upload",
              title: "Evidence",
              allowedTypes: [".pdf"],
              maxSizeMb: 5,
              maxFiles: 3,
              show_if: `${id} == 'yes'`,
            },
          ],
        },
        { id: `t_${s}_${n}`, type: "text_block", body: "Guidance **note**" },
      ];
    };
    const numbers = [0, 1, 2].map((n) => ({
      id: `q_${s}_n${n}`,
      type: "number",
      title: `Score ${n}`,
      ...(n === 2
        ? {
            validations: [{ rule: `q_${s}_n0 + q_${s}_n1 + q_${s}_n2 <= 100`, message: "Max 100" }],
          }
        : {}),
    }));
    // 30 questions spread over a chain of 4 nested groups.
    const nest = (depth: number, from: number): unknown[] => {
      if (depth === 4) return Array.from({ length: 30 - from }, (_, i) => yesNo(from + i)).flat();
      const own = Array.from({ length: 8 }, (_, i) => yesNo(from + i)).flat();
      return [
        ...own,
        {
          id: `g_${s}_${depth}`,
          type: "group",
          title: `Group ${depth}`,
          items: nest(depth + 1, from + 8),
        },
      ];
    };
    const gap =
      opts.plantGap && s === 0
        ? [
            {
              id: "q_gap",
              type: "single_choice",
              title: "Gap",
              options: ["a", "b", "c"].map((v) => ({ value: v, label: v })),
            },
            { id: "q_gap_a", type: "text", title: "A", show_if: "q_gap == 'a'" },
            { id: "q_gap_b", type: "text", title: "B", show_if: "q_gap == 'b'" },
          ]
        : [];
    return { id: `s_${s}`, title: `Section ${s}`, items: [...nest(1, 0), ...numbers, ...gap] };
  });
  const r = parseForm({
    schemaVersion: 1,
    title: "Assessment",
    layout: "paged",
    ...branding,
    sections,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.errors).slice(0, 500));
  return r.form;
}
