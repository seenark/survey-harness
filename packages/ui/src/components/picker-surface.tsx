"use client";

import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { Sheet } from "@coforms/ui/components/sheet";
import { cn } from "@coforms/ui/lib/utils";
import * as React from "react";

const NARROW = "(max-width: 639px)";

function useIsNarrow() {
  const [narrow, setNarrow] = React.useState(false);
  React.useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return narrow;
}

type PickerSurfaceProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Heading for the bottom sheet (narrow screens). */
  title: React.ReactNode;
  closeLabel?: string;
  triggerProps: Omit<React.ComponentProps<"button">, "children" | "onClick"> & {
    "data-slot"?: string;
  };
  triggerChildren: React.ReactNode;
  popupClassName?: string;
  children: React.ReactNode;
};

/** Trigger button plus its panel: anchored popover on wide screens, bottom sheet under 640px. */
function PickerSurface({
  open,
  onOpenChange,
  title,
  closeLabel,
  triggerProps,
  triggerChildren,
  popupClassName,
  children,
}: PickerSurfaceProps) {
  const narrow = useIsNarrow();

  if (narrow) {
    return (
      <>
        <button
          type="button"
          {...triggerProps}
          onClick={() => onOpenChange(!open)}
        >
          {triggerChildren}
        </button>
        <Sheet
          open={open}
          onOpenChange={onOpenChange}
          title={title}
          closeLabel={closeLabel}
          className="text-[var(--co-text,var(--popover-foreground))]"
        >
          {children}
        </Sheet>
      </>
    );
  }

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <PopoverPrimitive.Trigger type="button" {...triggerProps}>
        {triggerChildren}
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner side="bottom" align="start" sideOffset={4} className="z-50">
          <PopoverPrimitive.Popup
            className={cn(
              "rounded-[var(--co-radius,0.5rem)] border border-[var(--co-border,var(--border))] bg-[var(--co-surface,var(--popover))] text-[var(--co-text,var(--popover-foreground))] shadow-lg outline-none",
              popupClassName,
            )}
          >
            {children}
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

export { PickerSurface };
