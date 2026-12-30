import * as React from "react";

import { UploadRefusedError } from "@/lib/public-api";

import type { Strings, UploadRefusal } from "./strings";

export type UploadFile = (
  questionId: string,
  file: File,
) => Promise<{ fileId: string; filename: string }>;

/** fileId -> metadata of files already attached (e.g. after resuming saved answers). */
export type FileMeta = Record<string, { filename: string; size?: number; url?: string }>;
export type RemoveFile = (questionId: string, fileId: string) => Promise<void>;
type Props = {
  id: string;
  questionId: string;
  allowedTypes: string[];
  maxSizeMb: number;
  maxFiles: number;
  value: string[];
  onChange: (value: string[] | undefined) => void;
  uploadFile: UploadFile | undefined;
  describedBy?: string;
  files?: FileMeta;
  removeFile?: RemoveFile;
  /** Show the attached files as download links; nothing can be added or removed. */
  readOnly?: boolean;
  /** Fixed text in the Form's language. */
  t: Strings;
};

function matchesType(file: File, allowed: string[]): boolean {
  const name = file.name.toLowerCase();
  return allowed.some((t) => {
    const type = t.toLowerCase();
    if (type.startsWith(".")) return name.endsWith(type);
    if (type.endsWith("/*")) return file.type.toLowerCase().startsWith(type.slice(0, -1));
    return file.type.toLowerCase() === type;
  });
}

const btn =
  "inline-flex min-h-11 items-center justify-center rounded-[var(--co-radius)] border border-[color:var(--co-border)] px-4 text-sm font-medium disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--co-brand)]";

export function FileField({
  id,
  questionId,
  allowedTypes,
  maxSizeMb,
  maxFiles,
  value,
  onChange,
  uploadFile,
  describedBy,
  files,
  removeFile,
  readOnly,
  t,
}: Props) {
  const [names, setNames] = React.useState<Record<string, string>>({});
  const [uploading, setUploading] = React.useState(0);
  const [problems, setProblems] = React.useState<string[]>([]);
  const inputRef = React.useRef<HTMLInputElement>(null);
  // Uploads finish asynchronously; always append to the latest list.
  const latest = React.useRef(value);
  latest.current = value;

  const nameOf = (fileId: string) => names[fileId] ?? files?.[fileId]?.filename ?? fileId;

  if (readOnly) {
    return value.length === 0 ? (
      <p id={id} className="text-base text-[color:var(--co-muted)]">
        ไม่มีไฟล์
      </p>
    ) : (
      <ul id={id} className="space-y-2">
        {value.map((fileId) => (
          <li key={fileId} className="text-base">
            {files?.[fileId]?.url ? (
              <a
                href={files[fileId].url}
                className="underline underline-offset-4"
                target="_blank"
                rel="noreferrer"
              >
                {nameOf(fileId)}
              </a>
            ) : (
              nameOf(fileId)
            )}
          </li>
        ))}
      </ul>
    );
  }

  if (!uploadFile) {
    return (
      <div>
        <input id={id} type="file" disabled className="sr-only" aria-describedby={`${id}-na`} />
        <p
          id={`${id}-na`}
          className="rounded-[var(--co-radius)] border border-dashed border-[color:var(--co-border)] p-4 text-sm text-[color:var(--co-muted)]"
        >
          ไม่สามารถอัปโหลดไฟล์ได้ที่นี่
        </p>
      </div>
    );
  }

  const room = maxFiles - value.length - uploading;
  const limits = { allowedTypes, maxSizeMb, maxFiles };

  const pick = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const files = Array.from(list);
    const issues: string[] = [];
    const accepted: File[] = [];
    for (const file of files) {
      const reason: UploadRefusal | null = !matchesType(file, allowedTypes)
        ? "type"
        : file.size > maxSizeMb * 1024 * 1024
          ? "size"
          : accepted.length >= room
            ? "count"
            : null;
      if (reason) {
        issues.push(`${file.name}: ${t.uploadRefused(reason, limits)}`);
      } else {
        accepted.push(file);
      }
    }
    setProblems(issues);
    if (inputRef.current) inputRef.current.value = "";
    if (accepted.length === 0) return;
    setUploading((n) => n + accepted.length);
    await Promise.all(
      accepted.map(async (file) => {
        try {
          const res = await uploadFile(questionId, file);
          setNames((prev) => ({ ...prev, [res.fileId]: res.filename }));
          // Several uploads can finish before the next render.
          latest.current = [...latest.current.filter((f) => f !== res.fileId), res.fileId];
          onChange(latest.current);
        } catch (error) {
          const why =
            error instanceof UploadRefusedError
              ? t.uploadRefused(error.reason, limits)
              : t.uploadFailed;
          setProblems((prev) => [...prev, `${file.name}: ${why}`]);
        } finally {
          setUploading((n) => n - 1);
        }
      }),
    );
  };

  const remove = async (fileId: string) => {
    if (removeFile) {
      try {
        await removeFile(questionId, fileId);
      } catch {
        setProblems([`${nameOf(fileId)}: ลบไฟล์ไม่สำเร็จ โปรดลองอีกครั้ง`]);
        return;
      }
    }
    setProblems([]);
    const next = latest.current.filter((f) => f !== fileId);
    onChange(next.length > 0 ? next : undefined);
  };

  return (
    <div className="space-y-3">
      <input
        id={id}
        ref={inputRef}
        type="file"
        multiple={maxFiles > 1}
        accept={allowedTypes.join(",")}
        className="sr-only"
        aria-describedby={describedBy}
        onChange={(e) => void pick(e.target.files)}
      />
      <label
        htmlFor={id}
        className={`${btn} cursor-pointer has-[:focus-visible]:ring-2 ${room <= 0 ? "pointer-events-none opacity-50" : ""}`}
      >
        {uploading > 0 ? "กำลังอัปโหลด…" : "เลือกไฟล์"}
      </label>
      <p className="text-sm text-[color:var(--co-muted)]">
        {allowedTypes.join(", ")} · ไฟล์ละไม่เกิน {maxSizeMb} MB · สูงสุด {maxFiles} ไฟล์
      </p>
      {value.length > 0 ? (
        <ul className="space-y-2">
          {value.map((fileId) => (
            <li
              key={fileId}
              className="flex items-center justify-between gap-3 rounded-[var(--co-radius)] border border-[color:var(--co-border)] pl-3"
            >
              <span className="min-w-0 truncate text-sm">{nameOf(fileId)}</span>
              <button
                type="button"
                onClick={() => remove(fileId)}
                className="min-h-11 shrink-0 px-3 text-sm underline underline-offset-4"
                aria-label={`ลบ ${nameOf(fileId)}`}
              >
                ลบ
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {problems.length > 0 ? (
        <ul role="alert" className="space-y-1 text-sm text-[color:var(--co-error)]">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
