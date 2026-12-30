import type { Form, Issue, Question, TestDiff, UncoveredCondition } from "@coforms/engine";
import { walkQuestions } from "@coforms/engine";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import { fetchForm, type FormDetail } from "@/lib/forms";
import type { Blocker } from "@/lib/messages";

export type DraftStatus = {
  issues: Issue[];
  tests: {
    results: { id: string; name: string; passed: boolean; diff: TestDiff[] }[];
    uncoveredConditions: UncoveredCondition[];
  };
  publishable: boolean;
  blockers: Blocker[];
};
export type Publication = {
  pending: { id: string; requestedByLabel: string; createdAt: string } | null;
  versions: { number: number; publishedAt: string }[];
  liveVersion: number | null;
  draftDiffers: boolean;
  publicUrl: string;
};
export type ActivityEntry = {
  id: string;
  kind: string;
  params: Record<string, unknown>;
  message: string;
  createdAt: string;
};
export type CommentItem = {
  id: string;
  questionId: string | null;
  kind: "comment" | "wrong_path";
  body: string;
  answers: Record<string, unknown> | null;
  status: "open" | "resolved";
  resolution: string | null;
  createdAt: string;
  resolvedAt: string | null;
};
export type RevisionItem = {
  number: number;
  authorKind: "ai" | "admin";
  authorLabel: string;
  operations: { type: string; ids: string[] }[];
  createdAt: string;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers: init?.body ? { "content-type": "application/json" } : undefined,
  });
  if (!res.ok) throw new Error(`${init?.method ?? "GET"} ${path} failed: ${res.status}`);
  return res.json();
}

const base = (id: string) => `/api/forms/${encodeURIComponent(id)}`;

export const fetchStatus = (id: string) => request<DraftStatus>(`${base(id)}/status`);
export const fetchPublication = (id: string) => request<Publication>(`${base(id)}/publication`);
export const fetchActivity = async (id: string) =>
  (await request<{ entries: ActivityEntry[] }>(`${base(id)}/activity?limit=50`)).entries;
export const fetchComments = async (id: string) =>
  (await request<{ comments: CommentItem[] }>(`${base(id)}/comments`)).comments;
export const fetchRevisions = async (id: string) =>
  (await request<{ revisions: RevisionItem[] }>(`${base(id)}/revisions`)).revisions;

export const postComment = (id: string, input: { questionId?: string; body: string }) =>
  request<CommentItem>(`${base(id)}/comments`, { method: "POST", body: JSON.stringify(input) });
export const resolveComment = (id: string, commentId: string) =>
  request<CommentItem>(`${base(id)}/comments/${encodeURIComponent(commentId)}/resolve`, {
    method: "POST",
    body: JSON.stringify({}),
  });

export type TextEditInput = {
  /** An item or section id, or `form`. */
  id: string;
  field:
    | "title"
    | "description"
    | "body"
    | "caption"
    | "welcome.title"
    | "welcome.body"
    | "ending.title"
    | "ending.body"
    | "option";
  optionValue?: string;
  value: string;
};
/** Saves text edits as one admin Revision; the canvas updates through the live events. */
export const patchText = (formId: string, edits: TextEditInput[]) =>
  request<{ revision: number }>(`${base(formId)}/draft/text`, {
    method: "PATCH",
    body: JSON.stringify({ edits }),
  });

/** Ids of questions that are new or differ (own fields, not children) between two documents. */
export function changedQuestionIds(prev: Form, next: Form): Set<string> {
  const signatures = (form: Form) => {
    const map = new Map<string, string>();
    walkQuestions(form, (q: Question) =>
      map.set(q.id, JSON.stringify({ ...q, children: undefined })),
    );
    return map;
  };
  const before = signatures(prev);
  const changed = new Set<string>();
  for (const [id, signature] of signatures(next)) {
    if (before.get(id) !== signature) changed.add(id);
  }
  return changed;
}

const HIGHLIGHT_MS = 4000;
const REFRESH_DEBOUNCE_MS = 80;

export type FormLiveData = {
  form: FormDetail;
  status: DraftStatus | null;
  publication: Publication | null;
  activity: ActivityEntry[];
  comments: CommentItem[];
  revisions: RevisionItem[];
  /** Question ids that changed in the latest update; cleared after a few seconds. */
  highlighted: ReadonlySet<string>;
  connected: boolean;
  refresh: () => void;
};

/**
 * Live data for a Form's pages: loads everything, then refetches on every server event.
 * EventSource reconnects by itself; each (re)connect triggers a refetch to catch up.
 */
export function useFormLiveData(initial: FormDetail): FormLiveData {
  const formId = initial.id;
  const [form, setForm] = useState(initial);
  const [status, setStatus] = useState<DraftStatus | null>(null);
  const [publication, setPublication] = useState<Publication | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [revisions, setRevisions] = useState<RevisionItem[]>([]);
  const [highlighted, setHighlighted] = useState<ReadonlySet<string>>(new Set());
  const [connected, setConnected] = useState(false);
  const documentRef = useRef(initial.document);
  const highlightTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const load = useCallback(async () => {
    const [nextForm, nextStatus, nextPublication, nextActivity, nextComments, nextRevisions] =
      await Promise.all([
        fetchForm(formId),
        fetchStatus(formId),
        fetchPublication(formId),
        fetchActivity(formId),
        fetchComments(formId),
        fetchRevisions(formId),
      ]);
    const changed = changedQuestionIds(documentRef.current, nextForm.document);
    documentRef.current = nextForm.document;
    setForm(nextForm);
    setStatus(nextStatus);
    setPublication(nextPublication);
    setActivity(nextActivity);
    setComments(nextComments);
    setRevisions(nextRevisions);
    if (changed.size > 0) {
      setHighlighted(changed);
      clearTimeout(highlightTimer.current);
      highlightTimer.current = setTimeout(() => setHighlighted(new Set()), HIGHLIGHT_MS);
    }
  }, [formId]);

  const pending = useRef<ReturnType<typeof setTimeout>>(undefined);
  const refresh = useCallback(() => {
    clearTimeout(pending.current);
    pending.current = setTimeout(() => void load().catch(() => {}), REFRESH_DEBOUNCE_MS);
  }, [load]);

  useEffect(() => {
    const source = new EventSource(`${base(formId)}/events`, { withCredentials: true });
    source.onopen = () => {
      setConnected(true);
      refresh();
    };
    source.onerror = () => setConnected(false);
    for (const type of [
      "draft_changed",
      "tests_changed",
      "comments_changed",
      "publish_changed",
      "activity",
    ]) {
      source.addEventListener(type, refresh);
    }
    return () => {
      source.close();
      clearTimeout(pending.current);
      clearTimeout(highlightTimer.current);
    };
  }, [formId, refresh]);

  return {
    form,
    status,
    publication,
    activity,
    comments,
    revisions,
    highlighted,
    connected,
    refresh,
  };
}

/** The layout calls useFormLiveData once and shares it with the sub-pages through this context. */
export type FormLiveContextValue = FormLiveData & { openReadiness: () => void };
export const FormLiveContext = createContext<FormLiveContextValue | null>(null);

export function useFormLive(): FormLiveContextValue {
  const data = useContext(FormLiveContext);
  if (!data) throw new Error("useFormLive must be used inside the Form layout");
  return data;
}
