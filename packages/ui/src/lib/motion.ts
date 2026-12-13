import { useReducedMotion, type Transition } from "motion/react";

/** Springs per apple-design: critically damped by default; bounce only on flick release. */
export const springs = {
  default: { type: "spring", visualDuration: 0.35, bounce: 0 },
  snappy: { type: "spring", visualDuration: 0.25, bounce: 0 },
  flick: { type: "spring", visualDuration: 0.4, bounce: 0.25 },
} as const satisfies Record<string, Transition>;

/** Replaces every spring under prefers-reduced-motion. */
export const crossFade: Transition = { duration: 0.15, ease: "easeOut" };

export function useSpring(preset: keyof typeof springs = "default"): Transition {
  return useReducedMotion() ? crossFade : springs[preset];
}
