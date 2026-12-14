"use client";

import { PickerSurface } from "@coforms/ui/components/picker-surface";
import {
  addDays,
  addMonths,
  type CalendarSystem,
  type DateLanguage,
  daysInMonth,
  displayYear,
  EN_MONTHS,
  EN_WEEKDAYS_SHORT,
  formatThaiDate,
  parseIsoDate,
  THAI_MONTHS,
  THAI_WEEKDAYS_SHORT,
  toIsoDate,
  weekday,
  type YMD,
} from "@coforms/ui/lib/thai-date";
import { cn } from "@coforms/ui/lib/utils";
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
} from "lucide-react";
import * as React from "react";

const LABELS = {
  th: {
    today: "วันนี้",
    clear: "ล้าง",
    prevMonth: "เดือนก่อนหน้า",
    nextMonth: "เดือนถัดไป",
    prevYear: "ปีก่อนหน้า",
    nextYear: "ปีถัดไป",
    placeholder: "เลือกวันที่",
    close: "ปิด",
  },
  en: {
    today: "Today",
    clear: "Clear",
    prevMonth: "Previous month",
    nextMonth: "Next month",
    prevYear: "Previous year",
    nextYear: "Next year",
    placeholder: "Select a date",
    close: "Close",
  },
} as const;

type DatePickerProps = {
  /** ISO YYYY-MM-DD */
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  /** ISO YYYY-MM-DD, inclusive */
  min?: string;
  max?: string;
  calendar?: CalendarSystem;
  language?: DateLanguage;
  todayLabel?: string;
  /** Defaults to a language-appropriate label. */
  clearLabel?: string;
  /** Show the clear button (default true). */
  clearable?: boolean;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  className?: string;
};

function localToday(): YMD {
  const n = new Date();
  return { year: n.getFullYear(), month: n.getMonth() + 1, day: n.getDate() };
}

function DatePicker({
  value,
  onChange,
  min,
  max,
  calendar = "gregorian",
  language = "th",
  todayLabel,
  clearLabel,
  clearable = true,
  placeholder,
  disabled,
  id,
  "aria-labelledby": labelledBy,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  className,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const t = LABELS[language];
  const text = formatThaiDate(value, calendar, language);

  return (
    <PickerSurface
      open={open}
      onOpenChange={setOpen}
      title={placeholder ?? t.placeholder}
      closeLabel={t.close}
      triggerProps={{
        id,
        disabled,
        "aria-haspopup": "dialog",
        "aria-expanded": open,
        "aria-labelledby": labelledBy,
        "aria-describedby": describedBy,
        "aria-invalid": invalid,
        "data-slot": "date-picker-trigger",
        className: cn(
          "flex min-h-10 w-full items-center justify-between gap-2 rounded-[var(--co-radius,0.375rem)] border border-[var(--co-border,var(--input))] bg-[var(--co-surface,transparent)] px-3 py-2 text-start text-sm text-[var(--co-text,inherit)] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--co-brand,var(--ring))] disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-[var(--co-error,var(--destructive))]",
          className,
        ),
      }}
      triggerChildren={
        <>
          <span
            className={cn("truncate", !text && "text-[var(--co-muted,var(--muted-foreground))]")}
          >
            {text || placeholder || t.placeholder}
          </span>
          <CalendarIcon className="size-4 shrink-0 opacity-60" aria-hidden />
        </>
      }
      popupClassName="w-72"
    >
      <Calendar
        value={value}
        min={min}
        max={max}
        calendar={calendar}
        language={language}
        todayLabel={todayLabel ?? t.today}
        clearLabel={clearLabel ?? t.clear}
        clearable={clearable}
        onPick={(v) => {
          onChange(v);
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      />
    </PickerSurface>
  );
}

type CalendarProps = {
  value: string | undefined;
  min?: string;
  max?: string;
  calendar: CalendarSystem;
  language: DateLanguage;
  todayLabel: string;
  clearLabel: string;
  clearable: boolean;
  onPick: (value: string | undefined) => void;
  onClose: () => void;
};

function Calendar({
  value,
  min,
  max,
  calendar,
  language,
  todayLabel,
  clearLabel,
  clearable,
  onPick,
  onClose,
}: CalendarProps) {
  const t = LABELS[language];
  const months = language === "th" ? THAI_MONTHS : EN_MONTHS;
  const weekdays = language === "th" ? THAI_WEEKDAYS_SHORT : EN_WEEKDAYS_SHORT;
  const minD = parseIsoDate(min) ? min : undefined;
  const maxD = parseIsoDate(max) ? max : undefined;
  const outOfRange = (d: YMD) => {
    const iso = toIsoDate(d);
    return (minD !== undefined && iso < minD) || (maxD !== undefined && iso > maxD);
  };
  const clamp = (d: YMD): YMD => {
    const iso = toIsoDate(d);
    if (minD && iso < minD) return parseIsoDate(minD)!;
    if (maxD && iso > maxD) return parseIsoDate(maxD)!;
    return d;
  };

  const today = React.useMemo(localToday, []);
  const selected = parseIsoDate(value);
  const [focused, setFocused] = React.useState<YMD>(() => clamp(selected ?? today));
  const gridRef = React.useRef<HTMLDivElement>(null);
  // Focus the grid on open and on keyboard moves; header buttons keep their own focus.
  const shouldFocus = React.useRef(true);

  React.useEffect(() => {
    if (!shouldFocus.current) return;
    const raf = requestAnimationFrame(() =>
      gridRef.current?.querySelector<HTMLElement>(`[data-date="${toIsoDate(focused)}"]`)?.focus(),
    );
    return () => cancelAnimationFrame(raf);
  }, [focused]);

  const move = (d: YMD, focus = true) => {
    shouldFocus.current = focus;
    setFocused(clamp(d));
  };

  function onKeyDown(e: React.KeyboardEvent) {
    let next: YMD | undefined;
    switch (e.key) {
      case "ArrowLeft":
        next = addDays(focused, -1);
        break;
      case "ArrowRight":
        next = addDays(focused, 1);
        break;
      case "ArrowUp":
        next = addDays(focused, -7);
        break;
      case "ArrowDown":
        next = addDays(focused, 7);
        break;
      case "Home":
        next = addDays(focused, -weekday(focused));
        break;
      case "End":
        next = addDays(focused, 6 - weekday(focused));
        break;
      case "PageUp":
        next = addMonths(focused, e.shiftKey ? -12 : -1);
        break;
      case "PageDown":
        next = addMonths(focused, e.shiftKey ? 12 : 1);
        break;
      case "Escape":
        e.preventDefault();
        onClose();
        return;
      default:
        return;
    }
    e.preventDefault();
    move(next);
  }

  const first: YMD = { year: focused.year, month: focused.month, day: 1 };
  const lead = weekday(first);
  const count = daysInMonth(focused.year, focused.month);
  const cells: (YMD | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: count }, (_, i) => ({ ...first, day: i + 1 })),
  ];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));

  const nav = (label: string, to: YMD, icon: React.ReactNode) => {
    const lastOfTarget = { ...to, day: daysInMonth(to.year, to.month) };
    const blocked =
      (minD !== undefined && toIsoDate(lastOfTarget) < minD) ||
      (maxD !== undefined && toIsoDate({ ...to, day: 1 }) > maxD);
    return (
      <button
        type="button"
        aria-label={label}
        disabled={blocked}
        onClick={() => move(to, false)}
        className="flex size-8 items-center justify-center rounded-md outline-none hover:bg-[var(--co-brand-soft,var(--muted))] focus-visible:ring-2 focus-visible:ring-[var(--co-brand,var(--ring))] disabled:opacity-30"
      >
        {icon}
      </button>
    );
  };

  const todayDisabled = outOfRange(today);

  return (
    <div
      className="p-3 text-sm"
      role="dialog"
      aria-label={`${months[focused.month - 1]} ${displayYear(focused.year, calendar)}`}
    >
      <div className="mb-2 flex items-center justify-between gap-1">
        <div className="flex">
          {nav(
            t.prevYear,
            addMonths(focused, -12),
            <ChevronsLeftIcon className="size-4" aria-hidden />,
          )}
          {nav(
            t.prevMonth,
            addMonths(focused, -1),
            <ChevronLeftIcon className="size-4" aria-hidden />,
          )}
        </div>
        <div aria-live="polite" className="font-medium">
          {months[focused.month - 1]} {displayYear(focused.year, calendar)}
        </div>
        <div className="flex">
          {nav(
            t.nextMonth,
            addMonths(focused, 1),
            <ChevronRightIcon className="size-4" aria-hidden />,
          )}
          {nav(
            t.nextYear,
            addMonths(focused, 12),
            <ChevronsRightIcon className="size-4" aria-hidden />,
          )}
        </div>
      </div>
      <div
        ref={gridRef}
        role="grid"
        onKeyDown={onKeyDown}
        aria-label={`${months[focused.month - 1]} ${displayYear(focused.year, calendar)}`}
      >
        <div role="row" className="grid grid-cols-7">
          {weekdays.map((w) => (
            <div
              key={w}
              role="columnheader"
              className="py-1 text-center text-xs text-[var(--co-muted,var(--muted-foreground))]"
            >
              {w}
            </div>
          ))}
        </div>
        {weeks.map((week, wi) => (
          <div key={wi} role="row" className="grid grid-cols-7">
            {week.map((d, di) => {
              if (!d) return <div key={di} role="gridcell" />;
              const iso = toIsoDate(d);
              const isSelected = iso === value;
              const isToday = iso === toIsoDate(today);
              const off = outOfRange(d);
              const isFocused = iso === toIsoDate(focused);
              return (
                <div
                  key={di}
                  role="gridcell"
                  aria-selected={isSelected || undefined}
                  className="flex justify-center"
                >
                  <button
                    type="button"
                    data-date={iso}
                    tabIndex={isFocused ? 0 : -1}
                    aria-disabled={off || undefined}
                    aria-current={isToday ? "date" : undefined}
                    onClick={() => {
                      if (off) return;
                      onPick(iso);
                    }}
                    className={cn(
                      "flex size-9 items-center justify-center rounded-full tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-[var(--co-brand,var(--ring))]",
                      !off && !isSelected && "hover:bg-[var(--co-brand-soft,var(--muted))]",
                      isToday && !isSelected && "ring-1 ring-[var(--co-border,var(--border))]",
                      isSelected &&
                        "bg-[var(--co-brand,var(--primary))] text-[var(--co-on-brand,var(--primary-foreground))]",
                      off && "cursor-not-allowed opacity-30",
                    )}
                  >
                    {d.day}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between border-t border-[var(--co-border,var(--border))] pt-2">
        <button
          type="button"
          disabled={todayDisabled}
          onClick={() => onPick(toIsoDate(today))}
          className="rounded-md px-2 py-1 text-[var(--co-brand,var(--primary))] outline-none hover:bg-[var(--co-brand-soft,var(--muted))] focus-visible:ring-2 focus-visible:ring-[var(--co-brand,var(--ring))] disabled:opacity-30"
        >
          {todayLabel}
        </button>
        {clearable ? (
          <button
            type="button"
            disabled={!value}
            onClick={() => onPick(undefined)}
            className="rounded-md px-2 py-1 text-[var(--co-muted,var(--muted-foreground))] outline-none hover:bg-[var(--co-brand-soft,var(--muted))] focus-visible:ring-2 focus-visible:ring-[var(--co-brand,var(--ring))] disabled:opacity-30"
          >
            {clearLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export { DatePicker };
export type { DatePickerProps };
