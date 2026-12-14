import { defaultTheme, type Form } from "@coforms/engine";
import type * as React from "react";

const RADIUS = { none: "0px", small: "4px", medium: "8px", large: "16px" } as const;

/** Black or white, whichever reads better on `hex` (#rgb or #rrggbb). */
function contrastOn(hex: string): string {
  const h = hex.slice(1);
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  // 0.179 is where white and black text have equal contrast, so this picks the better of the two.
  return luminance > 0.179 ? "#000000" : "#ffffff";
}

/** CSS variables (`--co-*`) the renderer's components read, derived from `form.theme`. */
export function themeStyle(form: Form): React.CSSProperties {
  const t = { ...defaultTheme, ...form.theme };
  const lightBg = contrastOn(t.background) === "#000000";
  return {
    "--co-brand": t.brandColor,
    "--co-on-brand": contrastOn(t.brandColor),
    "--co-text": t.textColor,
    "--co-bg": t.background,
    // Neutral error red, tuned to read on light or dark backgrounds.
    "--co-error": lightBg ? "#c0352b" : "#ff8f85",
    "--co-surface": `color-mix(in srgb, ${t.textColor} ${lightBg ? 4 : 6}%, ${t.background})`,
    // Native controls (date picker, select, file input) follow the form's background, not the admin theme.
    colorScheme: lightBg ? "light" : "dark",
    "--co-radius": RADIUS[t.roundness],
    "--co-border": `color-mix(in srgb, ${t.textColor} 30%, transparent)`,
    "--co-muted": `color-mix(in srgb, ${t.textColor} 65%, transparent)`,
    "--co-warning": lightBg ? "#8a5a00" : "#ffcf66",
    "--co-warning-soft": `color-mix(in srgb, ${lightBg ? "#e0a100" : "#ffcf66"} 14%, ${t.background})`,
    "--co-brand-soft": `color-mix(in srgb, ${t.brandColor} 12%, ${t.background})`,
    backgroundColor: t.background,
    color: t.textColor,
  } as React.CSSProperties;
}
