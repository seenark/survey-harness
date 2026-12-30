import { defaultTheme, IMAGE_MAX_BYTES, IMAGE_TYPES, type Form } from "@coforms/engine";
import { Button } from "@coforms/ui/components/button";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ExternalLinkIcon, ImageIcon, UploadIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { CopyField } from "@/components/copy-field";
import { RichText } from "@/components/rich-text";
import { ImageLibrary } from "@/components/settings/images";
import { formImageUrl } from "@/components/form-renderer/images";
import { themeStyle } from "@/components/form-renderer/theme";
import { useFormLive } from "@/lib/form-live";
import { FORM_WIDTH } from "@/lib/form-width";
import { uploadLogo } from "@/lib/forms";

export const Route = createFileRoute("/_auth/forms/$id/settings")({ component: SettingsPage });

const ROUNDNESS = {
  none: "เหลี่ยม",
  small: "มนเล็กน้อย",
  medium: "มนปานกลาง",
  large: "มนมาก",
} as const;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      {/* scroll-mt clears the two sticky headers when a #hash lands here. */}
      <h2 id={id} className="scroll-mt-40 text-sm font-medium">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Screen({
  formId,
  screen,
}: {
  formId: string;
  screen: { title: string; body?: string } | undefined;
}) {
  if (!screen) return <p className="text-sm text-muted-foreground">ไม่มี</p>;
  return (
    <div className="space-y-2">
      <div className="rounded-lg border bg-card p-4">
        <p className="font-medium">
          <RichText md={screen.title} mode="inline" />
        </p>
        {screen.body ? (
          <RichText md={screen.body} mode="block" className="mt-1 text-sm text-muted-foreground" />
        ) : null}
      </div>
      <Link
        to="/forms/$id/design"
        params={{ id: formId }}
        className="inline-block text-sm text-primary underline-offset-4 hover:underline"
      >
        แก้ข้อความในหน้าออกแบบ
      </Link>
    </div>
  );
}

function Logo({ formId, document }: { formId: string; document: Form }) {
  const { refresh } = useFormLive();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    setError(null);
    if (file.size > IMAGE_MAX_BYTES) {
      setError("โลโก้ต้องมีขนาดไม่เกิน 5 MB");
      return;
    }
    setBusy(true);
    try {
      await uploadLogo(formId, file);
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "อัปโหลดไม่สำเร็จ");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        {document.logo ? (
          <img
            src={formImageUrl(document, document.logo.image)}
            alt="โลโก้ปัจจุบัน"
            className="h-12 w-auto max-w-32 rounded-md border bg-background object-contain p-1"
          />
        ) : (
          <span className="flex h-12 items-center gap-2 rounded-md border border-dashed px-3 text-sm text-muted-foreground">
            <ImageIcon aria-hidden className="size-4" />
            ยังไม่มีโลโก้
          </span>
        )}
        <input
          ref={input}
          type="file"
          accept={IMAGE_TYPES.join(",")}
          className="sr-only"
          aria-label="อัปโหลดโลโก้"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <Button variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          <UploadIcon />
          {busy ? "กำลังอัปโหลด…" : document.logo ? "เปลี่ยนโลโก้" : "อัปโหลดโลโก้"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">PNG, JPEG หรือ WebP ขนาดไม่เกิน 5 MB</p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function SettingsPage() {
  const { form, publication } = useFormLive();
  const document = form.document;
  const theme = { ...defaultTheme, ...document.theme };
  const swatches = [
    ["สีหลัก", theme.brandColor],
    ["สีตัวอักษร", theme.textColor],
    ["สีพื้นหลัง", theme.background],
  ] as const;

  return (
    <main className={`${FORM_WIDTH} space-y-8 py-6 *:max-w-3xl`}>
      <Section id="settings-link" title="ลิงก์สาธารณะ">
        {publication && publication.liveVersion !== null ? (
          <div className="space-y-2">
            <CopyField value={publication.publicUrl} />
            <a
              href={publication.publicUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
            >
              เปิดในแท็บใหม่
              <ExternalLinkIcon aria-hidden className="size-3.5" />
            </a>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">ลิงก์จะปรากฏหลังเผยแพร่ครั้งแรก</p>
        )}
      </Section>

      <Section id="settings-theme" title="ธีม">
        <ul className="grid gap-2 sm:grid-cols-3">
          {swatches.map(([label, color]) => (
            <li key={label} className="flex items-center gap-2.5 rounded-md border p-2 text-xs">
              <span
                className="size-8 shrink-0 rounded-md border"
                style={{ backgroundColor: color }}
                aria-hidden
              />
              <span className="min-w-0">
                <span className="block font-medium">{label}</span>
                <span className="block font-mono text-muted-foreground">{color}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-muted-foreground">ความมนของมุม: {ROUNDNESS[theme.roundness]}</span>
          <span
            aria-hidden
            className="flex items-center rounded-lg border p-3"
            style={themeStyle(document)}
          >
            <span
              className="px-4 py-1.5 text-sm font-medium"
              style={{
                backgroundColor: "var(--co-brand)",
                color: "var(--co-on-brand)",
                borderRadius: "var(--co-radius)",
              }}
            >
              ตัวอย่างปุ่ม
            </span>
          </span>
        </div>
      </Section>

      <Section id="settings-logo" title="โลโก้">
        <Logo formId={form.id} document={document} />
      </Section>

      <Section id="images" title="รูปภาพของฟอร์ม">
        <ImageLibrary formId={form.id} document={document} />
      </Section>

      <Section id="settings-welcome" title="หน้าต้อนรับ">
        <Screen formId={form.id} screen={document.welcome} />
      </Section>

      <Section id="settings-ending" title="หน้าจบ">
        <Screen formId={form.id} screen={document.ending} />
      </Section>

      <p className="text-xs text-muted-foreground">อยากเปลี่ยนธีม บอกผู้ช่วย AI ของคุณ</p>
    </main>
  );
}
