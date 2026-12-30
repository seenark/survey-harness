import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

import { RevertSheet } from "@/components/history/revert-sheet";
import { Timeline } from "@/components/history/timeline";
import { EmptyState, InlineError, SkeletonRows } from "@/components/states";
import { fetchHistory, type HistoryItem } from "@/lib/history";
import { useFormLive } from "@/lib/form-live";
import { FORM_WIDTH } from "@/lib/form-width";

export const Route = createFileRoute("/_auth/forms/$id/history")({ component: HistoryPage });

function HistoryPage() {
  const data = useFormLive();
  const formId = data.form.id;
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [reverting, setReverting] = useState<number | null>(null);

  // Every live reload (any server event, or a reconnect) replaces this array, even when its
  // length stays the same; refetch the merged timeline then.
  const { activity } = data;
  useEffect(() => {
    let current = true;
    void activity;
    void attempt;
    setFailed(false);
    fetchHistory(formId).then(
      (next) => current && setItems(next),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [formId, activity, attempt]);

  const { refresh } = data;
  const onReverted = useCallback(() => {
    refresh();
    setAttempt((n) => n + 1);
  }, [refresh]);

  return (
    <main className={`${FORM_WIDTH} py-6 *:max-w-2xl`}>
      {failed ? (
        <InlineError message="โหลดประวัติไม่สำเร็จ" onRetry={() => setAttempt((n) => n + 1)} />
      ) : items === null ? (
        <SkeletonRows rows={5} />
      ) : items.length === 0 ? (
        <EmptyState title="ยังไม่มีประวัติ" description="ทุกการแก้ไขฉบับร่างจะถูกบันทึกไว้ที่นี่ และย้อนกลับได้" />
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
