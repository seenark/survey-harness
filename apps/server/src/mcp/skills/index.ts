import { SKILL_SOURCES } from "./skills.generated";

export type SkillKind = "reference" | "workflow" | "pattern";
export type SkillSummary = { handle: string; kind: SkillKind; summary: string };

type Skill = SkillSummary & { text: string; haystack: string[] };

const MAX_RESULTS = 5;
const tokens = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

function parse(source: string): Skill {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source);
  if (!m) throw new Error("Skill is missing its front block");
  const field = (name: string) => new RegExp(`^${name}: (.+)$`, "m").exec(m[1]!)?.[1]?.trim();
  const handle = field("handle");
  const kind = field("kind") as SkillKind | undefined;
  const summary = field("summary");
  if (!handle || !kind || !summary)
    throw new Error(`Skill front block is incomplete: ${source.slice(0, 80)}`);
  const headings = [...m[2]!.matchAll(/^#{1,6} (.+)$/gm)].map((h) => h[1]!);
  return {
    handle,
    kind,
    summary,
    text: m[2]!.trimStart(),
    haystack: [handle, summary, headings.join(" ")].map((s) => s.toLowerCase()),
  };
}

const skills = new Map(SKILL_SOURCES.map(parse).map((s) => [s.handle, s]));

const brief = ({ handle, kind, summary }: Skill): SkillSummary => ({ handle, kind, summary });

/** Skills ranked by keyword overlap on handle (x3), summary (x2) and headings (x1); the workflow Skills when the query has no words. */
export function searchSkills(query: string): SkillSummary[] {
  const words = [...new Set(tokens(query))];
  const all = [...skills.values()];
  if (words.length === 0) return all.filter((s) => s.kind === "workflow").map(brief);
  return all
    .map((s) => {
      const fields = s.haystack.map((h) => new Set(tokens(h)));
      const score = words.reduce(
        (sum, w) =>
          sum +
          (fields[0]!.has(w) ? 3 : 0) +
          (fields[1]!.has(w) ? 2 : 0) +
          (fields[2]!.has(w) ? 1 : 0),
        0,
      );
      return { s, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.s.handle.localeCompare(b.s.handle))
    .slice(0, MAX_RESULTS)
    .map((r) => brief(r.s));
}

/** The Skill's Markdown without its front block, or undefined for an unknown handle. */
export function getSkill(handle: string): string | undefined {
  return skills.get(handle)?.text;
}
