import { cn } from "@coforms/ui/lib/utils";

import { Koala } from "@/components/koala";

/** Koala head + lowercase type. The koala is decorative; the name is "coforms". */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[0.3em] text-display font-semibold select-none",
        className,
      )}
    >
      <Koala size={28} className="size-[1.25em]" />
      <span>
        co<span className="text-primary">forms</span>
      </span>
    </span>
  );
}
