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
  close: "ปิด",
  choose: "เลือก...",
  search: "ค้นหา",
  noOptions: "ไม่พบตัวเลือก",
  datePicker: {
    today: "วันนี้",
    clear: "ล้าง",
    prevMonth: "เดือนก่อนหน้า",
    nextMonth: "เดือนถัดไป",
    prevYear: "ปีก่อนหน้า",
    nextYear: "ปีถัดไป",
    placeholder: "เลือกวันที่",
  },
  selectHint: (lo: number | undefined, hi: number | undefined): string | null => {
    if (lo !== undefined && hi !== undefined) {
      return lo === hi ? `เลือก ${lo} ข้อ` : `เลือก ${lo} ถึง ${hi} ข้อ`;
    }
    if (lo !== undefined) return `เลือกอย่างน้อย ${lo} ข้อ`;
    return hi !== undefined ? `เลือกได้สูงสุด ${hi} ข้อ` : null;
  },
  scaleStep: (n: number, to: number) => `${n} จาก ${to}`,
  npsLow: "ไม่แนะนำเลย",
  npsHigh: "แนะนำอย่างยิ่ง",
  rankingHint: "ใช้ปุ่มลูกศรเรียงตัวเลือกตามลำดับของคุณ โดยให้ข้อที่ชอบที่สุดอยู่บนสุด",
  moveUp: (label: string) => `เลื่อน ${label} ขึ้น`,
  moveDown: (label: string) => `เลื่อน ${label} ลง`,
  useOrder: "ใช้ลำดับนี้",
  signatureArea: "พื้นที่ลงลายเซ็น: วาดลายเซ็นด้วยนิ้ว ปากกา หรือเมาส์",
  signatureSaved: "บันทึกลายเซ็นแล้ว",
  signed: "ลงชื่อแล้ว",
  signAbove: "ลงชื่อด้านบน",
  clearSignature: "ล้าง",
  noFiles: "ไม่มีไฟล์",
  uploadUnavailable: "ไม่สามารถอัปโหลดไฟล์ได้ที่นี่",
  uploading: "กำลังอัปโหลด…",
  chooseFile: "เลือกไฟล์",
  fileLimits: (q: UploadLimits) =>
    `${q.allowedTypes.join(", ")} · ไฟล์ละไม่เกิน ${q.maxSizeMb} MB · สูงสุด ${q.maxFiles} ไฟล์`,
  remove: "ลบ",
  removeNamed: (name: string) => `ลบ ${name}`,
  removeFailed: "ลบไฟล์ไม่สำเร็จ โปรดลองอีกครั้ง",
  poweredBy: "ขับเคลื่อนโดย coforms",
  notFoundTitle: "ไม่พบฟอร์มนี้",
  notFoundBody:
    "ฟอร์มอาจถูกปิดรับคำตอบหรือยกเลิกการเผยแพร่ หรือลิงก์อาจไม่ถูกต้อง โปรดตรวจสอบลิงก์หรือสอบถามผู้ที่ส่งให้คุณ",
  formLoadFailed: "โหลดฟอร์มไม่สำเร็จ",
  checkConnection: "โปรดตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้ง",
  reloadPage: "โหลดหน้านี้ใหม่",
  submitFailed: "ส่งคำตอบไม่สำเร็จ โปรดตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้ง",
  continueLater: "ทำต่อภายหลัง",
  linkSaveFailed: "บันทึกคำตอบไม่สำเร็จ โปรดตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้ง",
  linkNote: "คำตอบของคุณถูกบันทึกไว้ 30 วัน เปิดลิงก์นี้เพื่อทำต่อจากเดิม",
  linkLabel: "ลิงก์สำหรับทำต่อภายหลัง",
  copyLink: "คัดลอกลิงก์",
  linkCopied: "คัดลอกแล้ว",
  copyKept: "เก็บสำเนาแล้ว ดูได้ที่",
  myResponses: "คำตอบของฉัน",
  keepCopyTitle: "เก็บสำเนาคำตอบนี้ไว้ดูภายหลัง",
  keepCopyNote: "ผู้สร้างฟอร์มจะไม่รู้ว่าคุณคือใคร",
  signInGoogle: "เข้าสู่ระบบด้วย Google",
  noThanks: "ไม่เป็นไร",
  newVersion: "ฟอร์มนี้มีเวอร์ชันใหม่",
  newVersionBody: "คำตอบที่กรอกไว้เป็นของเวอร์ชันเดิม คุณตอบต่อในเวอร์ชันเดิมได้ หรือเริ่มตอบใหม่ในเวอร์ชันใหม่",
  stayOnVersion: "ตอบต่อในเวอร์ชันเดิม",
  startOnNewVersion: "เริ่มใหม่ในเวอร์ชันใหม่",
  discardWarning: "คำตอบและไฟล์ที่กรอกไว้จะถูกลบ และกู้คืนไม่ได้",
  discardFailed: "ลบคำตอบไม่สำเร็จ โปรดตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้ง",
  deleteAndRestart: "ลบและเริ่มใหม่",
  cancel: "ยกเลิก",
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
  close: "Close",
  choose: "Choose...",
  search: "Search",
  noOptions: "No options found",
  datePicker: {
    today: "Today",
    clear: "Clear",
    prevMonth: "Previous month",
    nextMonth: "Next month",
    prevYear: "Previous year",
    nextYear: "Next year",
    placeholder: "Select a date",
  },
  selectHint: (lo, hi) => {
    if (lo !== undefined && hi !== undefined) {
      return lo === hi ? `Select ${lo}` : `Select ${lo} to ${hi}`;
    }
    if (lo !== undefined) return `Select at least ${lo}`;
    return hi !== undefined ? `Select up to ${hi}` : null;
  },
  scaleStep: (n, to) => `${n} of ${to}`,
  npsLow: "Not at all likely",
  npsHigh: "Extremely likely",
  rankingHint: "Use the arrow buttons to put the options in your order, favourite at the top",
  moveUp: (label) => `Move ${label} up`,
  moveDown: (label) => `Move ${label} down`,
  useOrder: "Use this order",
  signatureArea: "Signature area: draw your signature with a finger, pen or mouse",
  signatureSaved: "Signature saved",
  signed: "Signed",
  signAbove: "Sign above",
  clearSignature: "Clear",
  noFiles: "No files",
  uploadUnavailable: "Files cannot be uploaded here",
  uploading: "Uploading…",
  chooseFile: "Choose file",
  fileLimits: (q) =>
    `${q.allowedTypes.join(", ")} · up to ${q.maxSizeMb} MB each · at most ${q.maxFiles} file(s)`,
  remove: "Remove",
  removeNamed: (name) => `Remove ${name}`,
  removeFailed: "Could not remove the file. Please try again",
  poweredBy: "Powered by coforms",
  notFoundTitle: "Form not found",
  notFoundBody:
    "The form may be closed or unpublished, or the link may be wrong. Check the link or ask the person who sent it.",
  formLoadFailed: "Could not load the form",
  checkConnection: "Check your internet connection and try again",
  reloadPage: "Reload this page",
  submitFailed: "Could not submit. Check your internet connection and try again",
  continueLater: "Continue later",
  linkSaveFailed: "Could not save your answers. Check your internet connection and try again",
  linkNote: "Your answers are saved for 30 days. Open this link to carry on where you left off.",
  linkLabel: "Continue-later link",
  copyLink: "Copy link",
  linkCopied: "Copied",
  copyKept: "Copy kept. See it in",
  myResponses: "My responses",
  keepCopyTitle: "Keep a copy of these answers to read later",
  keepCopyNote: "The form's creator will not learn who you are",
  signInGoogle: "Sign in with Google",
  noThanks: "No thanks",
  newVersion: "This form has a new version",
  newVersionBody:
    "Your answers belong to the earlier version. You can carry on with it, or start again on the new one.",
  stayOnVersion: "Continue with the earlier version",
  startOnNewVersion: "Start again on the new version",
  discardWarning: "Your answers and files will be deleted and cannot be recovered",
  discardFailed: "Could not delete your answers. Check your internet connection and try again",
  deleteAndRestart: "Delete and start again",
  cancel: "Cancel",
};

/** Fixed respondent text in the Form's language (Thai unless `language` is "en"). */
export function strings(form: Form | undefined): Strings {
  return form?.language === "en" ? en : th;
}

/** Respondent text for a refusal: by code in the Form's language, else the author's rule message. */
export function fieldErrorText(t: Strings, e: FieldError): string {
  return e.code ? t.error(e.code, e.params ?? {}) : e.message;
}
