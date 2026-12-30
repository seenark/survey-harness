import type { Answers, Form } from "@coforms/engine";
import type { SubmissionError } from "@coforms/engine";
import { simulate, walkQuestions } from "@coforms/engine";
import type { FieldError } from "@/components/form-renderer/strings";

import { formatRefusal } from "./messages";

export type TryOutcome =
  | { ok: true }
  | { ok: false; errors: Record<string, FieldError>; message: string | null };

export type TestExpectation = {
  visible: string[];
  required: string[];
  options?: Record<string, string[]>;
};

const base = (id: string) => `/api/forms/${encodeURIComponent(id)}`;

async function send(path: string, body: unknown) {
  const res = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json: unknown = await res.json().catch(() => null);
  return { res, json };
}

/** Sends the answers as a test response; 422 errors are mapped to question ids. */
export async function submitTestResponse(formId: string, answers: Answers): Promise<TryOutcome> {
  const { res, json } = await send(`${base(formId)}/test-responses`, { answers });
  if (res.ok) return { ok: true };
  const errors: Record<string, FieldError> = {};
  if (res.status === 422 && json && typeof json === "object" && "errors" in json) {
    const list = json.errors;
    if (Array.isArray(list)) {
      for (const { questionId, ...e } of list as SubmissionError[]) errors[questionId] ??= e;
    }
  }
  return {
    ok: false,
    errors,
    message:
      Object.keys(errors).length > 0 ? null : formatRefusal(json, "ส่งคำตอบทดสอบไม่สำเร็จ ลองอีกครั้ง"),
  };
}

/** What the Draft does for these answers, frozen as a test case's expectations. */
export function buildExpectation(document: Form, answers: Answers): TestExpectation {
  const sim = simulate(document, answers);
  const options: Record<string, string[]> = {};
  walkQuestions(document, (q) => {
    // Only single_choice options can be asserted in tests (`expect.options`).
    const visible = sim.visibleOptions[q.id];
    if (q.type === "single_choice" && q.options.some((o) => o.show_if) && visible) {
      options[q.id] = visible;
    }
  });
  return {
    visible: sim.visibleQuestions,
    required: sim.requiredQuestions,
    ...(Object.keys(options).length > 0 ? { options } : {}),
  };
}

export async function saveAsTest(
  formId: string,
  input: { name: string; answers: Answers; expect: TestExpectation; replace?: boolean },
): Promise<{ ok: true; passed: boolean } | { ok: false; exists: boolean; message: string }> {
  const { res, json } = await send(`${base(formId)}/test-cases`, input);
  if (!res.ok) {
    const exists =
      !!json && typeof json === "object" && "code" in json && json.code === "test_case_exists";
    return {
      ok: false,
      exists,
      message: formatRefusal(json, "บันทึกกรณีทดสอบไม่สำเร็จ ลองอีกครั้ง"),
    };
  }
  const passed = !!json && typeof json === "object" && "passed" in json && json.passed === true;
  return { ok: true, passed };
}

export async function reportWrongPath(
  formId: string,
  input: { body: string; answers: Answers },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { res, json } = await send(`${base(formId)}/comments`, { ...input, kind: "wrong_path" });
  return res.ok
    ? { ok: true }
    : { ok: false, message: formatRefusal(json, "ส่งความคิดเห็นไม่สำเร็จ ลองอีกครั้ง") };
}
