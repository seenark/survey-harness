import { beforeEach, describe, expect, test } from "bun:test";
import { getOrCreateWorkspace } from "@survey-harness/db/workspace";

import { createForm } from "./domain/forms";
import { issueMcpAccessToken, createSignedInUser, resetDb } from "./test-support";
import { auth, db } from "./services";
import { app, baseUrl, setupForm } from "./public-test-support";

beforeEach(() => resetDb(db));

/** Opens /api/events and yields each data frame; `close` aborts the stream. */
async function openStream(cookie: string) {
  const controller = new AbortController();
  const res = await app.handle(
    new Request(`${baseUrl}/api/events`, { headers: { cookie }, signal: controller.signal }),
  );
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/event-stream");
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const next = async (): Promise<Record<string, unknown>> => {
    const deadline = Date.now() + 3000;
    for (;;) {
      const frame = buffer.indexOf("\n\n");
      if (frame >= 0) {
        const text = buffer.slice(0, frame);
        buffer = buffer.slice(frame + 2);
        const data = text.split("\n").find((l) => l.startsWith("data: "));
        if (data) return JSON.parse(data.slice(6));
        continue;
      }
      const left = deadline - Date.now();
      if (left <= 0) throw new Error("timed out waiting for an event");
      const chunk = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out")), left)),
      ]);
      if (chunk.done) throw new Error("stream closed");
      buffer += decoder.decode(chunk.value);
    }
  };
  return { next, close: () => controller.abort() };
}

describe("workspace event stream", () => {
  test("requires sign-in", async () => {
    expect((await app.handle(new Request(`${baseUrl}/api/events`))).status).toBe(401);
  });

  test("emits each change of the workspace and nothing from another workspace", async () => {
    const s = await setupForm([{ id: "q_name", type: "text", title: "Name" }]);
    const bob = await createSignedInUser(auth, { name: "Bob", email: "b@example.com" });
    const bobWorkspace = await getOrCreateWorkspace(db, bob.user.id);
    const ada = await openStream(s.cookie);
    const other = await openStream(bob.cookie);

    // form_created
    const created = await createForm(db, { workspaceId: s.workspace.id, title: "Another" });
    expect(await ada.next()).toEqual({ type: "form_created", formId: created.id });

    // draft_changed
    await s.add({ id: "q_extra", type: "text", title: "Extra" });
    expect(await ada.next()).toEqual({ type: "draft_changed", formId: s.form.id });

    // published
    await s.publishForm();
    expect(await ada.next()).toEqual({ type: "published", formId: s.form.id });

    // response_submitted
    const { token } = await s.startPartial();
    await s.save(token, { q_name: "Somchai" });
    expect((await s.submit(token)).status).toBe(201);
    expect(await ada.next()).toEqual({ type: "response_submitted", formId: s.form.id });

    // client_used (throttled to one per client) and client_revoked
    const issued = await issueMcpAccessToken(app, db, {
      cookie: s.cookie,
      clientName: "Claude",
      baseUrl,
    });
    const initialize = () =>
      app.handle(
        new Request(`${baseUrl}/mcp`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            authorization: `Bearer ${issued.accessToken}`,
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "initialize",
            params: {
              protocolVersion: "2025-06-18",
              capabilities: {},
              clientInfo: { name: "t", version: "1" },
            },
          }),
        }),
      );
    expect((await initialize()).status).toBe(200);
    expect((await initialize()).status).toBe(200);
    expect(await ada.next()).toEqual({ type: "client_used", clientId: issued.clientId });
    const revoke = await app.handle(
      new Request(`${baseUrl}/api/oauth-clients/${issued.clientId}`, {
        method: "DELETE",
        headers: { cookie: s.cookie, origin: baseUrl },
      }),
    );
    expect(revoke.status).toBe(200);
    expect(await ada.next()).toEqual({ type: "client_revoked", clientId: issued.clientId });

    // Bob saw none of it: his first event is his own.
    const mine = await createForm(db, { workspaceId: bobWorkspace.id, title: "Bob's" });
    expect(await other.next()).toEqual({ type: "form_created", formId: mine.id });

    ada.close();
    other.close();
  });
});
