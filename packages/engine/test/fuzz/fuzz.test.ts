import { test } from "bun:test";
import fc from "fast-check";
import {
  answersFor,
  formArb,
  operationsFor,
  opSpecsArb,
  picksArb,
  rawJsonArb,
  renameArb,
  renameFor,
} from "./generators";
import { checkEdits, checkNeverVisible, checkParse, checkRename, checkSubmission } from "./rules";

// Unset: the short run of `bun run test`, a fixed seed and fixed run counts.
// Set by run.ts (`bun run fuzz`): FUZZ_MINUTES, FUZZ_SEED, FUZZ_PATH.
const minutes = Number(process.env.FUZZ_MINUTES ?? 0);
const seed = Number(process.env.FUZZ_SEED ?? 90);
const path = process.env.FUZZ_PATH;
const PROPERTIES = 5;
const share = (minutes * 60_000) / PROPERTIES;

function fuzz<T>(
  name: string,
  runs: number,
  arb: fc.Arbitrary<T>,
  check: (value: T) => void,
): void {
  test(
    name,
    () => {
      const out = fc.check(fc.property(arb, check), {
        seed,
        ...(path !== undefined && { path }),
        // An interrupted run passes unless it failed or never completed a run.
        ...(minutes > 0
          ? { numRuns: Number.POSITIVE_INFINITY, interruptAfterTimeLimit: share }
          : { numRuns: runs }),
      });
      if (!out.failed) return;
      const smallest = JSON.stringify(
        out.counterexample?.[0],
        (_key, v: unknown) => (typeof v === "number" && !Number.isFinite(v) ? String(v) : v),
        2,
      );
      throw new Error(
        [
          `${name} failed`,
          `seed: ${out.seed}`,
          `path: ${out.counterexamplePath}`,
          `replay: bun run fuzz --seed ${out.seed} --path "${out.counterexamplePath ?? ""}" -t "${name}"`,
          `smallest failing case: ${smallest}`,
          out.errorInstance instanceof Error
            ? (out.errorInstance.stack ?? out.errorInstance.message)
            : String(out.error),
        ].join("\n"),
      );
    },
    // Time beyond the share is for shrinking a failure.
    minutes > 0 ? share + 600_000 : 60_000,
  );
}

const form = formArb({ sections: 3, items: 4 });

fuzz(
  "rule 1: edits",
  60,
  fc
    .record({ form, specs: opSpecsArb, published: fc.boolean(), picks: picksArb })
    .map(({ form, specs, published, picks }) => ({
      form,
      ops: operationsFor(form, specs),
      published,
      answers: answersFor(form, picks),
    })),
  ({ form, ops, published, answers }) => checkEdits(form, ops, published, answers),
);

fuzz(
  "rule 2: renames",
  300,
  fc.record({ form, spec: renameArb, picks: picksArb }).map(({ form, spec, picks }) => ({
    form,
    rename: renameFor(form, spec),
    answers: answersFor(form, picks),
  })),
  ({ form, rename, answers }) => checkRename(form, rename, answers),
);

fuzz(
  "rule 3: never visible",
  100,
  fc
    .record({
      form: formArb({ sections: 2, items: 3 }),
      pickSets: fc.array(picksArb, { minLength: 8, maxLength: 8 }),
    })
    .map(({ form, pickSets }) => ({
      form,
      answerSets: pickSets.map((picks) =>
        answersFor(
          form,
          picks.map((pick) => ({ ...pick, fit: true })),
        ),
      ),
    })),
  ({ form, answerSets }) => checkNeverVisible(form, answerSets),
);

fuzz(
  "rule 4: submissions",
  500,
  fc
    .record({ form, picks: picksArb })
    .map(({ form, picks }) => ({ form, answers: answersFor(form, picks) })),
  ({ form, answers }) => checkSubmission(form, answers),
);

fuzz("raw JSON", 300, rawJsonArb, checkParse);
