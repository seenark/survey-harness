import { Button } from "@survey-harness/ui/components/button";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

/** Read-only value with a copy button; confirms via toast. */
export function CopyField({ value, label = "คัดลอก" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success("คัดลอก URL แล้ว");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("คัดลอกไม่สำเร็จ เลือก URL แล้วคัดลอกด้วยตนเอง");
    }
  }

  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 overflow-x-auto rounded-md border bg-muted px-3 py-2.5 font-mono text-sm whitespace-nowrap">
        {value}
      </code>
      <Button
        variant="outline"
        className="h-11 shrink-0 active:scale-[0.97] sm:h-9"
        onClick={() => void copy()}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
        {copied ? "คัดลอกแล้ว" : label}
      </Button>
    </div>
  );
}
