"use client";

import { PickerSurface } from "@coforms/ui/components/picker-surface";
import { cn } from "@coforms/ui/lib/utils";
import { CheckIcon, ChevronDownIcon, SearchIcon } from "lucide-react";
import * as React from "react";

type ListboxOption = {
  value: string;
  label: React.ReactNode;
  /** Plain text used for search and type-ahead. Falls back to `label` when it is a string, else `value`. */
  searchText?: string;
  image?: { src: string; alt?: string };
};

type ListboxProps = {
  options: ListboxOption[];
  value: string | undefined;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  /** Show the search input when options.length is greater than this. */
  searchThreshold?: number;
  searchPlaceholder?: string;
  emptyText?: string;
  /** Heading of the bottom sheet on narrow screens. */
  sheetTitle?: React.ReactNode;
  closeLabel?: string;
  className?: string;
};

function textOf(o: ListboxOption) {
  return o.searchText ?? (typeof o.label === "string" ? o.label : o.value);
}

function Listbox({
  options,
  value,
  onChange,
  placeholder,
  disabled,
  id,
  "aria-labelledby": labelledBy,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  searchThreshold = 10,
  searchPlaceholder,
  emptyText,
  sheetTitle,
  closeLabel,
  className,
}: ListboxProps) {
  const [open, setOpen] = React.useState(false);
  const selected = options.find((o) => o.value === value);
  const listId = React.useId();

  return (
    <PickerSurface
      open={open}
      onOpenChange={setOpen}
      title={sheetTitle ?? placeholder ?? ""}
      closeLabel={closeLabel}
      popupClassName="w-[var(--anchor-width)] min-w-56"
      triggerProps={{
        id,
        disabled,
        role: "combobox",
        "aria-haspopup": "listbox",
        "aria-expanded": open,
        "aria-controls": open ? listId : undefined,
        "aria-labelledby": labelledBy,
        "aria-describedby": describedBy,
        "aria-invalid": invalid,
        "data-slot": "listbox-trigger",
        className: cn(
          "flex min-h-10 w-full items-center justify-between gap-2 rounded-[var(--co-radius,0.375rem)] border border-[var(--co-border,var(--input))] bg-[var(--co-surface,transparent)] px-3 py-2 text-start text-sm text-[var(--co-text,inherit)] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--co-brand,var(--ring))] disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-[var(--co-error,var(--destructive))]",
          className,
        ),
      }}
      triggerChildren={
        <>
          <span
            className={cn(
              "flex min-w-0 items-center gap-2",
              !selected && "text-[var(--co-muted,var(--muted-foreground))]",
            )}
          >
            {selected?.image ? (
              <img
                src={selected.image.src}
                alt={selected.image.alt ?? ""}
                className="size-6 shrink-0 rounded object-cover"
              />
            ) : null}
            <span className="truncate">{selected ? selected.label : placeholder}</span>
          </span>
          <ChevronDownIcon className="size-4 shrink-0 opacity-60" aria-hidden />
        </>
      }
    >
      <ListboxPanel
        listId={listId}
        options={options}
        value={value}
        searchable={options.length > searchThreshold}
        searchPlaceholder={searchPlaceholder}
        emptyText={emptyText}
        labelledBy={labelledBy}
        ariaLabel={
          typeof (sheetTitle ?? placeholder) === "string"
            ? String(sheetTitle ?? placeholder)
            : undefined
        }
        onPick={(v) => {
          onChange(v);
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      />
    </PickerSurface>
  );
}

type PanelProps = {
  listId: string;
  options: ListboxOption[];
  value: string | undefined;
  searchable: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  labelledBy?: string;
  ariaLabel?: string;
  onPick: (value: string) => void;
  onClose: () => void;
};

function ListboxPanel({
  listId,
  options,
  value,
  searchable,
  searchPlaceholder,
  emptyText,
  labelledBy,
  ariaLabel,
  onPick,
  onClose,
}: PanelProps) {
  const [query, setQuery] = React.useState("");
  const q = query.trim().toLowerCase();
  const items = q ? options.filter((o) => textOf(o).toLowerCase().includes(q)) : options;
  const [active, setActive] = React.useState(() =>
    Math.max(
      0,
      options.findIndex((o) => o.value === value),
    ),
  );
  const activeIndex = Math.min(active, Math.max(items.length - 1, 0));
  // One option with an image reserves the thumbnail column for every row.
  const anyImage = options.some((o) => o.image);
  const focusRef = React.useRef<HTMLInputElement & HTMLDivElement>(null);
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const typeahead = React.useRef({ text: "", at: 0 });

  // Popover/dialog may move focus on open; take it back on the next frame.
  React.useEffect(() => {
    const raf = requestAnimationFrame(() => focusRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, []);

  React.useEffect(() => {
    listRef.current?.querySelector("[data-active]")?.scrollIntoView({
      block: "nearest",
    });
  }, [activeIndex, q]);

  const optionId = (i: number) => `${listId}-opt-${i}`;

  function onKeyDown(e: React.KeyboardEvent) {
    const last = items.length - 1;
    switch (e.key) {
      case "ArrowDown":
        setActive(Math.min(activeIndex + 1, last));
        break;
      case "ArrowUp":
        setActive(Math.max(activeIndex - 1, 0));
        break;
      case "Home":
        if (searchable) return;
        setActive(0);
        break;
      case "End":
        if (searchable) return;
        setActive(last);
        break;
      case "Enter":
        if (items[activeIndex]) onPick(items[activeIndex].value);
        break;
      case "Escape":
        onClose();
        break;
      default: {
        if (searchable || e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
        const t = typeahead.current;
        const now = Date.now();
        t.text = (now - t.at > 700 ? "" : t.text) + e.key.toLowerCase();
        t.at = now;
        // Repeating a single letter cycles through matches; otherwise match the typed prefix.
        const cycle = t.text.length > 1 && [...t.text].every((c) => c === t.text[0]);
        const prefix = cycle ? t.text[0]! : t.text;
        const from = cycle ? activeIndex + 1 : 0;
        const ordered = [...items.slice(from), ...items.slice(0, from)];
        const hit = ordered.find((o) => textOf(o).toLowerCase().startsWith(prefix));
        if (hit) setActive(items.indexOf(hit));
        e.preventDefault();
        return;
      }
    }
    e.preventDefault();
  }

  const aria = {
    "aria-activedescendant": items.length ? optionId(activeIndex) : undefined,
    "aria-controls": `${listId}-list`,
  };

  return (
    <div className="flex max-h-[min(20rem,60dvh)] flex-col text-sm">
      {searchable ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--co-border,var(--border))] px-3">
          <SearchIcon className="size-4 shrink-0 opacity-60" aria-hidden />
          <input
            ref={focusRef}
            type="text"
            role="combobox"
            aria-expanded
            aria-autocomplete="list"
            aria-label={searchPlaceholder}
            value={query}
            placeholder={searchPlaceholder}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            className="h-10 w-full min-w-0 bg-transparent outline-none placeholder:text-[var(--co-muted,var(--muted-foreground))]"
            {...aria}
          />
        </div>
      ) : null}
      <div
        ref={
          searchable
            ? listRef
            : (el) => {
                listRef.current = el;
                (focusRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
              }
        }
        id={`${listId}-list`}
        role="listbox"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : ariaLabel}
        tabIndex={searchable ? undefined : 0}
        onKeyDown={searchable ? undefined : onKeyDown}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 outline-none"
        {...(searchable ? {} : aria)}
      >
        {items.length === 0 ? (
          <div className="px-3 py-6 text-center text-[var(--co-muted,var(--muted-foreground))]">
            {emptyText}
          </div>
        ) : (
          items.map((o, i) => {
            const isSelected = o.value === value;
            return (
              <div
                key={o.value}
                id={optionId(i)}
                role="option"
                aria-selected={isSelected}
                data-active={i === activeIndex ? "" : undefined}
                onMouseMove={() => i !== activeIndex && setActive(i)}
                // Keep focus on the input/listbox so aria-activedescendant stays valid.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onPick(o.value)}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-[calc(var(--co-radius,0.5rem)-2px)] px-2 py-2",
                  i === activeIndex && "bg-[var(--co-brand-soft,var(--muted))]",
                )}
              >
                {o.image ? (
                  <img
                    src={o.image.src}
                    alt={o.image.alt ?? ""}
                    className="size-12 shrink-0 rounded object-cover"
                  />
                ) : anyImage ? (
                  <span aria-hidden className="size-12 shrink-0" />
                ) : null}
                <span className="min-w-0 flex-1">{o.label}</span>
                {isSelected ? (
                  <CheckIcon
                    className="size-4 shrink-0 text-[var(--co-brand,currentColor)]"
                    aria-hidden
                  />
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export { Listbox };
export type { ListboxOption, ListboxProps };
