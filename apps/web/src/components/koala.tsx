import type { CSSProperties } from "react";

export type KoalaPose = "default" | "waving" | "empty" | "confused";

// Fixed fur colours read as a koala on both light and dark surfaces; override with --koala-*.
const FUR = "var(--koala-fur, #8e959c)";
const FLUFF = "var(--koala-fluff, #e4e7ea)";
const INK = "var(--koala-ink, #22272b)";
const ACCENT = "var(--koala-accent, var(--primary, #0f766e))";

/** Flat koala: wide head, big fluffy ears, large spoon nose. Decorative unless `title` is set. */
export function Koala({
  pose = "default",
  size = 160,
  title,
  className,
  style,
}: {
  pose?: KoalaPose;
  size?: number;
  title?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const asleep = pose === "empty";
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      style={style}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {/* body with a pale chest */}
      <ellipse cx="32" cy="64" rx="19" ry="13" fill={FUR} />
      <ellipse cx="32" cy="64" rx="10" ry="9" fill={FLUFF} />
      {/* ears: big, round, set wide, with fluffy pale insides */}
      <circle cx="11" cy="22" r="11" fill={FUR} />
      <circle cx="53" cy="22" r="11" fill={FUR} />
      <circle cx="12" cy="23" r="7" fill={FLUFF} />
      <circle cx="52" cy="23" r="7" fill={FLUFF} />
      {/* head: wider than tall */}
      <ellipse cx="32" cy="33" rx="21" ry="18" fill={FUR} />
      {/* cheeks */}
      <circle cx="17.5" cy="40" r="2.6" fill={ACCENT} opacity="0.28" />
      <circle cx="46.5" cy="40" r="2.6" fill={ACCENT} opacity="0.28" />
      {pose === "waving" ? (
        <g>
          <path d="M50 63 L55.5 47" stroke={FUR} strokeWidth="9" strokeLinecap="round" />
          <circle cx="56" cy="44" r="6" fill={FUR} />
          <ellipse cx="56" cy="45" rx="3" ry="2.4" fill={FLUFF} />
          <g fill={INK}>
            <circle cx="52.6" cy="40.6" r="0.9" />
            <circle cx="56" cy="39.2" r="0.9" />
            <circle cx="59.4" cy="40.6" r="0.9" />
          </g>
        </g>
      ) : null}
      {/* eyes */}
      {asleep ? (
        <path
          d="M19.5 31q3 2.6 6 0M38.5 31q3 2.6 6 0"
          stroke={INK}
          strokeWidth="1.8"
          strokeLinecap="round"
          fill="none"
        />
      ) : (
        <g>
          <circle cx="22.5" cy="30.5" r="2.3" fill={INK} />
          <circle cx="41.5" cy="30.5" r="2.3" fill={INK} />
          <circle cx="23.3" cy="29.7" r="0.75" fill="#fff" />
          <circle cx="42.3" cy="29.7" r="0.75" fill="#fff" />
        </g>
      )}
      {pose === "confused" ? (
        <path d="M38 25.5l7-1.6" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
      ) : null}
      {/* the koala's big spoon-shaped nose */}
      <path
        d="M32 30c3.6 0 5.4 2.8 5.4 6.6 0 4.6-2.4 7.4-5.4 7.4s-5.4-2.8-5.4-7.4c0-3.8 1.8-6.6 5.4-6.6z"
        fill={INK}
      />
      <ellipse cx="30.4" cy="33.4" rx="1.2" ry="1.8" fill="#fff" opacity="0.35" />
      {/* mouth */}
      {pose === "confused" ? (
        <path
          d="M28.5 47.5q1.75-1.6 3.5 0t3.5 0"
          stroke={INK}
          strokeWidth="1.4"
          strokeLinecap="round"
          fill="none"
        />
      ) : asleep ? (
        <ellipse cx="32" cy="47.2" rx="1.3" ry="1" fill={INK} />
      ) : (
        <path
          d="M29 46.4q3 2.4 6 0"
          stroke={INK}
          strokeWidth="1.4"
          strokeLinecap="round"
          fill="none"
        />
      )}
      {asleep ? (
        <text x="54" y="12" fontSize="9" fontWeight="700" fill={ACCENT} textAnchor="middle">
          z
        </text>
      ) : null}
      {pose === "confused" ? (
        <text x="54" y="12" fontSize="12" fontWeight="700" fill={ACCENT} textAnchor="middle">
          ?
        </text>
      ) : null}
    </svg>
  );
}
