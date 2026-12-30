import type { AnswerErrorCode, AnswerErrorParams, Form, SubmissionError } from "@coforms/engine";

/** A server or engine refusal of one answer; `code` is absent for author-written rule messages. */
export type FieldError = Omit<SubmissionError, "questionId">;

/** Why the server or the picker turns a file away. */
export type UploadRefusal = "type" | "size" | "count" | "empty";
type UploadLimits = { allowedTypes: string[]; maxSizeMb: number; maxFiles: number };

const th = {
  start: "เริ่มเลย",
  thanks: "ขอบคุณ",
  required: "จำเป็น",
  submit: "ส่งคำตอบ",
  submitting: "กำลังส่ง…",
  back: "ย้อนกลับ",
  next: "ถัดไป",
  clearChoice: "ล้างตัวเลือก",
  page: (n: number, m: number) => `หน้า ${n}/${m}`,
  toCheck: (n: number) => `${n} ข้อที่ต้องตรวจสอบ`,
  saving: "กำลังบันทึก…",
  saved: "บันทึกแล้ว",
  saveRetrying: "บันทึกไม่สำเร็จ กำลังลองใหม่",
  saveFailed: "บันทึกไม่สำเร็จ",
  answersTooLarge: "คำตอบมีขนาดใหญ่เกินไป ลองลดข้อความหรือเซ็นใหม่",
  loadFailed: "โหลดคำตอบที่บันทึกไว้ไม่สำเร็จ คำตอบของคุณยังอยู่ โปรดลองใหม่",
  retry: "ลองใหม่",
  answersGone: "เปิดคำตอบชุดนี้ต่อไม่ได้แล้ว อาจถูกส่งหรือลบไปแล้ว",
  answersExpired: "คำตอบที่บันทึกไว้หมดอายุแล้ว",
  expiryRule: "คำตอบที่บันทึกไว้จะเก็บไว้ 30 วัน โปรดเริ่มกรอกใหม่อีกครั้ง",
  startAgain: "เริ่มใหม่",
  brokenLink: "ลิงก์ทำต่อภายหลังนี้ใช้ไม่ได้แล้ว",
  linkWarning: "ทุกคนที่มีลิงก์จะเห็นคำตอบและไฟล์ของคุณได้ โปรดเก็บลิงก์ไว้เป็นความลับ",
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
      time_required: "เลือกเวลาด้วย",
      select_min: `เลือกอย่างน้อย ${p.min} ตัวเลือก`,
      select_max: `เลือกได้ไม่เกิน ${p.max} ตัวเลือก`,
      rating: `ให้คะแนนเป็นจำนวนเต็มตั้งแต่ 1 ถึง ${p.scale}`,
      nps: "ให้คะแนนเป็นจำนวนเต็มตั้งแต่ 0 ถึง 10",
      consent_required: "ต้องยอมรับจึงจะส่งได้",
      matrix_incomplete: "ตอบให้ครบทุกแถว",
      files_min: "อัปโหลดอย่างน้อย 1 ไฟล์",
      files_max: `อัปโหลดได้ไม่เกิน ${p.max} ไฟล์`,
    })[code] ?? "คำตอบไม่ถูกต้อง",
  uploadRefused: (reason: UploadRefusal, q: UploadLimits): string =>
    ({
      type: `ไม่รองรับไฟล์ประเภทนี้ ที่รองรับ: ${q.allowedTypes.join(", ")}`,
      size: `ไฟล์ใหญ่เกิน ${q.maxSizeMb} MB`,
      count: `อัปโหลดได้สูงสุด ${q.maxFiles} ไฟล์`,
      empty: "ไฟล์ว่างเปล่า",
    })[reason],
  uploadFailed: "อัปโหลดไม่สำเร็จ โปรดลองอีกครั้ง",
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
  clearChoice: "Clear selection",
  page: (n, m) => `Page ${n}/${m}`,
  toCheck: (n) => `${n} ${n === 1 ? "question needs" : "questions need"} checking`,
  saving: "Saving…",
  saved: "Saved",
  saveRetrying: "Could not save. Retrying…",
  saveFailed: "Could not save",
  answersTooLarge: "Your answers are too large. Try shortening text or signing again.",
  loadFailed: "Could not load your saved answers. They are still there. Please try again.",
  retry: "Try again",
  answersGone: "These answers can no longer be opened. They may have been submitted or deleted.",
  answersExpired: "Your saved answers have expired",
  expiryRule: "Saved answers are kept for 30 days. Please start again.",
  startAgain: "Start again",
  brokenLink: "This continue-later link no longer works",
  linkWarning: "Anyone with this link can see your answers and files. Keep it private.",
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
      time_required: "Pick a time too",
      select_min: `Select at least ${p.min} option(s)`,
      select_max: `Select at most ${p.max} option(s)`,
      rating: `Rate with a whole number from 1 to ${p.scale}`,
      nps: "Score with a whole number from 0 to 10",
      consent_required: "You must accept to submit",
      matrix_incomplete: "Answer every row",
      files_min: "Upload at least one file",
      files_max: `Upload at most ${p.max} file(s)`,
    })[code] ?? "This answer is not valid",
  uploadRefused: (reason, q) =>
    ({
      type: `This file type is not allowed. Allowed: ${q.allowedTypes.join(", ")}`,
      size: `The file is larger than ${q.maxSizeMb} MB`,
      count: `Upload at most ${q.maxFiles} file(s)`,
      empty: "The file is empty",
    })[reason],
  uploadFailed: "The upload failed. Please try again",
};

/** Fixed respondent text in the Form's language (Thai unless `language` is "en"). */
export function strings(form: Form | undefined): Strings {
  return form?.language === "en" ? en : th;
}

/** Respondent text for a refusal: by code in the Form's language, else the author's rule message. */
export function fieldErrorText(t: Strings, e: FieldError): string {
  return e.code ? t.error(e.code, e.params ?? {}) : e.message;
}
