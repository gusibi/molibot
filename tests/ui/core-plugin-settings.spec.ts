import { test, expect } from "./support/fixtures";
import { openChat, openSettings } from "./support/actions";
import type { Page } from "@playwright/test";

async function openPlugins(page: Page): Promise<void> {
  await openSettings(page);
  const extensions = page.getByRole("button", { name: "Extensions", exact: true });
  if (!await extensions.isVisible()) {
    await page.getByRole("button", { name: /^Developer mode/ }).click();
  }
  await extensions.click();
  await page.getByRole("tab", { name: "Plugins", exact: true }).click();
}

test("built-in plugin settings open, save, and reload after a service restart", async ({ page, instance }) => {
  const plugins = [
    { name: "Memory Backend", label: "Daily reflection time", time: "04:15" },
    { name: "Daily Materials / Review", label: "Daily run time", time: "22:45" }
  ];
  const openPlugin = async (name: string) => {
    await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  };
  const backToPlugins = page.getByRole("button", { name: "Back to plugins", exact: true });
  const reflectionModel = page.getByRole("button", { name: "Reflection model", exact: true });
  const inheritedModel = "Follow compaction or text model";
  const fixtureModel = "[Custom] UI Test / fixture";

  await openChat(page);
  await openPlugins(page);

  for (const { name, label, time } of plugins) {
    await openPlugin(name);
    const field = page.getByLabel(label, { exact: true });
    await expect(field).toBeVisible({ timeout: 5000 });
    await field.fill(time);
    if (name === "Memory Backend") {
      await expect(reflectionModel).toHaveText(inheritedModel);
      await reflectionModel.click();
      await page.getByRole("option", { name: fixtureModel, exact: true }).click();
    }
    await page.getByRole("button", { name: "Save Settings", exact: true }).click();
    await expect(page.getByText("Plugin settings saved", { exact: true }).first()).toBeVisible();
    await expect(field).toHaveValue(time);
    await backToPlugins.click();
  }

  await instance.restartService();
  await openChat(page);
  await openPlugins(page);

  for (const { name, label, time } of plugins) {
    await openPlugin(name);
    await expect(page.getByLabel(label, { exact: true })).toHaveValue(time);
    if (name === "Memory Backend") {
      await expect(reflectionModel).toHaveText(fixtureModel);
      const rejected = await page.request.put(instance.endpoint + "/api/settings/plugins/core/memory", {
        data: { reflectionModelKey: "custom|missing|unconfigured" }
      });
      expect(rejected.status()).toBe(400);
      await reflectionModel.click();
      await page.getByRole("option", { name: inheritedModel, exact: true }).click();
      await page.getByRole("button", { name: "Save Settings", exact: true }).click();
      await expect(page.getByText("Plugin settings saved", { exact: true }).first()).toBeVisible();
      await expect(reflectionModel).toHaveText(inheritedModel);
    }
    await backToPlugins.click();
  }
});

test("memory settings show the configured embedding model and open its settings", async ({ page }) => {
  const embedding = { providerId: "fixture", providerName: "QA Vector Lane", model: "BAAI/bge-m3" };
  await page.route("**/api/settings/plugins/core/memory", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), embedding } });
  });

  await openChat(page);
  await openPlugins(page);
  await page.getByRole("button", { name: /^Memory Backend/ }).click();
  await expect(page.getByText("Configured model · BAAI/bge-m3 (QA Vector Lane)", { exact: true })).toBeVisible({ timeout: 5000 });

  await page.getByRole("button", { name: "Manage Embedding Models", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Embedding", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "Add vector lane", exact: true }).first()).toBeVisible();
});

test("memory task notification destination is shared and persists across a service restart", async ({ page, instance }) => {
  const notificationTarget = page.getByRole("button", { name: "Memory task notification target", exact: true });
  const feishu = "Feishu · Test Feishu · oc_test";
  const telegram = "Telegram · Test Telegram · 12345";

  await openChat(page);
  await openPlugins(page);
  await page.getByRole("button", { name: /^Memory Backend/ }).click();
  await expect(page.getByText("No authorized Feishu or Telegram chat available")).toBeVisible({ timeout: 5000 });

  for (const [channel, name, chatId, enabled] of [
    ["telegram", "Test Telegram", "12345", true],
    ["feishu", "Test Feishu", "oc_test", true],
    ["feishu", "Disabled Feishu", "oc_disabled", false]
  ] as const) {
    const result = await page.request.put(instance.endpoint + "/api/desktop/channels", {
      data: { channel, id: name.toLowerCase().replaceAll(" ", "-"), name, enabled, allowedChatIds: [chatId] }
    });
    expect(result.ok()).toBe(true);
  }

  await page.getByRole("button", { name: "Back to plugins" }).click();
  await page.getByRole("button", { name: /^Memory Backend/ }).click();
  await expect(notificationTarget).toHaveText(telegram);
  await notificationTarget.click();
  await expect(page.getByRole("option", { name: /Disabled Feishu/ })).toHaveCount(0);
  await page.getByRole("option", { name: feishu, exact: true }).click();
  await page.getByRole("button", { name: "Save Settings", exact: true }).click();
  await expect(page.getByText("Plugin settings saved", { exact: true }).first()).toBeVisible();

  const unauthorized = await page.request.put(instance.endpoint + "/api/settings/plugins/core/memory", {
    data: { reflectionNotificationTarget: JSON.stringify({ channel: "feishu", botId: "test-feishu", chatId: "oc_unlisted" }) }
  });
  expect(unauthorized.status()).toBe(400);

  await instance.restartService();
  await openChat(page);
  await openPlugins(page);
  await page.getByRole("button", { name: /^Daily Materials \/ Review/ }).click();
  await expect(notificationTarget).toHaveText(feishu);
  await notificationTarget.click();
  await page.getByRole("option", { name: telegram, exact: true }).click();
  await page.getByRole("button", { name: "Save Settings", exact: true }).click();
  await expect(page.getByText("Plugin settings saved", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "Back to plugins" }).click();
  await page.getByRole("button", { name: /^Memory Backend/ }).click();
  await expect(notificationTarget).toHaveText(telegram);
});
