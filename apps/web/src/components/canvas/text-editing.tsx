import { Button } from "@coforms/ui/components/button";
import { Input } from "@coforms/ui/components/input";
import { Textarea } from "@coforms/ui/components/textarea";
import { cn } from "@coforms/ui/lib/utils";
import { PencilIcon } from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";

import { RichText } from "@/components/rich-text";
import { patchText, type TextEditInput } from "@/lib/form-live";
import { BLANK_TEXT_MESSAGE } from "@/lib/messages";

const HINT = "คลิกเพื่อแก้ข้อความ";

/** The inline editor: one line for titles, labels and captions; Markdown with a live preview for the rest. */
function TextEditor({
  initial,
  block,
  label,
  onSave,
  onClose,
}: {
  initial: string;
  /** Markdown body (textarea + preview tab) instead of a single line. */
  block: boolean;
  label: string;
  onSave: (value: string) => Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(value);
      onClose();
    } catch {
      // A blank value only fails when it is a title or label; an optional text is removed instead.
      setError(value.trim() ? "บันทึกไม่สำเร็จ ลองอีกครั้ง" : BLANK_TEXT_MESSAGE);
      setSaving(false);
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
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
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          className="min-h-24 text-sm"
        />
      ) : (
        <Input
          autoFocus
          aria-label={label}
          value={value}
          disabled={saving}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
        />
      )}
      {error ? (
        <span role="alert" className="block text-destructive">
          {error}
        </span>
      ) : null}
      <span className="flex gap-2">
        <Button type="button" size="sm" disabled={saving} onClick={() => void save()}>
          บันทึก
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={onClose}>
          ยกเลิก
        </Button>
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
  edit: Omit<TextEditInput, "value">;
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
        initial={initial}
        block={block}
        label={label}
        onClose={() => setOpen(false)}
        onSave={async (value) => {
          if (value !== initial) await patchText(formId, [{ ...edit, value }]);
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
      <PencilIcon
        aria-hidden
        className={cn(
          "size-3.5 opacity-0 group-focus-visible/edit:opacity-60 group-hover/edit:opacity-60 [@media(hover:none)]:opacity-60",
          block ? "absolute top-1 right-1" : "ml-1 inline align-baseline",
        )}
      />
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
        initial={label}
        block={false}
        label={`ป้ายตัวเลือก ${label}`}
        onClose={() => setOpen(false)}
        onSave={async (value) => {
          if (value !== label) {
            await patchText(formId, [{ id: questionId, field: "option", optionValue, value }]);
          }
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
