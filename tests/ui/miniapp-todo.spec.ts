import { fileURLToPath } from "node:url";
import { expect, test } from "./support/fixtures";

test("Todo separates overdue and today, supports undo, and keeps Inbox reachable", async ({ instance, page, request }) => {
  const source = fileURLToPath(new URL("../../src/lib/server/miniapps/builtin/todo/", import.meta.url));
  const installed = await request.post(instance.endpoint + "/api/desktop/miniapps/install", {
    headers: { origin: instance.endpoint },
    data: { source: "directory", path: source }
  });
  expect(installed.ok(), await installed.text()).toBe(true);

  const base = instance.endpoint + "/miniapps/todo";
  const today = new Date();
  const dateAt = (offset: number) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-");
  };
  for (const [title, dueAt] of [
    ["Late task", dateAt(-1)], ["Due today", dateAt(0)], ["Future task", dateAt(1)], ["Inbox capture", undefined]
  ]) {
    const created = await request.post(`${base}/api/todos`, {
      headers: { "x-molibot-miniapp-proxy": "v1" }, data: { title, dueAt }
    });
    expect(created.ok(), await created.text()).toBe(true);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(`${base}/**`, route => route.continue({
    headers: { ...route.request().headers(), "x-molibot-miniapp-proxy": "v1" }
  }));
  const opened = await page.goto(`${base}/index.html?locale=en-US&theme=light`);
  expect(opened?.ok()).toBe(true);
  const todayView = page.getByRole("button", { name: "Today", exact: true });
  await expect(todayView).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", { name: "Overdue" })).toContainText("Late task");
  const current = page.getByRole("region", { name: "Due today" });
  await expect(current).toContainText("Due today");
  await expect(page.getByText("Future task", { exact: true })).toHaveCount(0);
  await current.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(current.locator(".todo-item")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(current.locator(".todo-item")).toHaveCount(1);
  await expect(current.getByRole("button", { name: "Complete", exact: true })).toBeEnabled();

  await page.getByPlaceholder("New To-Do").fill("New undated capture");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const allTasks = page.getByRole("button", { name: "All tasks", exact: true });
  await expect(allTasks).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("New undated capture", { exact: true })).toBeVisible();
  await expect(page.getByText("Inbox capture", { exact: true })).toBeVisible();
  await expect(page.getByText("Future task", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
