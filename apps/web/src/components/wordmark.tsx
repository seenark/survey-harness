import { cn } from "@coforms/ui/lib/utils";

import { Koala } from "@/components/koala";

/** Koala head + lowercase type; `mark={false}` drops the koala. The koala is decorative; the name is "coforms". */
export function Wordmark({ className, mark = true }: { className?: string; mark?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[0.3em] text-display font-semibold select-none",
        className,
      )}
    >
      {mark ? <Koala size={28} className="size-[1.25em]" /> : null}
      <span>
        co<span className="text-primary">forms</span>
      </span>
    </span>
  );
}
