import type { Form } from "@coforms/engine";
import { Button } from "@coforms/ui/components/button";
import { Trash2Icon, UploadIcon } from "lucide-react";
import { useRef, useState } from "react";

import { ImageInUseError, removeImage, uploadImage } from "@/lib/forms";
import { usePreview } from "@/lib/preview";

export const IMAGE_TYPES = "image/png,image/jpeg,image/webp";
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** Public URL of a stored image file. */
export const imageFileUrl = (fileId: string) => `/api/public/images/${fileId}`;

/** The Form's image library: thumbnails, upload and removal (refused while an item still uses the image). */
export function ImageLibrary({ formId, document }: { formId: string; document: Form }) {
  const { refresh } = usePreview();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const images = document.images ?? [];

  async function run(action: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await action();
      refresh();
    } catch (e) {
      setError(
        e instanceof ImageInUseError
          ? `รูปนี้ยังใช้อยู่ใน ${e.items.join(", ")}`
          : e instanceof Error
            ? e.message
            : "ทำรายการไม่สำเร็จ",
      );
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="space-y-3">
      {images.length === 0 ? (
        <p className="text-sm text-muted-foreground">ยังไม่มีรูป อัปโหลดเอง หรือบอก AI ให้ใส่รูปจากลิงก์</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {images.map((image) => (
            <li key={image.id} className="flex items-center gap-3 rounded-md border p-2">
              <img
                src={imageFileUrl(image.fileId)}
                alt={image.alt ?? image.id}
                className="size-14 shrink-0 rounded border bg-background object-contain"
              />
              <span className="min-w-0 flex-1 text-xs">
                <span className="block truncate font-mono">{image.id}</span>
                <span className="block text-muted-foreground">
                  {image.width}×{image.height} px
                </span>
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={busy}
                aria-label={`ลบรูป ${image.id}`}
                onClick={() => void run(() => removeImage(formId, image.id))}
              >
                <Trash2Icon />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        accept={IMAGE_TYPES}
        className="sr-only"
        aria-label="อัปโหลดรูป"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (!file) return;
          if (file.size > IMAGE_MAX_BYTES) setError("รูปต้องมีขนาดไม่เกิน 5 MB");
          else void run(() => uploadImage(formId, file));
        }}
      />
      <Button variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
        <UploadIcon />
        {busy ? "กำลังอัปโหลด…" : "อัปโหลดรูป"}
      </Button>
      <p className="text-xs text-muted-foreground">PNG, JPEG หรือ WebP ขนาดไม่เกิน 5 MB</p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
