import { Button } from "@survey-harness/ui/components/button";
import { Sheet } from "@survey-harness/ui/components/sheet";
import { useState } from "react";

import { revertToRevision } from "@/lib/history";

type Props = {
  formId: string;
  /** Revision to restore; null closes the sheet. */
  target: number | null;
  onClose: () => void;
  onReverted: () => void;
};

export function RevertSheet({ formId, target, onClose, onReverted }: Props) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const close = () => {
    setFailed(false);
    onClose();
  };

  const confirm = async () => {
    if (target === null) return;
    setBusy(true);
    setFailed(false);
    try {
      await revertToRevision(formId, target);
      onReverted();
      close();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={target !== null}
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
      title={`ย้อนฉบับร่างกลับไปเป็นการแก้ไขครั้งที่ ${target ?? ""}?`}
      description="ฉบับร่างจะกลับไปเหมือนตอนนั้น และบันทึกเป็นการแก้ไขครั้งใหม่ ไม่มีอะไรหาย"
    >
      <div className="space-y-3 p-4">
        {failed ? (
          <p role="alert" className="text-sm text-destructive">
            ย้อนกลับไม่สำเร็จ ลองใหม่อีกครั้ง
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close} disabled={busy}>
            ยกเลิก
          </Button>
          <Button onClick={() => void confirm()} disabled={busy}>
            ย้อนกลับ
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
