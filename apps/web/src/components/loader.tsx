import { Loader2 } from "lucide-react";

export default function Loader() {
  return (
    <div
      className="flex h-full items-center justify-center pt-8"
      role="status"
      aria-label="กำลังโหลด"
    >
      <Loader2 className="animate-spin text-muted-foreground motion-reduce:animate-none" />
    </div>
  );
}
