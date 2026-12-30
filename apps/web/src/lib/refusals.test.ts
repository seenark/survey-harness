import { expect, test } from "bun:test";

import { formatRefusal } from "./messages";

test("a refusal code becomes Thai with its limit; anything else becomes the Thai fallback", () => {
  const body = { error: "Image must be…", code: "image_too_large", params: { maxMb: 5 } };
  expect(formatRefusal(body)).toBe("รูปต้องมีขนาดไม่เกิน 5 MB");
  expect(formatRefusal({ error: "Internal server error" }, "ลบไม่สำเร็จ")).toBe("ลบไม่สำเร็จ");
  expect(formatRefusal(null)).toBe("ทำรายการไม่สำเร็จ");
});
