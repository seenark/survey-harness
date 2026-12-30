import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useMemo } from "react";

import { FormRenderer } from "@/components/form-renderer";
import { InlineError } from "@/components/states";
import { MemberNotFoundError, fetchMemberResponse } from "@/lib/member-api";

export const Route = createFileRoute("/_member/me/responses/$id")({
  loader: ({ params }) => fetchMemberResponse(params.id),
  errorComponent: ({ error, reset }) => {
    const router = useRouter();
    return error instanceof MemberNotFoundError ? (
      <div className="container mx-auto max-w-3xl space-y-4 px-4 py-8">
        <p>ไม่พบคำตอบนี้</p>
        <Link to="/me/responses" className="underline underline-offset-4">
          คำตอบของฉัน
        </Link>
      </div>
    ) : (
      <div className="container mx-auto max-w-3xl px-4 py-8">
        <InlineError
          message="โหลดคำตอบไม่สำเร็จ"
          onRetry={() => {
            reset();
            void router.invalidate();
          }}
        />
      </div>
    );
  },
  component: MyResponsePage,
});

const noop = () => {};

function MyResponsePage() {
  const response = Route.useLoaderData();
  const files = useMemo(
    () =>
      Object.fromEntries(
        response.files.map((f) => [f.fileId, { filename: f.filename, size: f.size, url: f.url }]),
      ),
    [response],
  );
  return (
    <>
      <p
        role="note"
        className="border-b bg-muted px-4 py-2 text-center text-sm text-muted-foreground"
      >
        คำตอบที่ส่งแล้วแก้ไขไม่ได้
      </p>
      <FormRenderer
        form={response.document}
        answers={response.answers}
        onChange={noop}
        files={files}
        readOnly
      />
    </>
  );
}
