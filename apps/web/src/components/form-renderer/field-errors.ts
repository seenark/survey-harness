import type { Answers, Form } from "@coforms/engine";

import { collectErrors } from "./collect-errors";
import type { FieldError } from "./strings";

/** Which errors are due; the errors themselves are derived from the Form and the answers. */
export type ErrorState = {
  /** The props last seen by `syncErrors`. */
  answers: Answers;
  errors: Record<string, FieldError> | undefined;
  /** Questions whose answer is checked: left with an answer, or pressed. */
  checked: ReadonlySet<string>;
  /** Questions a press found empty though required. */
  missing: ReadonlySet<string>;
  /** Server refusals still standing. */
  refused: Readonly<Record<string, FieldError>>;
  /** The last press was refused. */
  blocked: boolean;
};

export function isAnswered(v: Answers[string]): boolean {
  if (v === undefined || v === null || v === "" || v === false) return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v).length > 0;
  return true;
}

export function initialErrors(
  form: Form,
  answers: Answers,
  errors: Record<string, FieldError> | undefined,
): ErrorState {
  const none: ErrorState = {
    answers,
    errors: undefined,
    checked: new Set(),
    missing: new Set(),
    refused: {},
    blocked: false,
  };
  return syncErrors(form, none, answers, errors);
}

/**
 * Follows the answers and the server reply. A changed answer drops its refusal. An emptied one that
 * showed an error now shows that it is required, if it is; any other is unchecked until it is left
 * or pressed again. A new reply replaces the refusals. Returns `state` itself when neither changed.
 */
export function syncErrors(
  form: Form,
  state: ErrorState,
  answers: Answers,
  errors: Record<string, FieldError> | undefined,
): ErrorState {
  if (answers === state.answers && errors === state.errors) return state;
  const checked = new Set(state.checked);
  const missing = new Set(state.missing);
  let refused = { ...state.refused };
  let { blocked } = state;
  for (const id of new Set([...checked, ...missing, ...Object.keys(refused)])) {
    if (answers[id] === state.answers[id]) continue;
    delete refused[id];
    if (isAnswered(answers[id])) continue;
    const wasShown = Object.hasOwn(visibleErrors(form, state.answers, state), id);
    if (wasShown && collectErrors(form, answers)[id]?.code === "required") missing.add(id);
    else {
      checked.delete(id);
      missing.delete(id);
    }
  }
  if (errors !== state.errors) {
    refused = { ...errors };
    for (const id of Object.keys(refused)) checked.add(id);
    blocked = Object.keys(refused).length > 0;
  }
  return { answers, errors, checked, missing, refused, blocked };
}

/** Focus left the whole question. */
export function leaveQuestion(state: ErrorState, id: string): ErrorState {
  if (state.checked.has(id) || !isAnswered(state.answers[id])) return state;
  return { ...state, checked: new Set(state.checked).add(id) };
}

/** Next or Submit: `found` is what `collectErrors` refused within `scope` (the whole Form if absent). */
export function pressButton(
  state: ErrorState,
  found: Record<string, FieldError>,
  scope?: ReadonlySet<string>,
): ErrorState {
  const checked = new Set(state.checked);
  const missing = new Set(state.missing);
  for (const id of scope ?? Object.keys(state.answers)) {
    if (isAnswered(state.answers[id])) checked.add(id);
  }
  for (const [id, e] of Object.entries(found)) {
    checked.add(id);
    if (e.code === "required") missing.add(id);
  }
  return { ...state, checked, missing, blocked: Object.keys(found).length > 0 };
}

/** The errors to show now, one per question. */
export function visibleErrors(
  form: Form,
  answers: Answers,
  state: ErrorState,
): Record<string, FieldError> {
  const out: Record<string, FieldError> = {};
  if (state.checked.size > 0 || state.missing.size > 0) {
    for (const [id, e] of Object.entries(collectErrors(form, answers))) {
      if ((e.code === "required" ? state.missing : state.checked).has(id)) out[id] = e;
    }
  }
  return Object.assign(out, state.refused);
}
