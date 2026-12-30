import { describeCondition, type ConditionNode, type Form, type TestDiff } from "@coforms/engine";

/** Code of the 403 every admin API (and the MCP sign-in) answers for an account without a Workspace. */
export const NO_WORKSPACE_CODE = "no_workspace";
export const NO_WORKSPACE_MESSAGE = "บัญชีนี้ยังสร้างฟอร์มไม่ได้ ตอนนี้เปิดให้เฉพาะผู้ที่ได้รับเชิญ";
export const NO_WORKSPACE_MCP_MESSAGE = "บัญชีนี้ยังเชื่อม AI เพื่อสร้างฟอร์มไม่ได้";

/** A title or label was saved with nothing but spaces in it, which the server refuses. */
export const BLANK_TEXT_MESSAGE = "ใส่ข้อความก่อนบันทึก ช่องนี้เว้นว่างไม่ได้";

type Params = Record<string, unknown>;
const s = (v: unknown) => String(v ?? "");
const list = (v: unknown) => (Array.isArray(v) ? v.map(s).join(", ") : s(v));

/** Refusals of admin requests, by the `code` of the error body. */
const REFUSALS: Record<string, (p: Params) => string> = {
  image_too_large: (p) => `รูปต้องมีขนาดไม่เกิน ${s(p.maxMb)} MB`,
  image_empty: () => "ไฟล์รูปว่างเปล่า เลือกไฟล์อื่น",
  image_type_unsupported: () => "ใช้ได้เฉพาะรูป PNG, JPEG หรือ WebP",
  image_content_invalid: () => "ไฟล์นี้ไม่ใช่รูป PNG, JPEG หรือ WebP ที่ถูกต้อง",
  image_unreadable: () => "อ่านขนาดรูปไม่ได้ ไฟล์อาจเสียหายหรือไม่สมบูรณ์",
  image_not_added: () => "เพิ่มรูปลงในฟอร์มไม่สำเร็จ",
  form_not_found: () => "ไม่พบฟอร์มนี้ อาจถูกลบไปแล้ว",
  comment_not_found: () => "ไม่พบความคิดเห็นนี้",
  unknown_item: () => "ข้อหรือส่วนนี้ไม่มีอยู่ในฟอร์มแล้ว",
  test_case_invalid: () => "บันทึกกรณีทดสอบไม่ได้ ข้อมูลไม่ตรงกับฟอร์มตอนนี้",
};

/** Thai for an error body `{ code, params }`; `fallback` (Thai) when the code is missing or unknown. */
export function formatRefusal(body: unknown, fallback = "ทำรายการไม่สำเร็จ"): string {
  const { code, params } = (body ?? {}) as { code?: string; params?: Params };
  return code && Object.hasOwn(REFUSALS, code) ? REFUSALS[code]!(params ?? {}) : fallback;
}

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
  condition_gap: "ช่องว่างระหว่างเงื่อนไข",
  path_too_long: "ลำดับคำถามที่ยาวเกินไป",
  exploration_capped: "การตรวจเงื่อนไขที่ตรวจได้ไม่ครบ",
  rich_text_unsupported: "ข้อความที่ใช้รูปแบบที่ระบบไม่รองรับ",
  link_scheme_not_allowed: "ลิงก์ที่ใช้รูปแบบไม่ปลอดภัย",
  image_missing_alt: "รูปภาพที่ไม่มีคำอธิบาย",
  unknown_image: "รูปภาพที่ไม่มีอยู่ในคลังรูป",
  validation_syntax: "กฎตรวจคำตอบที่เขียนไม่ถูกรูปแบบ",
  validation_type_mismatch: "กฎตรวจคำตอบที่เปรียบเทียบชนิดไม่ตรงกัน",
  validation_forward_reference: "กฎตรวจคำตอบที่อ้างถึงข้อที่อยู่ถัดไป",
  row_column_count: "แถวที่มีจำนวนคอลัมน์ไม่ถูกต้อง",
  section_never_visible: "ส่วนที่ไม่มีวันแสดง",
  group_empty: "กลุ่มที่ไม่มีรายการอยู่ข้างใน",
  no_cover: "ฟอร์มที่ยังไม่มีภาพปก",
  no_logo: "ฟอร์มที่ยังไม่มีโลโก้",
  long_form_not_paged: "ฟอร์มยาวที่ยังแสดงทั้งหน้าในครั้งเดียว",
  prefill_member_type_mismatch: "ข้อที่ตั้งให้เติมจากโปรไฟล์สมาชิกแต่ชนิดคำถามไม่ตรง",
};

/** `ใน X` for the item an Issue concerns, or nothing when its params do not name one. */
const inItem = (p: Params) => {
  const id = p.questionId ?? p.itemId ?? p.sectionId;
  return id ? ` ใน ${s(id)}` : "";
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
  question_never_visible: (p) =>
    p.uncertain
      ? {
          title: "ยังไม่พบคำตอบที่ทำให้ข้อนี้แสดง ลองตรวจเงื่อนไขอีกครั้ง",
        }
      : {
          title: `${s(p.questionId)} จะไม่แสดงเลย เพราะไม่มีคำตอบใดทำให้เงื่อนไขเป็นจริง`,
          fix: "แก้เงื่อนไขการแสดง หรือลบข้อนี้",
        },
  no_visible_options: (p) => ({
    title: `${s(p.questionId)} ไม่มีตัวเลือกให้เห็นเมื่อ ${answersText(p)}`,
    fix: "เพิ่มตัวเลือกที่ไม่มีเงื่อนไข หรือผ่อนเงื่อนไขของตัวเลือก",
  }),
  condition_gap: (p) => ({
    title: `เมื่อ ${s(p.questionId)} คือ ${s(p.value)} ไม่มีข้อใดใน ${list(p.questionIds)} แสดง ทั้งที่แสดงเมื่อเป็นค่าอื่น`,
    fix: `ครอบคลุม ${s(p.questionId)} = ${s(p.value)} ด้วยการขยายเงื่อนไขหรือเพิ่มทางแยก`,
  }),
  path_too_long: (p) => ({
    title: `ผู้ตอบอาจเห็น ${s(p.count)} ข้อ (เกินที่แนะนำ ${s(p.limit)} ข้อ)`,
    fix: "ลดจำนวนข้อ หรือซ่อนบางข้อไว้หลังเงื่อนไข",
  }),
  rich_text_unsupported: (p) => ({
    title: `ข้อความ${inItem(p)}ใช้รูปแบบที่ระบบยังไม่รองรับ จึงแสดงเป็นข้อความธรรมดา`,
    fix: "ใช้เฉพาะตัวหนา ตัวเอียง ลิงก์ และรายการ",
  }),
  link_scheme_not_allowed: (p) => ({
    title: `ลิงก์${inItem(p)}ใช้รูปแบบที่ไม่อนุญาต`,
    fix: "ใช้ลิงก์ที่ขึ้นต้นด้วย https:// หรือ mailto:",
  }),
  image_missing_alt: (p) => ({
    title: `รูปภาพ${inItem(p)}ยังไม่มีคำอธิบาย`,
    fix: "เพิ่มคำอธิบายรูปสำหรับผู้ที่มองไม่เห็นภาพ",
  }),
  unknown_image: (p) => ({
    title: `มีการใช้รูป${p.image ? ` ${s(p.image)}` : ""}${inItem(p)} ซึ่งไม่มีอยู่ในคลังรูป`,
    fix: "เลือกรูปที่มีอยู่ในคลัง หรือเพิ่มรูปเข้าคลังก่อน",
  }),
  validation_syntax: (p) => ({
    title: `กฎตรวจคำตอบ${inItem(p)}เขียนไม่ถูกรูปแบบ${p.detail ? `: ${s(p.detail)}` : ""}`,
    fix: "แก้กฎให้ถูกรูปแบบ",
  }),
  validation_type_mismatch: (p) => ({
    title: `กฎตรวจคำตอบ${inItem(p)}เปรียบเทียบชนิดข้อมูลไม่ตรงกัน`,
    fix: "ตรวจว่าค่าที่เปรียบเทียบเป็นชนิดเดียวกับคำตอบ",
  }),
  validation_forward_reference: (p) => ({
    title: `กฎตรวจคำตอบ${inItem(p)}อ้างถึง${p.name ? ` “${s(p.name)}”` : "ข้อ"}ซึ่งอยู่ถัดไป จึงยังไม่มีคำตอบ`,
    fix: "อ้างถึงข้อที่อยู่ก่อนหน้า หรือย้ายข้อนั้นขึ้นมา",
  }),
  prefill_member_type_mismatch: (p) => ({
    title: `ข้อ${inItem(p)}ตั้งให้เติม${p.prefill === "name" ? "ชื่อ" : "อีเมล"}จากโปรไฟล์สมาชิก แต่ชนิดคำถามไม่ตรง`,
    fix: "ใช้ชื่อกับคำถามข้อความสั้น และอีเมลกับคำถามอีเมล หรือเอาการเติมอัตโนมัติออก",
  }),
  row_column_count: (p) => ({
    title: `แถว${inItem(p)}มี ${s(p.count ?? "จำนวนที่ไม่ถูกต้อง")} คอลัมน์ ต้องมี 2 หรือ 3 คอลัมน์`,
    fix: "เพิ่มหรือลดคอลัมน์ให้เหลือ 2 หรือ 3",
  }),
  section_never_visible: (p) =>
    p.uncertain
      ? {
          title: `ยังไม่พบคำตอบที่ทำให้ส่วน${p.sectionId ? ` ${s(p.sectionId)}` : "นี้"} แสดง ลองตรวจเงื่อนไขอีกครั้ง`,
        }
      : {
          title: `ส่วน${p.sectionId ? ` ${s(p.sectionId)}` : ""} จะไม่แสดงเลย เพราะไม่มีคำตอบใดทำให้เงื่อนไขเป็นจริง`,
          fix: "แก้เงื่อนไขการแสดงของส่วนนี้ หรือลบส่วนนี้",
        },
  group_empty: (p) => ({
    title: `กลุ่ม${p.itemId ? ` ${s(p.itemId)}` : ""} ยังไม่มีรายการอยู่ข้างใน`,
    fix: "เพิ่มรายการเข้ากลุ่ม หรือลบกลุ่มนี้",
  }),
  no_cover: () => ({
    title: "ฟอร์มนี้ยังไม่มีภาพปก",
    fix: "เพิ่มภาพปกเพื่อให้ฟอร์มดูน่าสนใจขึ้น",
  }),
  no_logo: () => ({
    title: "ฟอร์มนี้ยังไม่มีโลโก้",
    fix: "เพิ่มโลโก้เพื่อให้ผู้ตอบรู้ว่าฟอร์มมาจากใคร",
  }),
  long_form_not_paged: (p) => ({
    title: `ฟอร์มนี้มี ${s(p.count ?? "หลายสิบ")} ข้อแต่ยังแสดงทั้งหน้าในครั้งเดียว`,
    fix: "ตั้งให้แสดงทีละส่วน เพื่อให้ผู้ตอบไม่ท้อก่อนตอบจบ",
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
  "add_item",
  "update_item",
  "move_item",
  "delete_item",
  "rename_id",
  "set_condition",
  "set_validations",
  "set_form",
  "add_image",
  "remove_image",
] as const;

const FIELD_LABELS: Record<string, string> = {
  show_if: "เงื่อนไขการแสดง",
  required_if: "เงื่อนไขการบังคับตอบ",
  options: "ตัวเลือก",
};

type Titles = Map<string, string>;
const KINDS: Record<string, string> = {
  q: "ข้อ",
  s: "ส่วน",
  g: "กลุ่ม",
  t: "ข้อความ",
  i: "รูปภาพ",
  r: "แถว",
};
/** Titled: `คำถาม “title”` or `ส่วน “title”`; untitled: kind and id (`กลุ่ม g_extra`, `ข้อ q_gone`). */
const q = (id: unknown, titles?: Titles) => {
  const title = titles?.get(s(id));
  const prefix = s(id).slice(0, 1);
  const kind = KINDS[prefix] ?? "รายการ";
  return title ? `${prefix === "q" ? "คำถาม" : kind} “${title}”` : `${kind} ${s(id)}`;
};

/** A Condition path is an item id, or `id.options[value]` for one option. */
const conditionTarget = (path: unknown, titles?: Titles) => {
  const [id, option] = s(path).split(".options[");
  return option ? `ตัวเลือก ${option.slice(0, -1)} ใน${q(id, titles)}` : q(id, titles);
};

const OPERATIONS: Record<(typeof OPERATION_TYPES)[number], (p: Params, titles?: Titles) => string> =
  {
    add_item: (p, t) => `เพิ่ม${q(p.id, t)}`,
    update_item: (p, t) => `แก้${q(p.id, t)}`,
    move_item: (p, t) => `ย้าย${q(p.id, t)}`,
    delete_item: (p, t) => `ลบ${q(p.id, t)}`,
    rename_id: (p, t) =>
      p.questionId
        ? `เปลี่ยนค่าตัวเลือก ${s(p.from)} เป็น ${s(p.to)} ใน${q(p.questionId, t)}`
        : `เปลี่ยนรหัส${q(p.to, t)} จาก ${s(p.from)}`,
    set_condition: (p, t) =>
      `${p.set ? "ตั้ง" : "ลบ"}${FIELD_LABELS[s(p.field)] ?? s(p.field)}ของ${conditionTarget(p.path, t)}`,
    set_validations: (p, t) => `${p.set ? "ตั้ง" : "ลบ"}กฎตรวจคำตอบของ${q(p.id, t)}`,
    set_form: () => "ตั้งค่าฟอร์ม",
    add_image: (p) => `เพิ่มรูป ${s(p.id)} ในคลังรูป`,
    remove_image: (p) => `ลบรูป ${s(p.id)} ออกจากคลังรูป`,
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
    ? make({ id: op.ids[0], ...op.detail }, titles)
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
  "operations_applied",
] as const;

const on = (p: Params, titles?: Titles) =>
  p.questionId ? ` ที่ ${titles?.get(s(p.questionId)) ?? s(p.questionId)}` : "";

const ACTIVITIES: Record<string, (p: Params, titles?: Titles) => string> = {
  form_created: (p) => `สร้างฟอร์ม “${s(p.title)}”`,
  operations_applied: (p) => `แก้ไขฟอร์ม ${s(p.count)} รายการพร้อมกัน`,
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
  if (label) {
    const at = a.params.at ? ` ที่ ${titles?.get(s(a.params.at)) ?? s(a.params.at)}` : "";
    return `พบ${label}${at}`;
  }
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
    case "invalid":
      return `ข้อที่ควรไม่ผ่านกฎตรวจคำตอบคือ ${ids(d.expected)} แต่เป็น ${ids(d.actual)}`;
  }
}
