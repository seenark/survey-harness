import {
  describeCondition,
  type ConditionNode,
  type Form,
  type TestDiff,
} from "@survey-harness/engine";

type Params = Record<string, unknown>;
const s = (v: unknown) => String(v ?? "");
const list = (v: unknown) => (Array.isArray(v) ? v.map(s).join(", ") : s(v));

export type Blocker = {
  code: string;
  params: { count?: number; questionIds?: string[]; testCaseIds?: string[] };
  message: string;
};
export type IssueLike = {
  code: string;
  severity: string;
  message: string;
  params: Params;
  suggested_fix?: { description: string };
};

export const BLOCKER_CODES = [
  "validation_errors",
  "no_test_cases",
  "failing_tests",
  "uncovered_conditions",
] as const;

const BLOCKERS: Record<(typeof BLOCKER_CODES)[number], (count: number) => string> = {
  validation_errors: (n) => `มีข้อผิดพลาด ${n} รายการที่ต้องแก้`,
  no_test_cases: () => "ยังไม่มีกรณีทดสอบ",
  failing_tests: (n) => `กรณีทดสอบไม่ผ่าน ${n} กรณี`,
  uncovered_conditions: (n) => `มีเงื่อนไข ${n} ข้อที่ยังไม่มีกรณีทดสอบครอบคลุม`,
};

export function formatBlocker(b: Blocker): string {
  const make = (BLOCKERS as Record<string, ((n: number) => string) | undefined>)[b.code];
  return make ? make(b.params.count ?? 0) : b.message;
}

const SEVERITIES: Record<string, string> = {
  error: "ข้อผิดพลาด",
  warning: "คำเตือน",
  suggestion: "คำแนะนำ",
};
export const formatSeverity = (severity: string): string => SEVERITIES[severity] ?? severity;

/** Short noun phrase per Issue code; also used for activity entries recorded under an Issue code. */
export const ISSUE_LABELS: Record<string, string> = {
  condition_syntax: "เงื่อนไขที่เขียนไม่ถูกรูปแบบ",
  condition_unknown_question: "เงื่อนไขที่อ้างถึงข้อที่ไม่มีอยู่",
  condition_self_reference: "เงื่อนไขที่อ้างถึงตัวเอง",
  condition_forward_reference: "เงื่อนไขที่อ้างถึงข้อที่อยู่ถัดไป",
  condition_type_mismatch: "เงื่อนไขที่เปรียบเทียบชนิดคำตอบไม่ตรงกัน",
  condition_unknown_option: "เงื่อนไขที่อ้างถึงตัวเลือกที่ไม่มีอยู่",
  condition_unsupported: "เงื่อนไขที่ใช้รูปแบบที่ไม่รองรับ",
  condition_cycle: "เงื่อนไขที่วนอ้างถึงกัน",
  question_never_visible: "ข้อที่ไม่มีวันแสดง",
  no_visible_options: "ข้อที่ไม่มีตัวเลือกให้เห็น",
  required_but_hidden: "ข้อที่บังคับตอบแต่อาจถูกซ่อน",
  condition_gap: "ช่องว่างระหว่างเงื่อนไข",
  path_too_long: "ลำดับคำถามที่ยาวเกินไป",
  exploration_capped: "การตรวจเงื่อนไขที่ตรวจได้ไม่ครบ",
};
export const ISSUE_TITLE_CODES = (): string[] => Object.keys(ISSUES);

const ISSUES: Record<string, (p: Params) => { title: string; fix?: string }> = {
  condition_syntax: (p) => ({
    title: `เงื่อนไขของ ${s(p.questionId)} (${s(p.field)}) เขียนไม่ถูกรูปแบบ: ${s(p.detail)}`,
    fix: "แก้เงื่อนไขให้ถูกรูปแบบ",
  }),
  condition_unknown_question: (p) => ({
    title: `เงื่อนไขของ ${s(p.questionId)} อ้างถึง “${s(p.name)}” ซึ่งไม่มีข้อนี้อยู่`,
    fix: p.nearest ? `ใช้ “${s(p.nearest)}” แทน หรือเพิ่มข้อ “${s(p.name)}”` : "อ้างถึงข้อที่มีอยู่ หรือเพิ่มข้อนั้น",
  }),
  condition_self_reference: (p) => ({
    title: `เงื่อนไขของ ${s(p.questionId)} อ้างถึง “${s(p.name)}” ซึ่งเป็นตัวมันเองหรือข้อย่อยของมัน`,
    fix: "อ้างถึงข้อที่อยู่ก่อนหน้าแทน",
  }),
  condition_forward_reference: (p) => ({
    title: `เงื่อนไขของ ${s(p.questionId)} อ้างถึง “${s(p.name)}” ซึ่งอยู่ถัดไป จึงยังไม่มีคำตอบ`,
    fix: `ย้าย “${s(p.name)}” ไปก่อน ${s(p.questionId)} หรืออ้างถึงข้อที่อยู่ก่อนหน้า`,
  }),
  condition_type_mismatch: (p) => ({
    title: `เงื่อนไขของ ${s(p.questionId)} เปรียบเทียบชนิดคำตอบไม่ตรงกัน`,
    fix: "ตรวจว่าค่าที่เปรียบเทียบเป็นชนิดเดียวกับคำตอบของข้อนั้น",
  }),
  condition_unknown_option: (p) => ({
    title: `เงื่อนไขของ ${s(p.questionId)} อ้างถึงตัวเลือก “${s(p.value)}” ซึ่งไม่มีใน ${s(p.targetQuestionId)}`,
    fix: p.nearest ? `ใช้ “${s(p.nearest)}” แทน` : `ใช้หนึ่งในตัวเลือก: ${list(p.options)}`,
  }),
  condition_unsupported: (p) => ({
    title: `เงื่อนไขของ ${s(p.questionId)} ใช้รูปแบบที่ระบบยังไม่รองรับ`,
    fix: "เขียนเงื่อนไขใหม่ด้วยรูปแบบที่รองรับ",
  }),
  condition_cycle: (p) => ({
    title: `เงื่อนไขวนอ้างถึงกัน: ${list(p.questionIds)}`,
    fix: "ตัดการอ้างถึงที่วนกลับออก",
  }),
  question_never_visible: (p) => ({
    title: `${s(p.questionId)} จะไม่แสดงเลย เพราะไม่มีคำตอบใดทำให้เงื่อนไขเป็นจริง`,
    fix: "แก้เงื่อนไขการแสดง หรือลบข้อนี้",
  }),
  no_visible_options: (p) => ({
    title: `${s(p.questionId)} ไม่มีตัวเลือกให้เห็นเมื่อ ${answersText(p)}`,
    fix: "เพิ่มตัวเลือกที่ไม่มีเงื่อนไข หรือผ่อนเงื่อนไขของตัวเลือก",
  }),
  required_but_hidden: (p) => ({
    title: `${s(p.questionId)} ${p.required ? "บังคับตอบ" : "บังคับตอบตามเงื่อนไข"} แต่อาจถูกซ่อน เช่นเมื่อ ${answersText(p)}`,
    fix: "ให้บังคับตอบเฉพาะตอนที่ข้อนี้แสดงอยู่",
  }),
  condition_gap: (p) => ({
    title: `เมื่อ ${s(p.questionId)} คือ ${s(p.value)} ไม่มีข้อใดใน ${list(p.questionIds)} แสดง ทั้งที่แสดงเมื่อเป็นค่าอื่น`,
    fix: `ครอบคลุม ${s(p.questionId)} = ${s(p.value)} ด้วยการขยายเงื่อนไขหรือเพิ่มทางแยก`,
  }),
  path_too_long: (p) => ({
    title: `ผู้ตอบอาจเห็น ${s(p.count)} ข้อ (เกินที่แนะนำ ${s(p.limit)} ข้อ)`,
    fix: "ลดจำนวนข้อ หรือซ่อนบางข้อไว้หลังเงื่อนไข",
  }),
  exploration_capped: (p) => ({
    title: `เงื่อนไขอ้างถึง ${s(p.questionCount)} ข้อ มี ${s(p.combinations)} แบบคำตอบ ตรวจเพียง ${s(p.limit)} แบบแรก จึงอาจมีปัญหาที่ยังไม่พบ`,
    fix: "ทำเงื่อนไขให้ง่ายลงเพื่อให้ตรวจได้ครบ",
  }),
};

function answersText(p: Params): string {
  const ids = Array.isArray(p.answerIds) ? p.answerIds : [];
  const values = Array.isArray(p.answerValues) ? p.answerValues : [];
  return ids.length ? ids.map((id, i) => `${s(id)} = ${s(values[i])}`).join(", ") : "ยังไม่ได้ตอบ";
}

export function formatIssue(i: IssueLike): { title: string; fix?: string } {
  const make = ISSUES[i.code];
  return make ? make(i.params) : { title: i.message, fix: i.suggested_fix?.description };
}

export const OPERATION_TYPES = [
  "add_question",
  "update_question",
  "move",
  "delete_question",
  "rename_id",
  "rename_option_value",
  "set_condition",
  "set_theme",
  "set_logo",
  "set_welcome",
  "set_ending",
  "set_title",
] as const;

const FIELD_LABELS: Record<string, string> = {
  show_if: "เงื่อนไขการแสดง",
  required_if: "เงื่อนไขการบังคับตอบ",
  options: "ตัวเลือก",
};

type Titles = Map<string, string>;
/** Known question: `คำถาม “title”`; deleted or unknown: `ข้อ id`. */
const q = (id: unknown, titles?: Titles) => {
  const title = titles?.get(s(id));
  return title ? `คำถาม “${title}”` : `ข้อ ${s(id)}`;
};

const OPERATIONS: Record<(typeof OPERATION_TYPES)[number], (p: Params, titles?: Titles) => string> =
  {
    add_question: (p, t) => `เพิ่ม${q(p.questionId, t)}`,
    update_question: (p, t) => `แก้${q(p.questionId, t)}`,
    move: (p, t) => `ย้าย${q(p.questionId, t)}`,
    delete_question: (p, t) => `ลบ${q(p.questionId, t)}`,
    rename_id: (p, t) => `เปลี่ยนรหัส${q(p.to, t)} จาก ${s(p.from)}`,
    rename_option_value: (p, t) =>
      `เปลี่ยนค่าตัวเลือก ${s(p.from)} เป็น ${s(p.to)} ใน${q(p.questionId, t)}`,
    set_condition: (p, t) =>
      `${p.set ? "ตั้ง" : "ลบ"}${FIELD_LABELS[s(p.field)] ?? s(p.field)}ของ${q(p.path, t)}`,
    set_theme: () => "เปลี่ยนธีม",
    set_logo: (p) => (p.set ? "ตั้งโลโก้" : "ลบโลโก้"),
    set_welcome: (p) => (p.set ? "ตั้งการ์ดต้อนรับ" : "ลบการ์ดต้อนรับ"),
    set_ending: (p) => (p.set ? "ตั้งการ์ดตอนจบ" : "ลบการ์ดตอนจบ"),
    set_title: (p) => `ตั้งชื่อฟอร์มเป็น “${s(p.title)}”`,
  };

export function formatOperation(
  op: { type: string; ids: string[]; detail?: Record<string, unknown> },
  titles?: Titles,
): string {
  const make = (OPERATIONS as Record<string, ((p: Params, t?: Titles) => string) | undefined>)[
    op.type
  ];
  if (op.type === "revert") return `ย้อนกลับไปการแก้ไขครั้งที่ ${s(op.detail?.toRevision)}`;
  return make
    ? make({ questionId: op.ids[0], ...op.detail }, titles)
    : `${op.type}${op.ids.length ? ` ${op.ids.join(", ")}` : ""}`;
}

/** Kinds `renderActivity` in the server names explicitly; every other kind is an Issue code. */
export const ACTIVITY_KINDS = [
  "form_created",
  ...OPERATION_TYPES,
  "revert",
  "test_added",
  "test_updated",
  "test_deleted",
  "test_saved_from_try",
  "tests_run",
  "publish_requested",
  "published",
  "publish_cancelled",
  "comment",
  "wrong_path",
  "comment_resolved",
] as const;

const on = (p: Params, titles?: Titles) =>
  p.questionId ? ` ที่ ${titles?.get(s(p.questionId)) ?? s(p.questionId)}` : "";

const ACTIVITIES: Record<string, (p: Params, titles?: Titles) => string> = {
  form_created: (p) => `สร้างฟอร์ม “${s(p.title)}”`,
  test_added: (p) => `เพิ่มกรณีทดสอบ “${s(p.name)}”`,
  test_updated: (p) => `แก้กรณีทดสอบ “${s(p.name)}”`,
  test_deleted: (p) => `ลบกรณีทดสอบ “${s(p.name)}”`,
  test_saved_from_try: (p) => `บันทึกกรณีทดสอบ “${s(p.name)}” จากการลองกรอก`,
  tests_run: (p) => `กรณีทดสอบผ่าน ${s(p.passing)}/${s(p.total)}`,
  publish_requested: () => "AI ขอเผยแพร่",
  published: (p) => `เผยแพร่เป็นเวอร์ชัน ${s(p.version)}`,
  publish_cancelled: () => "ยกเลิกคำขอเผยแพร่",
  comment: (p, t) => `เพิ่มความเห็น${on(p, t)}`,
  wrong_path: () => "ทำเครื่องหมายว่าลำดับคำถามผิด",
  comment_resolved: (p, t) => `ปิดความเห็น${on(p, t)}`,
};

export function formatActivity(
  a: {
    kind: string;
    params: Record<string, unknown>;
    message?: string;
  },
  titles?: Titles,
): string {
  const make = ACTIVITIES[a.kind];
  if (make) return make(a.params, titles);
  if ((ACTIVITY_KINDS as readonly string[]).includes(a.kind))
    return formatOperation({ type: a.kind, ids: [], detail: a.params }, titles);
  const label = ISSUE_LABELS[a.kind];
  if (label) return `พบ${label}${a.params.at ? ` ที่ ${s(a.params.at)}` : ""}`;
  return a.message ?? a.kind;
}

const OPS: Record<string, string> = {
  "==": "คือ",
  "!=": "ไม่ใช่",
  "<=": "≤",
  ">=": "≥",
  "<": "<",
  ">": ">",
};
const value = (v: string | number | boolean, label?: string) =>
  label ?? (typeof v === "boolean" ? (v ? "ใช่" : "ไม่ใช่") : String(v));

function phrase(n: ConditionNode, nested = false): string {
  switch (n.kind) {
    case "compare":
      return `${n.questionTitle} ${OPS[n.op]} ${value(n.value, n.valueLabel)}`;
    case "in":
      return `${n.questionTitle} คือ ${n.values.map((v) => value(v.value, v.label)).join(" หรือ ")}`;
    case "contains":
      return `${n.questionTitle} เลือก ${value(n.value, n.valueLabel)} อยู่ด้วย`;
    case "answered":
      return `ตอบ ${n.questionTitle} แล้ว`;
    case "not":
      return `ไม่ (${phrase(n.child)})`;
    case "and":
    case "or": {
      const text = n.children
        .map((c) => phrase(c, true))
        .join(n.kind === "and" ? " และ " : " หรือ ");
      return nested ? `(${text})` : text;
    }
  }
}

export function formatCondition(
  form: Form,
  source: string,
): { text: string; raw: string; ok: boolean } {
  const r = describeCondition(form, source);
  return r.ok
    ? { text: phrase(r.node), raw: source, ok: true }
    : { text: source, raw: source, ok: false };
}

/** One line on how a failing Test case differed from what it expected. */
export function formatTestDiff(d: TestDiff): string {
  const ids = (xs: string[]) => (xs.length ? xs.join(", ") : "ไม่มี");
  switch (d.key) {
    case "visible":
      return `ควรแสดง ${ids(d.expected)} แต่ไม่แสดง ${ids(d.expected.filter((x) => !d.actual.includes(x)))}`;
    case "hidden":
      return `ควรซ่อน ${ids(d.expected)} แต่แสดงอยู่ ${ids(d.expected.filter((x) => !d.actual.includes(x)))}`;
    case "required":
      return `ข้อที่ต้องตอบควรเป็น ${ids(d.expected)} แต่เป็น ${ids(d.actual)}`;
    case "options":
      return `ตัวเลือกของ ${s(d.questionId)} ควรเป็น ${ids(d.expected)} แต่เป็น ${ids(d.actual)}`;
  }
}
