"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { cn } from "@coforms/ui/lib/utils";
import { crossFade, springs } from "@coforms/ui/lib/motion";
import { AnimatePresence, motion, useDragControls, useReducedMotion } from "motion/react";
import { XIcon } from "lucide-react";
import * as React from "react";

const WIDE = "(min-width: 768px)";

function useIsWide() {
  const [wide, setWide] = React.useState(false);
  React.useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return wide;
}

type SheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  closeLabel?: string;
  className?: string;
  children: React.ReactNode;
  /** Pinned below the scrolling body, for the sheet's main action. */
  footer?: React.ReactNode;
};

/** Side sheet on wide screens; bottom sheet (drag to dismiss) on phones. Escape and scrim close it. */
function Sheet({
  open,
  onOpenChange,
  title,
  description,
  closeLabel = "ปิด",
  className,
  children,
  footer,
}: SheetProps) {
  return (
    <AnimatePresence>
      {open ? (
        <SheetContent
          key="sheet"
          onOpenChange={onOpenChange}
          title={title}
          description={description}
          closeLabel={closeLabel}
          className={className}
          footer={footer}
        >
          {children}
        </SheetContent>
      ) : null}
    </AnimatePresence>
  );
}

function SheetContent({
  onOpenChange,
  title,
  description,
  closeLabel,
  className,
  children,
  footer,
}: Omit<SheetProps, "open">) {
  const wide = useIsWide();
  const reduced = useReducedMotion();
  const controls = useDragControls();
  const close = () => onOpenChange(false);

  const hidden = reduced ? { opacity: 0 } : wide ? { x: "100%" } : { y: "100%" };
  const shown = reduced ? { opacity: 1 } : wide ? { x: 0 } : { y: 0 };

  return (
    <DialogPrimitive.Root open onOpenChange={(o) => !o && close()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Popup data-slot="sheet" className="fixed inset-0 z-50 outline-none">
          <motion.div
            data-slot="sheet-scrim"
            className="absolute inset-0 bg-black/40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={crossFade}
            onClick={close}
          />
          <motion.div
            data-slot="sheet-panel"
            className={cn(
              "absolute flex flex-col bg-popover text-popover-foreground shadow-2xl",
              wide
                ? "inset-y-0 right-0 w-[min(32rem,100vw)] border-l"
                : "inset-x-0 bottom-0 max-h-[90dvh] rounded-t-2xl border-t",
              className,
            )}
            initial={hidden}
            animate={shown}
            exit={hidden}
            transition={reduced ? crossFade : springs.default}
            drag={wide || reduced ? false : "y"}
            dragControls={controls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.08, bottom: 0.7 }}
            dragTransition={{ bounceStiffness: 420, bounceDamping: 32 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 120 || info.velocity.y > 500) close();
            }}
          >
            {wide ? null : (
              <div
                className="flex shrink-0 cursor-grab touch-none justify-center pt-2 pb-1 active:cursor-grabbing"
                onPointerDown={(e) => controls.start(e)}
              >
                <span className="h-1 w-9 rounded-full bg-muted-foreground/40" />
              </div>
            )}
            <div className="flex items-start justify-between gap-4 px-5 pt-3 pb-2">
              <div className="min-w-0">
                <DialogPrimitive.Title className="text-title text-base font-semibold">
                  {title}
                </DialogPrimitive.Title>
                {description ? (
                  <DialogPrimitive.Description className="mt-1 text-sm text-muted-foreground">
                    {description}
                  </DialogPrimitive.Description>
                ) : null}
              </div>
              <DialogPrimitive.Close
                aria-label={closeLabel}
                className="-mr-1.5 flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-[background-color,transform] hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-95"
              >
                <XIcon className="size-4" />
              </DialogPrimitive.Close>
            </div>
            <div
              className={cn(
                "min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-2",
                footer ? "pb-4" : "pb-[max(1.25rem,env(safe-area-inset-bottom))]",
              )}
            >
              {children}
            </div>
            {footer ? (
              <div className="shrink-0 border-t bg-popover px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                {footer}
              </div>
            ) : null}
          </motion.div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export { Sheet };
