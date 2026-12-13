import { createFileRoute } from "@tanstack/react-router";
import { HistoryIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { RevertSheet } from "@/components/history/revert-sheet";
import { Timeline } from "@/components/history/timeline";
import { EmptyState, InlineError, SkeletonRows } from "@/components/states";
import { fetchHistory, type HistoryItem } from "@/lib/history";
import { usePreview } from "@/lib/preview";

export const Route = createFileRoute("/_auth/forms/$id/history")({ component: HistoryPage });

function HistoryPage() {
  const data = usePreview();
  const formId = data.form.id;
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [reverting, setReverting] = useState<number | null>(null);

  // Live revisions/activity change whenever the draft does; refetch the merged timeline then.
  const stamp = `${data.revisions.length}:${data.activity.length}`;
  useEffect(() => {
    let current = true;
    void stamp;
    void attempt;
    setFailed(false);
    fetchHistory(formId).then(
      (next) => current && setItems(next),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [formId, stamp, attempt]);

  const { refresh } = data;
  const onReverted = useCallback(() => {
    refresh();
    setAttempt((n) => n + 1);
  }, [refresh]);

  return (
    <main className="mx-auto max-w-2xl px-4 py-6">
      {failed ? (
        <InlineError message="โหลดประวัติไม่สำเร็จ" onRetry={() => setAttempt((n) => n + 1)} />
      ) : items === null ? (
        <SkeletonRows rows={5} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<HistoryIcon />}
          title="ยังไม่มีประวัติ"
          description="ทุกการแก้ไขฉบับร่างจะถูกบันทึกไว้ที่นี่ และย้อนกลับได้"
        />
      ) : (
        <Timeline items={items} onRevert={setReverting} />
      )}
      <RevertSheet
        formId={formId}
        target={reverting}
        onClose={() => setReverting(null)}
        onReverted={onReverted}
      />
    </main>
  );
}
