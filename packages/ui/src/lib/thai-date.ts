export type CalendarSystem = "buddhist" | "gregorian";
export type DateLanguage = "th" | "en";

export const THAI_MONTHS = [
  "มกราคม",
  "กุมภาพันธ์",
  "มีนาคม",
  "เมษายน",
  "พฤษภาคม",
  "มิถุนายน",
  "กรกฎาคม",
  "สิงหาคม",
  "กันยายน",
  "ตุลาคม",
  "พฤศจิกายน",
  "ธันวาคม",
] as const;

export const THAI_MONTHS_SHORT = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
] as const;

/** Sunday first. */
export const THAI_WEEKDAYS_SHORT = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"] as const;

export const EN_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export const EN_MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const EN_WEEKDAYS_SHORT = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;

export type YMD = { year: number; month: number; day: number };

export function toBuddhistYear(gregorianYear: number): number {
  return gregorianYear + 543;
}

export function displayYear(gregorianYear: number, calendar: CalendarSystem): number {
  return calendar === "buddhist" ? toBuddhistYear(gregorianYear) : gregorianYear;
}

/** Parses YYYY-MM-DD as plain calendar parts (no Date, so no timezone shift). Returns null if invalid. */
export function parseIsoDate(iso: string | undefined | null): YMD | null {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

export function toIsoDate({ year, month, day }: YMD): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** month is 1-12. */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 0 = Sunday. */
export function weekday({ year, month, day }: YMD): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function addDays(d: YMD, n: number): YMD {
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day + n));
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
}

/** Moves by whole months, clamping the day to the target month's length. */
export function addMonths(d: YMD, n: number): YMD {
  const idx = d.year * 12 + (d.month - 1) + n;
  const year = Math.floor(idx / 12);
  const month = (idx % 12) + 1;
  return { year, month, day: Math.min(d.day, daysInMonth(year, month)) };
}

/** "14 ธ.ค. 2569" (th, buddhist); "14 Dec 2026" (en, gregorian). Empty string for invalid input. */
export function formatThaiDate(
  iso: string | undefined | null,
  calendar: CalendarSystem,
  language: DateLanguage = "th",
): string {
  const d = parseIsoDate(iso);
  if (!d) return "";
  const months = language === "th" ? THAI_MONTHS_SHORT : EN_MONTHS_SHORT;
  return `${d.day} ${months[d.month - 1]} ${displayYear(d.year, calendar)}`;
}
