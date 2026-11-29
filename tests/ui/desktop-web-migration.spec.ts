import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect } from './support/fixtures';
import { composer, expectReply, openChat, openSettings, replyTo, sendText, uniqueToken } from './support/actions';

test('desktop reviews and publishes a saved skill draft @settings', async ({ page, instance }) => {
  const name = `review-${uniqueToken()}`;
  const workspace = join(instance.dataDir, 'sessions', 'default');
  const draftDir = join(workspace, 'skill-drafts');
  const file = join(draftDir, `${name}.md`);
  const original = `---\nname: ${name}\ndescription: Review the test fixture\ndraft: true\n---\n\nOriginal workflow\n`;
  await mkdir(draftDir, { recursive: true });
  await writeFile(file, original);
  await openChat(page);
  await page.getByRole('navigation', { name: 'Chat', exact: true }).getByRole('button', { name: 'Skills', exact: true }).click();
  await page.getByRole('button', { name: 'Skill Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Skill Settings', exact: true });
  const title = page.getByText('Skill drafts', { exact: true });
  await settings.getByText('Skill drafts', { exact: true }).click();
  const draft = settings.locator('details').filter({ has: title });
  await draft.getByRole('button', { name: 'Review', exact: true }).click();
  const editor = draft.getByRole('textbox', { name: 'Draft content' });
  await editor.fill('');
  await expect(draft.getByRole('button', { name: 'Publish as skill' })).toBeDisabled();
  await editor.fill(original.replace('Original workflow', 'Edited workflow'));
  await draft.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(draft.getByRole('status').filter({ hasText: 'Drafts updated' })).toBeVisible();
  expect(await readFile(file, 'utf8')).toContain('Edited workflow');
  await draft.getByRole('button', { name: 'Review', exact: true }).click();
  await draft.getByRole('button', { name: 'Publish as skill' }).click();
  await expect(draft.getByRole('status').filter({ hasText: 'Skill published' })).toBeVisible();
  expect(await readFile(join(workspace, 'skills', name, 'SKILL.md'), 'utf8')).toContain('Edited workflow');
  await expect(draft.getByText('No skill drafts', { exact: true })).toBeVisible();
});

test('desktop opens model errors, built-in subagents and a conversation prompt preview @settings', async ({ page, instance }) => {
  const question = `Preview test ${uniqueToken()}`;
  await openChat(page);
  replyTo(instance.model, question, { type: 'text', text: `REPLY:${question}` });
  await sendText(page, question);
  await expectReply(page, `REPLY:${question}`);
  await composer(page).fill('Pending prompt query');
  await page.getByRole('button', { name: 'Statistics', exact: true }).click();
  const request = page.waitForRequest(req => req.url().includes('/api/web/system-prompt?'));
  await page.getByText('System prompt preview', { exact: true }).click();
  expect(new URL((await request).url()).searchParams.get('query')).toBe('Pending prompt query');
  await expect(page.locator('.prompt-preview pre')).not.toBeEmpty();
  await page.locator('.chat-stats-page').getByRole('button', { name: 'Back to conversation' }).click();
  await openSettings(page);
  await page.getByRole('button', { name: 'Agents', exact: true }).click();
  await page.getByText('Built-in subagents', { exact: true }).click();
  await expect(page.getByText(/^Tools · /).first()).toBeVisible();
  await page.getByRole('button', { name: 'Activity & Logs', exact: true }).click();
  await page.getByRole('tab', { name: 'Logs', exact: true }).click();
  await page.route('**/api/settings/model-errors', route => route.fulfill({ status: 500, json: { error: 'Fixture unavailable' } }), { times: 1 });
  await page.getByText('Model errors', { exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Fixture unavailable' })).toBeVisible();
  const errors = page.locator('details').filter({ has: page.getByText('Model errors', { exact: true }) }).last();
  await errors.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(errors.getByText('No matching model errors')).toBeVisible();
});

test('desktop runs and deletes multiple scheduled tasks with confirmation @workspace', async ({ page, request, instance }) => {
  const suffix = uniqueToken();
  const titles = [`Bulk first ${suffix}`, `Bulk second ${suffix}`];
  for (const text of titles) {
    const response = await request.post(instance.endpoint + '/api/desktop/tasks', {
      headers: { origin: instance.endpoint },
      data: { action: 'create', task: { kind: 'channel', channel: 'web', botId: 'default', chatId: suffix,
        scope: 'workspace', text, delivery: 'text', schedule: '0 8 1 1 *', timezone: 'Asia/Shanghai', sessionMode: 'fresh' } }
    });
    expect(response.ok()).toBe(true);
  }
  await openChat(page);
  await page.getByRole('button', { name: 'Auto tasks', exact: true }).click();
  await page.getByRole('button', { name: 'Bulk actions', exact: true }).click();
  for (const title of titles) await page.getByRole('button', { name: title, exact: true }).click();
  for (const title of titles) replyTo(instance.model, title, { type: 'text', text: `Completed ${title}` });
  const triggered = page.waitForResponse(response => response.url().endsWith('/api/desktop/tasks')
    && response.request().method() === 'POST' && response.request().postDataJSON()?.action === 'trigger');
  await page.getByRole('button', { name: 'Run now (2)', exact: true }).click();
  expect((await (await triggered).json()).affected).toHaveLength(2);
  await expect(page.getByText('Selected 0', { exact: true })).toBeVisible();
  for (const title of titles) await page.getByRole('button', { name: title, exact: true }).click();
  await page.getByRole('button', { name: 'Delete (2)', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm delete', exact: true }).click();
  for (const title of titles) await expect(page.getByRole('button', { name: title, exact: true })).toHaveCount(0);
});

test('standalone browser pages are retired and the desktop service still responds @smoke', async ({ request, instance }) => {
  for (const path of ['/', '/settings', '/settings/skill-drafts', '/settings/ai/errors']) {
    expect((await request.get(instance.endpoint + path)).status(), path).toBe(404);
  }
  const handshake = await request.get(instance.endpoint + '/api/desktop/handshake');
  expect(handshake.ok()).toBe(true);
  expect(await handshake.json()).toMatchObject({ service: 'molibot', protocolVersion: 1 });
  for (const path of ['/api/desktop/bootstrap', '/api/sessions?profileId=default']) {
    const response = await request.get(instance.endpoint + path);
    expect(response.ok(), path).toBe(true);
    expect((await response.json()).ok, path).toBe(true);
  }
});
