import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { Route } from "@/routes/_auth/connections";

test("the connections page has one heading that names it", () => {
  const Page = Route.options.component!;
  const html = renderToStaticMarkup(<Page />);
  expect(html.match(/<h1[^>]*>([^<]*)<\/h1>/g)).toHaveLength(1);
  expect(html).toContain(">การเชื่อมต่อ</h1>");
  expect(html).not.toContain(">เชื่อมต่อผู้ช่วย AI<");
});
