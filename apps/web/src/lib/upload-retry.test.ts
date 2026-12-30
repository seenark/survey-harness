import { afterAll, expect, spyOn, test } from "bun:test";

import { UploadRefusedError, uploadPartialFile } from "./public-api";

const spy = spyOn(globalThis, "fetch");
afterAll(() => spy.mockRestore());

/** A server for a question that allows one file, with switchable failures. */
function server(fail: { put?: boolean; release?: boolean }) {
  const slots = new Set<string>();
  let issued = 0;
  spy.mockImplementation((async (url: string, init: RequestInit) => {
    if (url === "/put") {
      if (fail.put) throw new TypeError("network");
      return new Response();
    }
    if (init.method === "DELETE") {
      if (fail.release) throw new TypeError("network");
      slots.delete(url.split("/").at(-1)!);
      return new Response();
    }
    if (url.endsWith("/complete")) return new Response();
    if (slots.size > 0) return Response.json({ code: "count" }, { status: 422 });
    const fileId = `f${++issued}`;
    slots.add(fileId);
    return Response.json({ fileId, uploadUrl: "/put", contentType: "text/plain" });
  }) as typeof fetch);
}

const file = new File(["abc"], "a.txt", { type: "text/plain" });

test("a failed transfer releases its slot, so the retry succeeds", async () => {
  const fail = { put: true };
  server(fail);
  await expect(uploadPartialFile("released", "q", file)).rejects.toThrow("network");
  fail.put = false;
  expect(await uploadPartialFile("released", "q", file)).toEqual({
    fileId: "f2",
    filename: "a.txt",
  });
});

test("a release that also failed is repeated before the next attempt", async () => {
  const fail = { put: true, release: true };
  server(fail);
  await expect(uploadPartialFile("kept", "q", file)).rejects.toThrow("network");
  fail.put = false;
  await expect(uploadPartialFile("kept", "q", file)).rejects.toBeInstanceOf(UploadRefusedError);
  fail.release = false;
  expect((await uploadPartialFile("kept", "q", file)).fileId).toBe("f2");
});
