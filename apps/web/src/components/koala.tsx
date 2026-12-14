import type { CSSProperties } from "react";

export type KoalaPose = "default" | "waving" | "empty" | "confused";

// Fur is muted-foreground, muzzle is muted: both flip with the theme, so eyes (background) and nose (foreground) keep contrast.
// Override --koala-* where the shadcn tokens are absent (landing page).
const FUR = "var(--koala-fur, var(--muted-foreground))";
const MUZZLE = "var(--koala-muzzle, var(--muted))";
const INK = "var(--koala-ink, var(--foreground))";
const EYE = "var(--koala-eye, var(--background))";
const ACCENT = "var(--koala-accent, var(--primary))";

/** Flat koala. Decorative by default; pass `title` to expose it to assistive tech. */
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
  const closed = pose === "empty";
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
      {/* shoulders */}
      <ellipse cx="32" cy="62" rx="20" ry="11" fill={FUR} />
      {pose === "waving" ? (
        <g>
          <rect
            x="47"
            y="30"
            width="8"
            height="22"
            rx="4"
            fill={FUR}
            transform="rotate(20 51 48)"
          />
          <circle cx="57" cy="29" r="5" fill={MUZZLE} />
        </g>
      ) : null}
      {/* ears */}
      <circle cx="12" cy="22" r="11" fill={FUR} />
      <circle cx="52" cy="22" r="11" fill={FUR} />
      <circle cx="12" cy="22" r="6" fill={ACCENT} />
      <circle cx="52" cy="22" r="6" fill={ACCENT} />
      {/* head */}
      <ellipse cx="32" cy="34" rx="21" ry="19" fill={FUR} />
      {/* eyes */}
      {closed ? (
        <g stroke={EYE} strokeWidth="2.4" strokeLinecap="round" fill="none">
          <path d="M20 31q3 3 6 0M38 31q3 3 6 0" />
        </g>
      ) : (
        <g fill={EYE}>
          <circle cx="23" cy="31" r="2.6" />
          <circle cx="41" cy={pose === "confused" ? 30 : 31} r={pose === "confused" ? 3.4 : 2.6} />
        </g>
      )}
      {pose === "confused" ? (
        <path d="M37 25l9-2" stroke={EYE} strokeWidth="2.2" strokeLinecap="round" />
      ) : null}
      {/* muzzle + nose */}
      <ellipse cx="32" cy="41" rx="8" ry="6" fill={MUZZLE} />
      <ellipse cx="32" cy="38.5" rx="4.2" ry="3" fill={INK} />
      {/* mouth */}
      {pose === "waving" || pose === "default" ? (
        <path
          d="M28.5 44q3.5 3 7 0"
          stroke={INK}
          strokeWidth="1.6"
          strokeLinecap="round"
          fill="none"
        />
      ) : pose === "confused" ? (
        <path
          d="M28 45q2-2 4 0t4 0"
          stroke={INK}
          strokeWidth="1.6"
          strokeLinecap="round"
          fill="none"
        />
      ) : (
        <ellipse cx="32" cy="45" rx="1.6" ry="1.2" fill={INK} />
      )}
      {pose === "confused" ? (
        <text x="52" y="14" fontSize="14" fontWeight="700" fill={ACCENT} textAnchor="middle">
          ?
        </text>
      ) : null}
    </svg>
  );
}
