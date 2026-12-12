import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { test, expect } from './support/fixtures';
import { openChat } from './support/actions';

/**
 * A watched event reaches the conversation as a user message wrapped in a
 * scheduler envelope. The transcript must show a structured trigger card, not
 * a chat bubble full of `[EVENT:…]` runtime bookkeeping.
 */
test('a scheduled trigger renders as a card instead of an event-prompt bubble @chat', async ({ page, instance }, testInfo) => {
  const key = randomUUID().slice(0, 8);
  const title = `Scheduled trigger ${key}`;
  const sessionId = `event-trigger-${key}`;
  const directory = join(instance.dataDir, 'sessions', 'ui-second', 'contexts');
  await mkdir(directory, { recursive: true });
  const timestamp = new Date().toISOString();
  await writeFile(join(directory, `${sessionId}.jsonl`), [
    { type: 'session', version: 1, id: sessionId, timestamp },
    {
      type: 'message', id: 'u1', parentId: null, timestamp,
      message: { role: 'user', content: [{ type: 'text', text: `Kickoff ${key}` }] }
    },
    {
      type: 'message', id: 'u2', parentId: 'u1', timestamp,
      message: {
        role: 'user',
        content: [{
          type: 'text',
          text: `[EVENT:task-${key}.json:one-shot:2026-12-12T06:20:30.000Z] Draft the weekly report; keep it short`
        }]
      }
    },
    {
      type: 'message', id: 'a1', parentId: 'u2', timestamp,
      message: { role: 'assistant', content: [{ type: 'text', text: `REPLY:${key}` }] }
    }
  ].map(item => JSON.stringify(item)).join('\n') + '\n');
  await writeFile(join(directory, `${sessionId}.meta.json`), JSON.stringify({
    agentId: 'ui-second',
    source: { channel: 'feishu', botId: 'event-trigger-bot', chatId: 'event-trigger-chat', sessionId },
    display: { title, createdAt: timestamp, updatedAt: timestamp, hasMessages: true, eventPrompt: false }
  }));

  await openChat(page);
  await page.getByRole('button', { name: 'UI Second', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await expect(page.getByText(`REPLY:${key}`, { exact: true })).toBeVisible();

  const card = page.getByTestId('transcript-event');
  await expect(card).toHaveClass(/a2ui-surface/);
  await expect(card).toContainText('One-shot task');
  await expect(card).not.toContainText('Scheduled task');
  await expect(card).toContainText('Draft the weekly report');
  await expect(card).toContainText('keep it short');
  await expect(page.locator('.messages')).not.toContainText('[EVENT:');
  await expect(page.locator('.messages')).not.toContainText(`task-${key}.json`);
  await expect(page.locator('.message-row.event-trigger .user-message-content')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('chat-event-trigger.png') });
});
