import { walkItems, type Form } from "@coforms/engine";
import { Button } from "@coforms/ui/components/button";
import { Input } from "@coforms/ui/components/input";
import { Textarea } from "@coforms/ui/components/textarea";
import { cn } from "@coforms/ui/lib/utils";
import { PencilIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { RichText } from "@/components/rich-text";
import { patchText, TextEditError, type TextEditInput } from "@/lib/form-live";
import { BLANK_TEXT_MESSAGE } from "@/lib/messages";

const HINT = "คลิกเพื่อแก้ข้อความ";
const PENCIL =
  "size-3.5 opacity-0 group-focus-visible/edit:opacity-60 group-hover/edit:opacity-60 [@media(hover:none)]:opacity-60";

type Target = Omit<TextEditInput, "value" | "from">;
type LostText = { target: Target; text: string };

/** Set by the mounted `LostTexts`; an editor reports here as it is torn down. */
let keepLost: (lost: LostText) => void = () => {};

function targetExists(form: Form, { id, field, optionValue }: Target): boolean {
  if (id === "form" && field.startsWith("welcome.")) return form.welcome !== undefined;
  if (id === "form" && field.startsWith("ending.")) return form.ending !== undefined;
  if (id === "form") return true;
  let found = field !== "option" && form.sections.some((s) => s.id === id);
  walkItems(form, (item) => {
    if (item.id !== id) return;
    found =
      field !== "option" ||
      ("options" in item && item.options.some((o) => o.value === optionValue));
  });
  return found;
}

/**
 * A live update that deletes a text also unmounts its open editor. This keeps what was typed there on
 * screen so it can be copied.
 */
export function LostTexts({ form }: { form: Form }) {
  const [lost, setLost] = useState<LostText[]>([]);
  useEffect(() => {
    keepLost = (entry) => setLost((list) => [...list, entry]);
    return () => {
      keepLost = () => {};
    };
  }, []);
  return lost.map((entry, i) =>
    targetExists(form, entry.target) ? null : (
      <div key={i} role="alert" className="space-y-2 rounded-md border p-3 text-sm">
        <p>ข้อความที่คุณกำลังแก้ถูกลบไปแล้ว คัดลอกข้อความของคุณได้จากช่องนี้</p>
        <Textarea readOnly aria-label="ข้อความของคุณ" value={entry.text} />
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setLost((list) => list.filter((x) => x !== entry))}
        >
          ปิด
        </Button>
      </div>
    ),
  );
}

function failureMessage(error: unknown, value: string): string {
  const code = error instanceof TextEditError ? error.code : undefined;
  if (code === "text_target_unknown") {
    return "ข้อความนี้ถูกลบไปแล้ว คัดลอกข้อความของคุณไว้ก่อนปิดช่องนี้";
  }
  // A blank value is only refused for a title or label; an optional text is removed instead.
  if (code === "text_edit_invalid") {
    return value.trim() ? "ใช้ข้อความนี้ไม่ได้ ลองแก้แล้วบันทึกอีกครั้ง" : BLANK_TEXT_MESSAGE;
  }
  if (code === "text_field_refused") return "แก้ข้อความส่วนนี้จากหน้านี้ไม่ได้";
  return "บันทึกไม่สำเร็จ ลองอีกครั้ง";
}

/** The inline editor: one line for titles, labels and captions; Markdown with a live preview for the rest. */
function TextEditor({
  target,
  initial,
  block,
  label,
  onSave,
  onClose,
}: {
  target: Target;
  initial: string;
  /** Markdown body (textarea + preview tab) instead of a single line. */
  block: boolean;
  label: string;
  onSave: (value: string, from: string) => Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The Draft's text after it changed under this editor. */
  const [conflict, setConflict] = useState<string | null>(null);
  // The text this editor opened with: live updates change `initial` while it is open.
  const from = useRef(initial);
  const typed = useRef(initial);
  const closed = useRef(false);
  const unmounted = useRef(() => {});
  unmounted.current = () => {
    if (!closed.current && typed.current !== from.current) {
      keepLost({ target, text: typed.current });
    }
  };
  useEffect(() => () => unmounted.current(), []);

  const change = (next: string) => {
    typed.current = next;
    setValue(next);
  };
  const close = () => {
    closed.current = true;
    onClose();
  };
  const save = async () => {
    if (saving) return;
    if (value === from.current) return close();
    setSaving(true);
    setError(null);
    setConflict(null);
    try {
      await onSave(value, from.current);
      close();
    } catch (e) {
      if (e instanceof TextEditError && e.code === "text_conflict" && e.current !== undefined) {
        setConflict(e.current);
      } else setError(failureMessage(e, value));
      setSaving(false);
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey || !block)) {
      e.preventDefault();
      void save();
    } else if (e.key === " ") {
      // Inside a <label> or <legend> a space must not toggle the control it labels.
      e.stopPropagation();
    }
  };

  return (
    <span
      data-editing
      className="block space-y-2 rounded-md border bg-background p-2 font-sans text-sm text-foreground"
      onClick={(e) => e.preventDefault()}
    >
      {block ? (
        <span role="tablist" className="flex gap-1">
          {[
            [false, "แก้ไข"],
            [true, "ตัวอย่าง"],
          ].map(([isPreview, name]) => (
            <Button
              key={String(name)}
              type="button"
              role="tab"
              aria-selected={preview === isPreview}
              size="sm"
              variant={preview === isPreview ? "secondary" : "ghost"}
              onClick={() => setPreview(isPreview as boolean)}
            >
              {name as string}
            </Button>
          ))}
        </span>
      ) : null}
      {block && preview ? (
        <RichText md={value} mode="block" className="min-h-16 rounded-md border p-2" />
      ) : block ? (
        <Textarea
          autoFocus
          aria-label={label}
          value={value}
          disabled={saving}
          onChange={(e) => change(e.target.value)}
          onKeyDown={onKeyDown}
          className="min-h-24 text-sm"
        />
      ) : (
        <Input
          autoFocus
          aria-label={label}
          value={value}
          disabled={saving}
          onChange={(e) => change(e.target.value)}
          onKeyDown={onKeyDown}
        />
      )}
      {error ? (
        <span role="alert" className="block text-destructive">
          {error}
        </span>
      ) : null}
      {conflict !== null ? (
        <span role="alert" className="block space-y-2">
          <span className="block">ข้อความนี้ถูกแก้ไประหว่างที่คุณเปิดช่องนี้</span>
          {[
            ["ข้อความล่าสุด", conflict],
            ["ข้อความของคุณ", value],
          ].map(([name, text]) => (
            <span key={name} className="block rounded-md border p-2">
              <span className="block text-xs text-muted-foreground">{name}</span>
              <span className="block break-words whitespace-pre-wrap">{text || "(ว่าง)"}</span>
            </span>
          ))}
        </span>
      ) : null}
      <span className="flex gap-2">
        {conflict !== null ? (
          <>
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={() => {
                from.current = conflict;
                void save();
              }}
            >
              ใช้ข้อความของฉัน
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={close}>
              ใช้ข้อความล่าสุด
            </Button>
          </>
        ) : (
          <>
            <Button type="button" size="sm" disabled={saving} onClick={() => void save()}>
              บันทึก
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={close}>
              ยกเลิก
            </Button>
          </>
        )}
      </span>
    </span>
  );
}

/**
 * Wraps a rendered text so a click (or Enter on keyboard focus) opens the editor. The wrapper
 * swallows the click so a surrounding <label> does not also fill in the field; links keep working.
 */
export function EditableText({
  formId,
  edit,
  initial,
  block,
  label,
  onSaved,
  children,
}: {
  formId: string;
  edit: Target;
  initial: string;
  block: boolean;
  label: string;
  onSaved: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <TextEditor
        target={edit}
        initial={initial}
        block={block}
        label={label}
        onClose={() => setOpen(false)}
        onSave={async (value, from) => {
          await patchText(formId, [{ ...edit, from, value }]);
          onSaved();
        }}
      />
    );
  }
  return (
    <span
      role="button"
      tabIndex={0}
      title={HINT}
      aria-label={`${HINT}: ${label}`}
      className={cn(
        "group/edit relative cursor-text rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring hover:bg-primary/5",
        block && "block",
      )}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a")) return;
        e.preventDefault();
        setOpen(true);
      }}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          setOpen(true);
        }
      }}
    >
      {children}
      {block ? (
        <PencilIcon aria-hidden className={cn(PENCIL, "absolute top-1 right-1")} />
      ) : (
        // Takes no width, so a required mark stays beside the title; the pencil sits past the mark.
        <span className="relative">
          <PencilIcon
            aria-hidden
            className={cn(PENCIL, "absolute top-1/2 left-3.5 -translate-y-1/2")}
          />
        </span>
      )}
    </span>
  );
}

/** A pencil beside a choice option that opens a one-line editor for its label. */
export function OptionLabelEdit({
  formId,
  questionId,
  optionValue,
  label,
  onSaved,
}: {
  formId: string;
  questionId: string;
  optionValue: string;
  label: string;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <TextEditor
        target={{ id: questionId, field: "option", optionValue }}
        initial={label}
        block={false}
        label={`ป้ายตัวเลือก ${label}`}
        onClose={() => setOpen(false)}
        onSave={async (value, from) => {
          await patchText(formId, [{ id: questionId, field: "option", optionValue, from, value }]);
          onSaved();
        }}
      />
    );
  }
  return (
    <button
      type="button"
      title={HINT}
      aria-label={`${HINT}: ${label}`}
      className="ml-auto rounded-sm p-1 text-muted-foreground opacity-0 group-hover/opt:opacity-60 group-focus-within/opt:opacity-60 hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [@media(hover:none)]:opacity-60"
      onClick={(e) => {
        e.preventDefault();
        setOpen(true);
      }}
    >
      <PencilIcon aria-hidden className="size-3.5" />
    </button>
  );
}
