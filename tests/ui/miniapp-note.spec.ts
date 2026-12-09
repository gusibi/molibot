import { copyFile, cp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "./support/fixtures";
import { expectReply, openChat, replyTo, sendText } from "./support/actions";

test("Note preserves failed writes and saves each draft once on retry", async ({ instance, page, request }) => {
  // Install the working-tree package into the test service's disposable data directory.
  const fixture = join(instance.dataDir, "note-fixture");
  const source = fileURLToPath(new URL("../../src/lib/server/miniapps/builtin/note/", import.meta.url));
  await cp(source, fixture, { recursive: true });
  const vendor = join(fixture, "ui", "vendor");
  await mkdir(vendor, { recursive: true });
  await copyFile(fileURLToPath(import.meta.resolve("marked")), join(vendor, "marked.esm.js"));

  const installed = await request.post(instance.endpoint + "/api/desktop/miniapps/install", {
    headers: { origin: instance.endpoint },
    data: { source: "directory", path: fixture }
  });
  expect(installed.ok(), await installed.text()).toBe(true);
  const enabled = await request.patch(instance.endpoint + "/api/desktop/miniapps", {
    headers: { origin: instance.endpoint },
    data: { appId: "note", enabled: true }
  });
  expect(enabled.ok(), await enabled.text()).toBe(true);

  // Match the desktop transport marker only for this local test app.
  const base = instance.endpoint + "/miniapps/note";
  let failWrite = true;
  await page.route(`${base}/**`, route => {
    const method = route.request().method();
    if (failWrite && (method === "POST" || method === "PATCH")) {
      return route.fulfill({ status: 503, json: { error: "Fixture unavailable" } });
    }
    return route.continue({
      headers: { ...route.request().headers(), "x-molibot-miniapp-proxy": "v1" }
    });
  });

  const opened = await page.goto(`${base}/index.html?locale=en-US&theme=light`);
  expect(opened?.ok()).toBe(true);
  const composer = page.locator("#composer");
  const draft = composer.locator("#content");
  const add = composer.locator("button[type=submit]");
  await page.locator("#composer-collapsed").click();
  await draft.fill("Keep this local draft");
  await add.click();
  await expect(page.locator("#status")).toBeVisible();
  await expect(draft).toHaveValue("Keep this local draft");

  failWrite = false;
  await add.click();
  await expect(composer).toBeHidden();
  await page.locator(".note-card").filter({ hasText: "Keep this local draft" }).click();

  failWrite = true;
  const editor = page.locator("#edit-modal");
  const revised = editor.locator("#edit-content");
  const save = editor.locator("#modal-save-btn");
  await revised.fill("Keep this revised draft");
  await save.click();
  await expect(editor.getByRole("alert")).toBeVisible();
  await expect(revised).toHaveValue("Keep this revised draft");

  failWrite = false;
  await save.click();
  await expect(editor).toBeHidden();
  await instance.restartService();
  const persisted = await request.get(`${base}/api/notes`, {
    headers: { "x-molibot-miniapp-proxy": "v1" }
  });
  expect(persisted.ok(), await persisted.text()).toBe(true);
  expect((await persisted.json()).notes).toMatchObject([{ content: "Keep this revised draft" }]);
  const reopened = await page.goto(`${base}/index.html?locale=en-US&theme=light`);
  expect(reopened?.ok()).toBe(true);
  const notes = page.locator(".note-card");
  await expect(notes).toHaveCount(1);
  await expect(notes.first()).toContainText("Keep this revised draft");
});

test("a Note saved from chat can return to the original message", async ({ instance, page, request }) => {
  const installed = await request.post(instance.endpoint + "/api/desktop/miniapps/builtin", {
    headers: { origin: instance.endpoint },
    data: { appId: "note" }
  });
  expect(installed.ok(), await installed.text()).toBe(true);

  await openChat(page);
  const text = "Keep the provenance of this chat message";
  const answer = "The source should remain discoverable.";
  replyTo(instance.model, text, { type: "text", text: answer });
  await sendText(page, text);
  await expectReply(page, answer);

  const original = page.locator("article[data-message-id]").filter({ hasText: text });
  await original.hover();
  await original.getByTitle("Send to Mini App").click();
  await original.getByRole("menuitem", { name: "Save as Note" }).click();
  const receipt = page.locator(".chat-action-toast");
  await expect(receipt).toContainText("Saved to Note");
  await receipt.getByRole("button", { name: "Open", exact: true }).click();

  // In Chromium preview, forward the iframe's custom protocol through the
  // same local transport route that the desktop WebView uses.
  await page.route(`${instance.frontend}/molibot-api/miniapps/note/**`, route => route.continue({
    headers: { ...route.request().headers(), "x-molibot-miniapp-proxy": "v1" }
  }));
  const frame = page.locator("iframe.miniapp-frame[title='Note']");
  await frame.evaluate(element => {
    const url = new URL((element as HTMLIFrameElement).src);
    (element as HTMLIFrameElement).src = `/molibot-api/miniapps/note${url.pathname}${url.search}`;
  });

  const note = frame.contentFrame();
  await note.locator(".note-card").filter({ hasText: text }).click();
  const source = note.getByRole("button", { name: "View original message" });
  await expect(source).toBeVisible();
  await page.getByRole("navigation", { name: "New chat" })
    .getByRole("button", { name: "New chat", exact: true }).click();
  await expect(original).toHaveCount(0);
  await source.click();
  await expect(original).toBeFocused();
});
