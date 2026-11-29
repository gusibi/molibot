import { expect, test } from './support/fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { importedThemeCss } from '../../apps/desktop/src/lib/theme/themeStyle';
import { hydrateImportedTheme, toStoredImportedTheme } from '../../apps/desktop/src/lib/theme/vscodeTheme';
import { expectReply, openChat, replyTo, sendText, uniqueToken } from './support/actions';
import { modelRequestMatchers, type ModelService } from './support/model-service';

/**
 * Runs one plain turn to learn the conversation id, switches that conversation
 * to auto so a scripted `write` runs without an approval card, then sends
 * `prompt` as a turn that saves a file before it answers. The answer is held
 * until `model.release(key)`; the key is returned with the answer text.
 */
async function sendDeliveringTurn(
  page: Page,
  request: APIRequestContext,
  instance: { endpoint: string; model: ModelService },
  prompt: string,
  answer: string
): Promise<string> {
  const warm = `warm ${uniqueToken()}`;
  replyTo(instance.model, warm, { type: 'text', text: `READY:${warm}` });
  const first = page.waitForRequest(value => value.method() === 'POST' && value.url().endsWith('/api/stream'));
  await sendText(page, warm);
  const admitted = (await first).postDataJSON();
  const permission = await request.post(instance.endpoint + '/api/desktop/session-permission', {
    headers: { origin: instance.endpoint }, data: { profileId: 'default', conversationId: admitted.conversationId, mode: 'auto' }
  });
  expect(permission.ok(), await permission.text()).toBe(true);
  await expectReply(page, `READY:${warm}`);
  const key = uniqueToken();
  instance.model.script({
    name: `delivering-turn-${key}`,
    when: value => modelRequestMatchers(value).lastUserText.includes(prompt),
    reply: value => modelRequestMatchers(value).afterToolResults
      ? { type: 'thinking', thinking: 'Working on the desk note', text: answer, key }
      : { type: 'toolCalls', calls: [{ name: 'write', args: { label: 'Save desk note', path: `desk-${key}.txt`, content: 'saved' } }] }
  });
  await sendText(page, prompt);
  return key;
}

test('the Agent desk follows the live turn and stamps only a reply that delivered something', async ({ page, instance, request }, info) => {
  await openChat(page);
  const marker = uniqueToken();
  const prompt = `Desk note ${marker}`;
  const answer = `Desk result ${marker}`;
  const key = await sendDeliveringTurn(page, request, instance, prompt, answer);
  const note = page.locator('.desk-user-note').filter({ hasText: prompt });
  const live = page.locator('.streaming-message');
  const stamp = page.getByTestId('desk-turn-stamp');
  await expect(note).toBeVisible({ timeout: 4000 });
  await expect(live.locator('[data-desk-expression="thinking"]')).toBeVisible();
  await expect(stamp).toHaveCount(0);
  instance.model.release(key);
  await expectReply(page, answer);
  const reply = page.locator('.message-row.assistant').filter({ hasText: answer });
  // The turn's information sits under its body: the stamp and the time share one row there.
  await expect(reply.getByTestId('desk-turn-stamp')).toHaveText('Done');
  await expect(reply.locator('.turn-foot time')).toBeVisible();
  await expect(reply.locator('.turn-head .desk-turn-stamp')).toHaveCount(0);
  await expect(stamp).toHaveClass(/desk-turn-stamp--arrived/);
  await expect(stamp).toHaveCSS('animation-name', 'none');
  await expect(reply.locator('[data-desk-expression="task-finisher"]')).toBeVisible();
  // The warm-up turn only answered; it is not stamped and, having run nothing, has no head row.
  const plain = page.locator('.message-row.assistant').filter({ hasText: 'READY:' });
  await expect(plain.getByTestId('desk-turn-stamp')).toHaveCount(0);
  await expect(plain.locator('.turn-head')).toHaveCount(0);

  for (const [family, appearance] of [['macos', 'light'], ['macos', 'dark'], ['feishu', 'dark'], ['brutalism', 'light'], ['terminal', 'dark'], ['win98', 'light']]) {
    await page.evaluate(([family, appearance]) => {
      localStorage.setItem('molibot-desktop-theme-family', family);
      localStorage.setItem('molibot-desktop-appearance', appearance);
    }, [family, appearance]);
    await page.setViewportSize({ width: family === 'macos' ? 1120 : 390, height: 820 });
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme-family', family);
    await expect(note).toBeVisible();
    await expect(stamp).toHaveCount(1);
    await expect(stamp).not.toHaveClass(/desk-turn-stamp--arrived/);
    const colors = await note.evaluate(node => {
      const expected = document.createElement('div');
      expected.style.backgroundColor = 'var(--bubble-mine-bg)';
      node.append(expected);
      const background = getComputedStyle(expected).backgroundColor;
      expected.remove();
      const list = node.closest('.messages')!;
      return { actual: getComputedStyle(node).backgroundColor, background, fits: list.scrollWidth <= list.clientWidth + 1 };
    });
    // The note is the theme's own sent-message surface: no family paints it a tint of its own.
    expect(colors.actual).toBe(colors.background);
    expect(colors.fits).toBe(true);
    if (family === 'macos' || family === 'brutalism') {
      await page.screenshot({ path: info.outputPath(`desk-${family}-${appearance}.png`) });
    }
  }

  const imported = hydrateImportedTheme(toStoredImportedTheme(JSON.stringify({
    name: 'Desk Test', type: 'dark', colors: {
      'editor.background': '#201a26', 'editor.foreground': '#f5ecff',
      'editorWidget.background': '#312641', 'input.background': '#251d2c'
    }
  }), { idSuffix: 'desk-test' }))!;
  await page.addStyleTag({ content: importedThemeCss(imported) });
  await page.evaluate(id => {
    document.documentElement.dataset.themeFamily = `imported-${id}`;
    document.documentElement.dataset.resolvedAppearance = 'dark';
    delete document.documentElement.dataset.themeRecipe;
  }, imported.id);
  await expect(stamp).toBeVisible();
  const importedNote = await note.evaluate(node => {
    const plainBubble = document.createElement('div');
    plainBubble.style.backgroundColor = 'var(--bubble-mine-bg)';
    node.append(plainBubble);
    const result = [getComputedStyle(node).backgroundColor, getComputedStyle(plainBubble).backgroundColor];
    plainBubble.remove();
    return result;
  });
  expect(importedNote[0]).toBe(importedNote[1]);
});

test('a stopped Agent turn keeps its process and has no completion stamp', async ({ page, instance }) => {
  await openChat(page);
  const marker = uniqueToken();
  replyTo(instance.model, marker, { type: 'thinking', thinking: 'An in-progress thought', text: 'Unsent result', key: marker });
  await sendText(page, marker);
  await expect(page.locator('.streaming-message [data-desk-expression="thinking"]')).toBeVisible({ timeout: 4000 });
  await expect(page.locator('.streaming-message .turn-process')).toBeVisible();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.locator('.streaming-message')).toHaveCount(0);
  await expect(page.locator('.message-row.assistant [data-desk-expression="serious"]')).toBeVisible();
  await expect(page.getByTestId('desk-turn-stamp')).toHaveCount(0);
});

test('a custom avatar keeps its own identity during a desk turn', async ({ page, instance, request }) => {
  const endpoint = `${instance.frontend}/molibot-api/api/desktop/agents`;
  const current = await request.get(endpoint);
  expect(current.ok()).toBe(true);
  const { summary } = await current.json();
  const momo = summary.items.find((agent: { id: string }) => agent.id === summary.defaultAgentId);
  const avatar = '/agent-avatars/pattern-1.svg';
  const updated = await request.put(endpoint, { data: { ...momo, avatar } });
  expect(updated.ok()).toBe(true);

  try {
    await openChat(page);
    const prompt = `Custom desk ${uniqueToken()}`;
    const answer = 'Custom avatar finished';
    const key = await sendDeliveringTurn(page, request, instance, prompt, answer);
    const live = page.locator('.streaming-message');
    const liveAvatar = live.locator('.desk-agent-avatar img[data-avatar-image]');
    await expect(liveAvatar).toHaveAttribute('src', avatar);
    await expect(liveAvatar).toBeVisible();
    await expect(live.locator('[data-desk-expression]')).toHaveCount(0);
    instance.model.release(key);
    await expectReply(page, answer);

    const reply = page.locator('.message-row.assistant').filter({ hasText: answer });
    await expect(reply.locator('.desk-agent-avatar img[data-avatar-image]')).toHaveAttribute('src', avatar);
    await expect(reply.getByTestId('desk-turn-stamp')).toBeVisible();
  } finally {
    expect((await request.put(endpoint, { data: { ...momo, avatar: momo.avatar ?? '' } })).ok()).toBe(true);
  }
});
