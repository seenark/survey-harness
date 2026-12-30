import { CopyField } from "@/components/copy-field";

const CLIENTS = [
  {
    name: "Claude",
    steps: [
      "เปิด Settings แล้วไปที่ Connectors",
      "เลือก Add custom connector แล้ววาง URL ด้านบน",
      "ลงชื่อเข้าใช้ด้วย Google และกดอนุญาต",
    ],
  },
  {
    name: "ChatGPT",
    steps: [
      "เปิด Settings > Connectors แล้วเปิดโหมดนักพัฒนา (Developer mode)",
      "เลือกสร้างตัวเชื่อมต่อใหม่ แล้ววาง URL ด้านบน",
      "ลงชื่อเข้าใช้ด้วย Google และกดอนุญาต",
    ],
  },
  {
    name: "VS Code / Copilot",
    steps: [
      "เปิด Command Palette แล้วเลือก MCP: Add Server",
      "เลือกชนิด HTTP แล้ววาง URL ด้านบน",
      "ลงชื่อเข้าใช้ด้วย Google และกดอนุญาต",
    ],
  },
];

/**
 * MCP URL plus per-client setup steps; shared by the empty Forms list and the connections page,
 * whose own heading already names it.
 */
export function ConnectSteps({ heading = true }: { heading?: boolean }) {
  const mcpUrl = `${typeof window === "undefined" ? "" : window.location.origin}/mcp`;

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <div>
        {heading ? <h2 className="text-lg font-semibold tracking-tight">เชื่อมต่อผู้ช่วย AI</h2> : null}
        <p className="mt-1 text-sm text-muted-foreground">
          เพิ่ม URL นี้เป็น MCP server ในผู้ช่วย AI ของคุณ แล้วบอกให้สร้างฟอร์ม
        </p>
      </div>
      <CopyField value={mcpUrl} />
      <div className="space-y-2">
        {CLIENTS.map((c) => (
          <details key={c.name} className="group rounded-lg border px-4">
            <summary className="flex min-h-11 cursor-pointer items-center font-medium select-none">
              {c.name}
            </summary>
            <ol className="list-decimal space-y-1.5 pb-3 pl-5 text-sm text-muted-foreground">
              {c.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </details>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        ยังใช้กับ Cursor, Windsurf และ Gemini CLI ไม่ได้ เพราะยังไม่รองรับการลงทะเบียนแบบ CIMD
      </p>
    </section>
  );
}
