import type { AnswerErrorCode, AnswerErrorParams, Form, SubmissionError } from "@coforms/engine";

/** A server or engine refusal of one answer; `code` is absent for author-written rule messages. */
export type FieldError = Omit<SubmissionError, "questionId">;

const th = {
  start: "เริ่มเลย",
  thanks: "ขอบคุณ",
  required: "จำเป็น",
  submit: "ส่งคำตอบ",
  submitting: "กำลังส่ง…",
  back: "ย้อนกลับ",
  next: "ถัดไป",
  page: (n: number, m: number) => `หน้า ${n}/${m}`,
  toCheck: (n: number) => `${n} ข้อที่ต้องตรวจสอบ`,
  answeredLabel: "คำถามที่ตอบแล้ว",
  answeredText: (a: number, t: number) => `ตอบแล้ว ${a} จาก ${t} ข้อ`,
  error: (code: AnswerErrorCode, p: AnswerErrorParams): string =>
    ({
      required: "จำเป็นต้องตอบ",
      invalid: "คำตอบไม่ถูกต้อง",
      text_too_long: `ยาวได้ไม่เกิน ${p.max} ตัวอักษร`,
      not_a_number: "กรอกเป็นตัวเลข",
      not_an_integer: "กรอกเป็นจำนวนเต็ม",
      too_many_decimals: `ทศนิยมได้ไม่เกิน ${p.decimals} ตำแหน่ง`,
      number_min: `ต้องไม่น้อยกว่า ${p.min}`,
      number_max: `ต้องไม่เกิน ${p.max}`,
      email: "กรอกอีเมลให้ถูกต้อง",
      phone: "กรอกหมายเลขโทรศัพท์ให้ถูกต้อง",
      url: "กรอกที่อยู่เว็บแบบเต็ม ขึ้นต้นด้วย http:// หรือ https://",
      date_format: { date: "เลือกวันที่", time: "เลือกเวลา", datetime: "เลือกวันที่และเวลา" }[
        p.mode as string
      ],
      date_min: `ต้องเป็นวันที่ ${p.min} หรือหลังจากนั้น`,
      date_max: `ต้องเป็นวันที่ ${p.max} หรือก่อนหน้านั้น`,
      select_min: `เลือกอย่างน้อย ${p.min} ตัวเลือก`,
      select_max: `เลือกได้ไม่เกิน ${p.max} ตัวเลือก`,
      rating: `ให้คะแนนเป็นจำนวนเต็มตั้งแต่ 1 ถึง ${p.scale}`,
      nps: "ให้คะแนนเป็นจำนวนเต็มตั้งแต่ 0 ถึง 10",
      consent_required: "ต้องยอมรับจึงจะส่งได้",
      matrix_incomplete: "ตอบให้ครบทุกแถว",
      files_min: "อัปโหลดอย่างน้อย 1 ไฟล์",
      files_max: `อัปโหลดได้ไม่เกิน ${p.max} ไฟล์`,
    })[code] ?? "คำตอบไม่ถูกต้อง",
};

export type Strings = typeof th;

const en: Strings = {
  start: "Start",
  thanks: "Thank you",
  required: "required",
  submit: "Submit",
  submitting: "Sending…",
  back: "Back",
  next: "Next",
  page: (n, m) => `Page ${n}/${m}`,
  toCheck: (n) => `${n} ${n === 1 ? "question needs" : "questions need"} checking`,
  answeredLabel: "Questions answered",
  answeredText: (a, t) => `${a} of ${t} answered`,
  error: (code, p) =>
    ({
      required: "This question is required",
      invalid: "This answer is not valid",
      text_too_long: `At most ${p.max} characters`,
      not_a_number: "Enter a number",
      not_an_integer: "Enter a whole number",
      too_many_decimals: `At most ${p.decimals} decimal place(s)`,
      number_min: `Must be at least ${p.min}`,
      number_max: `Must be at most ${p.max}`,
      email: "Enter a valid email address",
      phone: "Enter a valid phone number",
      url: "Enter a full web address starting with http:// or https://",
      date_format: { date: "Pick a date", time: "Pick a time", datetime: "Pick a date and time" }[
        p.mode as string
      ],
      date_min: `Date must be on or after ${p.min}`,
      date_max: `Date must be on or before ${p.max}`,
      select_min: `Select at least ${p.min} option(s)`,
      select_max: `Select at most ${p.max} option(s)`,
      rating: `Rate with a whole number from 1 to ${p.scale}`,
      nps: "Score with a whole number from 0 to 10",
      consent_required: "You must accept to submit",
      matrix_incomplete: "Answer every row",
      files_min: "Upload at least one file",
      files_max: `Upload at most ${p.max} file(s)`,
    })[code] ?? "This answer is not valid",
};

/** Fixed respondent text in the Form's language (Thai unless `language` is "en"). */
export function strings(form: Form): Strings {
  return form.language === "en" ? en : th;
}

/** Respondent text for a refusal: by code in the Form's language, else the author's rule message. */
export function fieldErrorText(t: Strings, e: FieldError): string {
  return e.code ? t.error(e.code, e.params ?? {}) : e.message;
}
