import { Button } from "@coforms/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@coforms/ui/components/empty";
import { Skeleton } from "@coforms/ui/components/skeleton";
import { cn } from "@coforms/ui/lib/utils";
import { AlertCircleIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Koala } from "@/components/koala";

/** Paragraph-shaped placeholder; last line is shorter like real text. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn("space-y-2", className)} aria-hidden>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton
          key={i}
          className={cn("h-4", i === lines - 1 && lines > 1 ? "w-2/3" : "w-full")}
        />
      ))}
    </div>
  );
}

/** List-row placeholder: leading block, two text lines, trailing chip. */
export function SkeletonRows({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div
      className={cn("divide-y rounded-lg border bg-card", className)}
      role="status"
      aria-label="กำลังโหลด"
    >
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 p-4">
          <Skeleton className="size-9 shrink-0 rounded-md" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-6 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

/** Card-shaped placeholder with a title and body lines. */
export function SkeletonCard({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div
      className={cn("space-y-4 rounded-lg border bg-card p-5", className)}
      role="status"
      aria-label="กำลังโหลด"
    >
      <Skeleton className="h-5 w-1/3" />
      <SkeletonText lines={lines} />
    </div>
  );
}

/** Empty state with exactly one next step. */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia>
          <Koala pose="empty" size={96} />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description ? <EmptyDescription>{description}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}

/** Inline failure with a retry button. */
export function InlineError({
  message = "เกิดข้อผิดพลาด",
  onRetry,
  className,
}: {
  message?: string;
  onRetry: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm",
        className,
      )}
    >
      <AlertCircleIcon className="size-4 shrink-0 text-destructive" />
      <span className="min-w-0 flex-1">{message}</span>
      <Button variant="outline" size="sm" onClick={onRetry}>
        ลองใหม่
      </Button>
    </div>
  );
}

/** Full-area failure or not-found: confused koala, a message, an optional action. */
export function ErrorState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <Empty role="alert">
      <EmptyHeader>
        <EmptyMedia>
          <Koala pose="confused" size={96} />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description ? <EmptyDescription>{description}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}
