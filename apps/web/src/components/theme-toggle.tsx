import { Button } from "@survey-harness/ui/components/button";
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

const NEXT = { system: "light", light: "dark", dark: "system" } as const;
const LABEL = {
  system: "Theme: system",
  light: "Theme: Latte (light)",
  dark: "Theme: Mocha (dark)",
};

/** Cycles system → Latte → Mocha. */
export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const current = (mounted && theme && theme in NEXT ? theme : "system") as keyof typeof NEXT;
  const Icon = current === "light" ? SunIcon : current === "dark" ? MoonIcon : MonitorIcon;

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`${LABEL[current]}. Switch theme`}
      title={LABEL[current]}
      onClick={() => setTheme(NEXT[current])}
    >
      <Icon />
    </Button>
  );
}
