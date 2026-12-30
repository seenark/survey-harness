import {
  stripRichText,
  type Answers,
  type AnswerValue,
  type Form,
  type Question,
} from "@coforms/engine";
import { DatePicker } from "@coforms/ui/components/date-picker";
import { Listbox } from "@coforms/ui/components/listbox";
import * as React from "react";

import { RichText } from "@/components/rich-text";

import { FileField, type FileMeta, type RemoveFile, type UploadFile } from "./file-field";
import { formImageUrl } from "./images";
import { SignaturePad } from "./signature-pad";
import { strings } from "./strings";

/** Mirrors the engine's RATING_DEFAULT_SCALE (not exported from the package index). */
const RATING_DEFAULT_SCALE = 5;

type Choice = { value: string; label: string };
type Of<T extends Question["type"]> = Extract<Question, { type: T }>;

export type FieldProps<Q extends Question = Question> = {
  q: Q;
  id: string;
  value: Answers[string];
  onChange: (value: AnswerValue | undefined) => void;
  /** Visible options (choice questions), in declared order. */
  options: Choice[];
  invalid: boolean;
  describedBy: string | undefined;
  uploadFile: UploadFile | undefined;
  files?: FileMeta;
  removeFile?: RemoveFile;
  /** Design-time notes beside a choice option; absent for respondents. */
  optionExtras?: (option: Choice) => React.ReactNode;
  /** The Form, for its image library and language. */
  form?: Form;
  /** Answers are shown, never edited (a Member reading what they sent). */
  readOnly?: boolean;
};

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--co-brand)]";
const fieldSurface = `min-h-12 w-full rounded-[var(--co-radius)] border border-[color:var(--co-border)] bg-[var(--co-bg)] px-3 py-2 text-lg placeholder:text-[color:var(--co-muted)] aria-invalid:border-[color:var(--co-error)] ${focusRing}`;
export const inputClass = `block ${fieldSurface}`;
/** Dropdown and date triggers are flex buttons: `block` would stack their icon under the text. */
const pickerClass = `flex ${fieldSurface}`;
const chipClass = `group/opt flex min-h-12 cursor-pointer items-center gap-3 rounded-[var(--co-radius)] border border-[color:var(--co-border)] bg-[var(--co-bg)] px-4 py-2 text-lg transition-colors motion-reduce:transition-none hover:border-[color:var(--co-brand)] has-[:checked]:border-[color:var(--co-brand)] has-[:checked]:bg-[var(--co-brand-soft)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[color:var(--co-brand)] has-[:disabled]:opacity-50`;
const nativeControl = "size-5 shrink-0 accent-[var(--co-brand)]";
const smallButton = `inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--co-radius)] border border-[color:var(--co-border)] bg-[var(--co-bg)] px-3 text-sm transition-colors enabled:hover:border-[color:var(--co-brand)] disabled:opacity-40 ${focusRing}`;

const asString = (v: Answers[string]) => (typeof v === "string" ? v : "");
const asNumber = (v: Answers[string]) => (typeof v === "number" ? v : undefined);
const asList = (v: Answers[string]): string[] => (Array.isArray(v) ? [...(v as string[])] : []);
const asRecord = (v: Answers[string]): Record<string, string> =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? { ...(v as Record<string, string>) }
    : {};

const STRINGS = {
  th: { search: "ค้นหา", empty: "ไม่พบตัวเลือก", choose: "เลือก...", today: "วันนี้", clear: "ล้าง" },
  en: {
    search: "Search",
    empty: "No options found",
    choose: "Choose...",
    today: "Today",
    clear: "Clear",
  },
} as const;
const langOf = (form: Form | undefined) => (form?.language === "en" ? "en" : "th");

function optionImage(form: Form | undefined, q: Question, value: string): string | undefined {
  const id = "options" in q ? q.options.find((o) => o.value === value)?.image : undefined;
  return form && id ? formImageUrl(form, id) : undefined;
}

/** Option label with its image (~48px) to the left; the label is inline rich text. */
function OptionLabel({ form, q, option }: { form?: Form; q: Question; option: Choice }) {
  const src = optionImage(form, q, option.value);
  // One option with an image reserves the thumbnail column for all, so the labels line up.
  const anyImage = "options" in q && q.options.some((o) => optionImage(form, q, o.value));
  return (
    <>
      {src ? (
        <img src={src} alt="" className="size-12 shrink-0 rounded object-cover" />
      ) : anyImage ? (
        <span aria-hidden className="size-12 shrink-0" />
      ) : null}
      <RichText md={option.label} mode="inline" />
    </>
  );
}

function TextField({ q, id, value, onChange, invalid, describedBy }: FieldProps) {
  const props = {
    id,
    value: asString(value),
    "aria-invalid": invalid || undefined,
    "aria-describedby": describedBy,
    className: inputClass,
    placeholder: "placeholder" in q ? q.placeholder : undefined,
  };
  const set = (s: string) => onChange(s === "" ? undefined : s);
  if (q.type === "long_text") {
    return (
      <textarea
        {...props}
        rows={4}
        className={`${inputClass} min-h-28`}
        onChange={(e) => set(e.target.value)}
      />
    );
  }
  const kind = {
    email: { type: "email", autoComplete: "email", inputMode: "email" },
    phone: { type: "tel", autoComplete: "tel", inputMode: "tel" },
    url: { type: "url", autoComplete: "url", inputMode: "url" },
    text: { type: "text" },
  } as const;
  const k = kind[q.type as "email" | "phone" | "url" | "text"];
  return <input {...props} {...k} onChange={(e) => set(e.target.value)} />;
}

function NumberField({ q, id, value, onChange, invalid, describedBy }: FieldProps<Of<"number">>) {
  const current = asNumber(value);
  const [draft, setDraft] = React.useState(current === undefined ? "" : String(current));
  const parse = (s: string) =>
    s.trim() === "" || !Number.isFinite(Number(s)) ? undefined : Number(s);
  // Follow external changes (e.g. a reset) without fighting the user's typing ("1." stays "1.").
  React.useEffect(() => {
    if (parse(draft) !== current) setDraft(current === undefined ? "" : String(current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);
  return (
    <input
      id={id}
      type="number"
      inputMode={q.decimals === 0 ? "numeric" : "decimal"}
      min={q.min}
      max={q.max}
      step={q.decimals === undefined ? "any" : q.decimals === 0 ? 1 : 10 ** -q.decimals}
      value={draft}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      className={inputClass}
      onChange={(e) => {
        setDraft(e.target.value);
        onChange(parse(e.target.value));
      }}
    />
  );
}

function DatetimeField({
  q,
  id,
  value,
  onChange,
  invalid,
  describedBy,
  form,
}: FieldProps<Of<"datetime">>) {
  const mode = q.mode ?? "datetime";
  const lang = langOf(form);
  const s = STRINGS[lang];
  const text = asString(value);
  const [timeDraft, setTimeDraft] = React.useState("");
  const date = mode === "time" ? "" : text.slice(0, 10);
  const time = mode === "time" ? text : date ? text.slice(11, 16) : timeDraft;
  if (mode === "time") {
    return (
      <input
        id={id}
        type="time"
        value={text}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={`${inputClass} sm:max-w-xs`}
        onChange={(e) => onChange(e.target.value === "" ? undefined : e.target.value)}
      />
    );
  }
  const picker = (
    <DatePicker
      id={id}
      value={date || undefined}
      onChange={(d) => onChange(d === undefined || mode === "date" || !time ? d : `${d}T${time}`)}
      min={q.minDate}
      max={q.maxDate}
      calendar={lang === "th" ? "buddhist" : "gregorian"}
      language={lang}
      todayLabel={s.today}
      clearLabel={s.clear}
      aria-invalid={invalid}
      aria-describedby={describedBy}
      className={mode === "date" ? pickerClass : `${pickerClass} sm:w-auto sm:min-w-52 sm:flex-1`}
    />
  );
  if (mode === "date") return picker;
  return (
    <div className="flex flex-wrap gap-2">
      {picker}
      <input
        type="time"
        aria-label={q.title}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        // Where a blocked press should land when only the time is missing.
        data-missing={invalid && !time ? true : undefined}
        value={time}
        disabled={!date}
        className={`${inputClass} sm:max-w-36`}
        onChange={(e) => {
          const next = e.target.value;
          setTimeDraft(next);
          if (date) onChange(next ? `${date}T${next}` : date);
        }}
      />
    </div>
  );
}

function ClearButton({ show, onClick, form }: { show: boolean; onClick: () => void; form?: Form }) {
  if (!show) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-1 inline-flex min-h-11 items-center px-1 text-sm text-[color:var(--co-muted)] underline underline-offset-4"
    >
      {strings(form).clearChoice}
    </button>
  );
}

function SingleChoice({ q, id, value, onChange, options, optionExtras, form }: FieldProps) {
  const current = asString(value);
  return (
    <div>
      <div className="space-y-2">
        {options.map((o) => (
          <label key={o.value} className={chipClass}>
            <input
              type="radio"
              name={id}
              className={nativeControl}
              checked={current === o.value}
              onChange={() => onChange(o.value)}
            />
            <OptionLabel form={form} q={q} option={o} />
            {optionExtras?.(o)}
          </label>
        ))}
      </div>
      <ClearButton
        show={options.some((o) => o.value === current) && !q.required}
        onClick={() => onChange(undefined)}
        form={form}
      />
    </div>
  );
}

function MultiChoice({
  q,
  id,
  value,
  onChange,
  options,
  optionExtras,
  form,
}: FieldProps<Of<"multi_choice">>) {
  const current = asList(value);
  // A selection whose option is hidden stays in the raw answer but does not count.
  const count = options.filter((o) => current.includes(o.value)).length;
  const toggle = (v: string, on: boolean) => {
    // Keep declared order, hidden selections included.
    const next = q.options.map((o) => o.value).filter((x) => (x === v ? on : current.includes(x)));
    onChange(next.length > 0 ? next : undefined);
  };
  const { minSelections: lo, maxSelections: hi } = q;
  const hint =
    lo !== undefined && hi !== undefined
      ? lo === hi
        ? `เลือก ${lo} ข้อ`
        : `เลือก ${lo} ถึง ${hi} ข้อ`
      : lo !== undefined
        ? `เลือกอย่างน้อย ${lo} ข้อ`
        : hi !== undefined
          ? `เลือกได้สูงสุด ${hi} ข้อ`
          : null;
  return (
    <div>
      {hint ? <p className="mb-2 text-sm text-[color:var(--co-muted)]">{hint}</p> : null}
      <div className="space-y-2">
        {options.map((o) => {
          const checked = current.includes(o.value);
          return (
            <label key={o.value} className={chipClass}>
              <input
                type="checkbox"
                name={id}
                className={nativeControl}
                checked={checked}
                disabled={!checked && hi !== undefined && count >= hi}
                onChange={(e) => toggle(o.value, e.target.checked)}
              />
              <OptionLabel form={form} q={q} option={o} />
              {optionExtras?.(o)}
            </label>
          );
        })}
      </div>
    </div>
  );
}

function Dropdown({ q, id, value, onChange, options, invalid, describedBy, form }: FieldProps) {
  const s = STRINGS[langOf(form)];
  const current = asString(value);
  return (
    <div>
      <Listbox
        id={id}
        value={current || undefined}
        onChange={(v) => onChange(v)}
        options={options.map((o) => {
          const src = optionImage(form, q, o.value);
          return {
            value: o.value,
            label: <RichText md={o.label} mode="inline" />,
            searchText: o.label,
            image: src ? { src } : undefined,
          };
        })}
        placeholder={s.choose}
        searchPlaceholder={s.search}
        emptyText={s.empty}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={pickerClass}
        sheetTitle={stripRichText(q.title)}
      />
      <ClearButton
        show={options.some((o) => o.value === current) && !q.required}
        onClick={() => onChange(undefined)}
        form={form}
      />
    </div>
  );
}

/** A row of numbered radio buttons; native radios give arrow-key navigation for free. */
function Scale({
  name,
  from,
  to,
  value,
  onChange,
  required,
  labels,
  stars,
  form,
}: {
  name: string;
  from: number;
  to: number;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  required: boolean;
  labels?: [string, string];
  stars?: boolean;
  form?: Form;
}) {
  const items = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return (
    <div>
      <div className={stars ? "flex flex-wrap gap-1" : "grid grid-cols-6 gap-1.5 @md:grid-cols-11"}>
        {items.map((n) => {
          const selected = value === n;
          return (
            <label key={n} className="relative block">
              <input
                type="radio"
                name={name}
                className="peer sr-only"
                checked={selected}
                aria-label={stars ? `${n} จาก ${to}` : String(n)}
                onChange={() => onChange(n)}
              />
              {stars ? (
                <span
                  aria-hidden
                  className={`flex size-11 cursor-pointer items-center justify-center rounded-[var(--co-radius)] text-3xl leading-none transition-transform hover:scale-110 motion-reduce:transition-none peer-focus-visible:ring-2 peer-focus-visible:ring-[color:var(--co-brand)] ${
                    value !== undefined && n <= value
                      ? "text-[color:var(--co-brand)]"
                      : "text-[color:var(--co-border)]"
                  }`}
                >
                  ★
                </span>
              ) : (
                <span
                  aria-hidden
                  className="flex h-11 min-w-11 cursor-pointer items-center justify-center rounded-[var(--co-radius)] border border-[color:var(--co-border)] text-base transition-colors hover:border-[color:var(--co-brand)] peer-checked:border-[color:var(--co-brand)] peer-checked:bg-[var(--co-brand)] peer-checked:text-[color:var(--co-on-brand)] peer-focus-visible:ring-2 peer-focus-visible:ring-[color:var(--co-brand)]"
                >
                  {n}
                </span>
              )}
            </label>
          );
        })}
      </div>
      {labels ? (
        <div className="mt-1 flex justify-between gap-4 text-xs text-[color:var(--co-muted)]">
          <span>{labels[0]}</span>
          <span className="text-right">{labels[1]}</span>
        </div>
      ) : null}
      <ClearButton
        show={value !== undefined && !required}
        onClick={() => onChange(undefined)}
        form={form}
      />
    </div>
  );
}

function Rating({ q, id, value, onChange, form }: FieldProps<Of<"rating">>) {
  return (
    <Scale
      name={id}
      from={1}
      to={q.scale ?? RATING_DEFAULT_SCALE}
      value={asNumber(value)}
      onChange={onChange}
      required={q.required === true}
      stars
      form={form}
    />
  );
}

function Nps({ q, id, value, onChange, form }: FieldProps) {
  return (
    <Scale
      name={id}
      from={0}
      to={10}
      value={asNumber(value)}
      onChange={onChange}
      required={q.required === true}
      labels={["ไม่แนะนำเลย", "แนะนำอย่างยิ่ง"]}
      form={form}
    />
  );
}

function Matrix({ q, id, value, onChange, form }: FieldProps<Of<"matrix">>) {
  const current = asRecord(value);
  const pick = (row: string, column: string) => onChange({ ...current, [row]: column });
  return (
    <div>
      {/* Wide container: grid table. */}
      <div className="hidden overflow-x-auto @md:block">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <td />
              {q.columns.map((c) => (
                <th key={c.value} scope="col" className="px-2 pb-2 text-center font-medium">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {q.rows.map((r) => (
              <tr key={r.value} className="border-t border-[color:var(--co-border)]">
                <th scope="row" className="py-1 pr-3 text-left font-normal">
                  {r.label}
                </th>
                {q.columns.map((c) => (
                  <td key={c.value} className="p-0 text-center">
                    <label className="flex min-h-11 cursor-pointer items-center justify-center has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[color:var(--co-brand)]">
                      <input
                        type="radio"
                        name={`${id}-${r.value}-t`}
                        className={nativeControl}
                        aria-label={`${r.label}: ${c.label}`}
                        checked={current[r.value] === c.value}
                        onChange={() => pick(r.value, c.value)}
                      />
                    </label>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Narrow container: one stacked group per row. */}
      <div className="space-y-4 @md:hidden">
        {q.rows.map((r) => (
          <fieldset key={r.value}>
            <legend className="mb-2 text-sm font-medium">{r.label}</legend>
            <div className="space-y-2">
              {q.columns.map((c) => (
                <label key={c.value} className={chipClass}>
                  <input
                    type="radio"
                    name={`${id}-${r.value}-s`}
                    className={nativeControl}
                    checked={current[r.value] === c.value}
                    onChange={() => pick(r.value, c.value)}
                  />
                  {c.label}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      <ClearButton
        show={!q.required && q.rows.some((r) => Object.hasOwn(current, r.value))}
        onClick={() => onChange(undefined)}
        form={form}
      />
    </div>
  );
}

function Ranking({ q, id, value, onChange, options, form }: FieldProps) {
  const chosen = asList(value);
  const known = new Set(options.map((o) => o.value));
  const answered = chosen.some((v) => known.has(v));
  // Current order: the answered order (still-visible options), then anything not yet placed.
  const order = [
    ...chosen.filter((v) => known.has(v)),
    ...options.map((o) => o.value).filter((v) => !chosen.includes(v)),
  ];
  const labelOf = new Map(options.map((o) => [o.value, o.label]));
  // Hidden selections keep their place in the raw answer.
  const save = (visible: string[]) => {
    const next = [...visible];
    chosen.forEach((v, i) => {
      if (!known.has(v)) next.splice(i, 0, v);
    });
    onChange(next);
  };
  const move = (index: number, delta: number) => {
    const next = [...order];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item!);
    save(next);
  };
  return (
    <div>
      <p id={`${id}-hint`} className="mb-2 text-sm text-[color:var(--co-muted)]">
        ใช้ปุ่มลูกศรเรียงตัวเลือกตามลำดับของคุณ โดยให้ข้อที่ชอบที่สุดอยู่บนสุด
      </p>
      <ol className="space-y-2" aria-describedby={`${id}-hint`}>
        {order.map((v, i) => (
          <li
            key={v}
            className="flex items-center gap-2 rounded-[var(--co-radius)] border border-[color:var(--co-border)] py-1 pl-3 pr-1"
          >
            <span aria-hidden className="w-5 text-sm text-[color:var(--co-muted)]">
              {i + 1}.
            </span>
            <span className="flex min-w-0 flex-1 items-center gap-3 text-lg">
              <OptionLabel form={form} q={q} option={{ value: v, label: labelOf.get(v) ?? v }} />
            </span>
            <button
              type="button"
              className={smallButton}
              disabled={i === 0}
              onClick={() => move(i, -1)}
              aria-label={`เลื่อน ${labelOf.get(v)} ขึ้น`}
            >
              ↑
            </button>
            <button
              type="button"
              className={smallButton}
              disabled={i === order.length - 1}
              onClick={() => move(i, 1)}
              aria-label={`เลื่อน ${labelOf.get(v)} ลง`}
            >
              ↓
            </button>
          </li>
        ))}
      </ol>
      {answered ? null : (
        <button type="button" className={`${smallButton} mt-2`} onClick={() => save(order)}>
          ใช้ลำดับนี้
        </button>
      )}
    </div>
  );
}

function Consent({ q, id, value, onChange }: FieldProps<Of<"consent">>) {
  return (
    <label className={chipClass}>
      <input
        id={id}
        type="checkbox"
        className={nativeControl}
        checked={value === true}
        onChange={(e) => onChange(e.target.checked ? true : undefined)}
      />
      {q.label}
    </label>
  );
}

function Signature({ id, value, onChange, invalid, describedBy }: FieldProps) {
  return (
    <SignaturePad
      id={id}
      value={typeof value === "string" ? value : undefined}
      onChange={onChange}
      invalid={invalid}
      describedBy={describedBy}
    />
  );
}

function Upload({
  q,
  id,
  value,
  onChange,
  describedBy,
  uploadFile,
  files,
  removeFile,
  readOnly,
  form,
}: FieldProps<Of<"file_upload">>) {
  return (
    <FileField
      id={id}
      questionId={q.id}
      allowedTypes={q.allowedTypes}
      maxSizeMb={q.maxSizeMb}
      maxFiles={q.maxFiles}
      value={asList(value)}
      onChange={onChange}
      uploadFile={uploadFile}
      files={files}
      removeFile={removeFile}
      readOnly={readOnly}
      describedBy={describedBy}
      t={strings(form)}
    />
  );
}

/** Question types whose control is several inputs: they get a fieldset + legend instead of a label. */
export const GROUP_TYPES: readonly Question["type"][] = [
  "single_choice",
  "multi_choice",
  "rating",
  "nps",
  "matrix",
  "ranking",
  "consent",
  "signature",
  "file_upload",
];

export function Field(props: FieldProps) {
  const q = props.q;
  switch (q.type) {
    case "text":
    case "long_text":
    case "email":
    case "phone":
    case "url":
      return <TextField {...props} />;
    case "number":
      return <NumberField {...(props as FieldProps<Of<"number">>)} q={q} />;
    case "datetime":
      return <DatetimeField {...(props as FieldProps<Of<"datetime">>)} q={q} />;
    case "single_choice":
      return <SingleChoice {...props} />;
    case "multi_choice":
      return <MultiChoice {...(props as FieldProps<Of<"multi_choice">>)} q={q} />;
    case "dropdown":
      return <Dropdown {...props} />;
    case "rating":
      return <Rating {...(props as FieldProps<Of<"rating">>)} q={q} />;
    case "nps":
      return <Nps {...props} />;
    case "matrix":
      return <Matrix {...(props as FieldProps<Of<"matrix">>)} q={q} />;
    case "ranking":
      return <Ranking {...props} />;
    case "consent":
      return <Consent {...(props as FieldProps<Of<"consent">>)} q={q} />;
    case "signature":
      return <Signature {...props} />;
    case "file_upload":
      return <Upload {...(props as FieldProps<Of<"file_upload">>)} q={q} />;
  }
}
