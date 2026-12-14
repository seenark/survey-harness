import type { Form } from "@coforms/engine";

const th = {
  start: "เริ่มเลย",
  thanks: "ขอบคุณ",
  required: "จำเป็น",
  requiredMessage: "จำเป็นต้องตอบ",
  submit: "ส่งคำตอบ",
  submitting: "กำลังส่ง…",
  back: "ย้อนกลับ",
  next: "ถัดไป",
  page: (n: number, m: number) => `หน้า ${n}/${m}`,
  toCheck: (n: number) => `${n} ข้อที่ต้องตรวจสอบ`,
  answeredLabel: "คำถามที่ตอบแล้ว",
  answeredText: (a: number, t: number) => `ตอบแล้ว ${a} จาก ${t} ข้อ`,
};

export type Strings = typeof th;

const en: Strings = {
  start: "Start",
  thanks: "Thank you",
  required: "required",
  requiredMessage: "This question is required",
  submit: "Submit",
  submitting: "Sending…",
  back: "Back",
  next: "Next",
  page: (n, m) => `Page ${n}/${m}`,
  toCheck: (n) => `${n} ${n === 1 ? "question needs" : "questions need"} checking`,
  answeredLabel: "Questions answered",
  answeredText: (a, t) => `${a} of ${t} answered`,
};

/** Fixed respondent text in the Form's language (Thai unless `language` is "en"). */
export function strings(form: Form): Strings {
  return form.language === "en" ? en : th;
}
