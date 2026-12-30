import { describe, expect, test } from "bun:test";
import { parseForm } from "@coforms/engine";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from "@tanstack/react-router";
import { renderToStaticMarkup } from "react-dom/server";

import { DesignCanvas } from "./design-canvas";

async function canvas(extra: Record<string, unknown>) {
  const parsed = parseForm({
    schemaVersion: 1,
    title: "T",
    sections: ["a", "b"].map((id) => ({
      id: `s_${id}`,
      title: id,
      items: [{ id: `q_${id}`, type: "text", title: `คำถาม ${id}` }],
    })),
    ...extra,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  const router = createRouter({
    history: createMemoryHistory(),
    routeTree: createRootRoute({
      component: () => (
        <DesignCanvas
          formId="f"
          document={parsed.form}
          issues={[]}
          highlighted={new Set()}
          comments={[]}
          onCommentsChanged={() => {}}
          status={null}
          onOpenReadiness={() => {}}
        />
      ),
    }),
  });
  await router.load();
  return renderToStaticMarkup(<RouterProvider router={router} />);
}

const WELCOME = 'aria-label="หน้าต้อนรับ"';
const ENDING = 'aria-label="หน้าจบ"';

describe("the design canvas", () => {
  test("has the welcome card above the Form and the ending card below it", async () => {
    const html = await canvas({ welcome: { title: "สวัสดี" }, ending: { title: "ลาก่อน" } });
    const question = html.indexOf("คำถาม a");
    expect(html.indexOf(WELCOME)).toBeGreaterThan(-1);
    expect(html.indexOf(WELCOME)).toBeLessThan(question);
    expect(html.indexOf(ENDING)).toBeGreaterThan(question);
  });

  test("shows only the cards the Form has", async () => {
    const welcomeOnly = await canvas({ welcome: { title: "สวัสดี" } });
    expect(welcomeOnly).toContain(WELCOME);
    expect(welcomeOnly).not.toContain(ENDING);
    const endingOnly = await canvas({ ending: { title: "ลาก่อน" } });
    expect(endingOnly).toContain(ENDING);
    expect(endingOnly).not.toContain(WELCOME);
  });

  test("calls a Section ส่วน in the page switcher", async () => {
    const html = await canvas({ layout: "paged" });
    expect(html).toContain('aria-label="ส่วนถัดไป"');
  });
});
