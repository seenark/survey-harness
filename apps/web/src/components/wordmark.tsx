import { cn } from "@survey-harness/ui/lib/utils";

/** Type-only wordmark. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("text-display font-semibold select-none", className)}>
      Survey<span className="text-primary"> Harness</span>
    </span>
  );
}
