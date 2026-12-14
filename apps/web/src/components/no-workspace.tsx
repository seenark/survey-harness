import { Button } from "@coforms/ui/components/button";
import { Link } from "@tanstack/react-router";

import { EmptyState } from "@/components/states";
import { NO_WORKSPACE_MESSAGE } from "@/lib/messages";

/** Shown in place of an admin page to a Member whose account may not build Forms. */
export function NoWorkspace() {
  return (
    <div className="container mx-auto max-w-3xl px-4 py-8">
      <EmptyState
        title={NO_WORKSPACE_MESSAGE}
        action={
          <Button render={<Link to="/me/responses" />} variant="outline">
            คำตอบของฉัน
          </Button>
        }
      />
    </div>
  );
}
