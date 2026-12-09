import { readFile } from 'node:fs/promises';
import { test, expect } from './support/fixtures';
import { isInsideDir } from './support/guard';
import { composer, transcript, openChat, sendText, expectReply, replyTo, uniqueToken } from './support/actions';
import { modelRequestMatchers } from './support/model-service';

const testImage = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=', 'base64');

test('cold start shows the first-launch dialog and can be dismissed @chat @smoke', async ({ page }) => {
  // Undo the fixture's first-launch skip so the real dialog is exercised.
  await page.addInitScript(() => localStorage.removeItem('molibot-desktop-first-launch-seen'));
  await page.goto('/');
  const dismiss = page.getByRole('button', { name: "Don't show again", exact: true });
  await expect(dismiss).toBeVisible();
  for (let attempt = 0; attempt < 3 && (await page.locator('.onboarding-overlay').count()) > 0; attempt += 1) {
    await dismiss.click().catch(() => undefined);
  }
  await expect(page.locator('.onboarding-overlay')).toHaveCount(0);
  await expect(composer(page)).toBeEnabled();
  await page.getByRole('button', { name: 'Momo', exact: true }).click();
  await expect(composer(page)).toBeEnabled();
});

test('cold start sends once and supports a second turn @chat @smoke', async ({ page, instance }) => {
  await openChat(page);
  const first = uniqueToken();
  const firstScript = replyTo(instance.model, `first ${first}`, { type: 'text', text: `REPLY:${first}` });
  await sendText(page, `first ${first}`);
  await expectReply(page, `REPLY:${first}`);
  expect(instance.model.matched(firstScript.name)).toHaveLength(1);

  const second = uniqueToken();
  replyTo(instance.model, `second ${second}`, { type: 'text', text: `REPLY:${second}` });
  await sendText(page, `second ${second}`);
  await expectReply(page, `REPLY:${second}`);
  await expect(transcript(page).getByText(`REPLY:${first}`, { exact: true })).toBeVisible();
});

test('long answers keep the outline collapsed until opened @chat', async ({ page, instance }) => {
  await openChat(page);
  const prompt = `outline ${uniqueToken()}`;
  const paragraph = 'This paragraph explains the report in more detail. '.repeat(9).trim();
  const answer = [
    '# Report overview', paragraph,
    '```md\n## Example inside code\n```',
    '#### Supporting note', paragraph,
    '## Findings', paragraph,
    '## Evidence', paragraph,
    '## Next steps', paragraph,
  ].join('\n\n');
  replyTo(instance.model, prompt, { type: 'text', text: answer });
  await sendText(page, prompt);

  const outline = page.locator('.answer-outline');
  await expect(outline).toHaveCount(1);
  const summary = outline.locator('summary');
  const nextSteps = outline.getByRole('button', { name: 'Next steps', exact: true });
  await expect(nextSteps).toBeHidden();
  await expect(summary).toHaveText('In this answer');
  await summary.focus();
  await summary.press('Enter');
  await expect(outline.getByRole('button')).toHaveText(['Report overview', 'Findings', 'Evidence', 'Next steps']);
  await summary.click();
  await expect(nextSteps).toBeHidden();
  await summary.click();
  await nextSteps.click();
  const target = transcript(page).getByRole('heading', { name: 'Next steps', exact: true });
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();

  const shortPrompt = `short ${uniqueToken()}`;
  replyTo(instance.model, shortPrompt, { type: 'text', text: 'Short reply without sections.' });
  await sendText(page, shortPrompt);
  await expectReply(page, 'Short reply without sections.');
  await expect(outline).toHaveCount(1);

  await page.getByRole('button', { name: 'Momo', exact: true }).click();
  const recent = page.getByRole('region', { name: 'Recent conversations' });
  await expect(outline).toHaveCount(0);
  await recent.getByText(prompt, { exact: true }).click();
  await expect(summary).toBeVisible();
  await expect(nextSteps).toBeHidden();

  await page.goto('about:blank');
  await instance.restartService();
  await page.goto(instance.frontend);
  await expect(summary).toBeVisible();
  await expect(nextSteps).toBeHidden();
});

test('empty input cannot send; Shift+Enter inserts a newline @chat', async ({ page, instance }) => {
  const base = instance.model.mark();
  await openChat(page);
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  const text = `draft ${uniqueToken()}`;
  await composer(page).fill(text);
  await composer(page).press('Shift+Enter');
  await composer(page).press('a');
  await expect(composer(page)).toHaveValue(`${text}\na`);
  expect(instance.model.since(base)).toHaveLength(0);
  const marker = uniqueToken();
  replyTo(instance.model, `${text}\na`, { type: 'text', text: `REPLY:${marker}` });
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expectReply(page, `REPLY:${marker}`);
});

test('composition Enter does not submit unfinished input @chat', async ({ page, instance }) => {
  const base = instance.model.mark();
  await openChat(page);
  const text = `composing ${uniqueToken()}`;
  await composer(page).fill(text);
  await composer(page).dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true });
  await expect(composer(page)).toHaveValue(text);
  expect(instance.model.since(base)).toHaveLength(0);
  const marker = uniqueToken();
  replyTo(instance.model, text, { type: 'text', text: `REPLY:${marker}` });
  await composer(page).press('Enter');
  await expectReply(page, `REPLY:${marker}`);
});

test('long clipboard text becomes a reversible text attachment @chat', async ({ page, instance }) => {
  await openChat(page);
  const paste = (text: string) => composer(page).evaluate((input, text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    return input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
  expect(await paste('Short clipboard text')).toBe(true);
  expect(await paste(Array(40).fill('Log line').join('\n'))).toBe(false);
  await page.getByRole('button', { name: 'Remove file: pasted-text.txt' }).click();
  const prompt = `Read the attached text ${uniqueToken()}`;
  const longText = `原文\n${'0123456789 '.repeat(400)}\n末尾  `;
  await composer(page).fill(prompt);
  expect(await paste(longText)).toBe(false);
  await expect(composer(page)).toHaveValue(prompt);
  await page.getByRole('button', { name: 'UI Second', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Remove file: pasted-text.txt' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Momo', exact: true }).click();
  await expect(composer(page)).toHaveValue(prompt);
  await page.getByRole('button', { name: 'Move text into message', exact: true }).click();
  await expect(composer(page)).toHaveValue(`${prompt}\n\n${longText}`);
  await composer(page).fill(prompt);
  await paste(longText);

  const answer = `Attachment received ${uniqueToken()}`;
  const script = replyTo(instance.model, prompt, { type: 'text', text: answer });
  await composer(page).press('Enter');
  await expectReply(page, answer);
  const { lastUserText } = modelRequestMatchers(instance.model.matched(script.name)[0]);
  const attachment = /<channel_attachments>\n([^\n]+pasted-text\.txt)\n<\/channel_attachments>/.exec(lastUserText)?.[1];
  if (!attachment || !isInsideDir(instance.dataDir, attachment)) throw new Error('Expected a text attachment in the isolated workspace');
  expect(await readFile(attachment, 'utf8')).toBe(longText);
  expect(lastUserText).not.toContain(longText);

  const attachmentOnlyAnswer = `Pasted text read ${uniqueToken()}`;
  const attachmentOnlyScript = replyTo(instance.model, 'Please read the text I attached and respond.', {
    type: 'text', text: attachmentOnlyAnswer
  });
  expect(await paste(longText)).toBe(false);
  await expect(composer(page)).toHaveValue('');
  await composer(page).press('Enter');
  await expectReply(page, attachmentOnlyAnswer);
  expect(modelRequestMatchers(instance.model.matched(attachmentOnlyScript.name)[0]).lastUserText).toContain('pasted-text.txt');
});

test('uploaded images display in the draft and sent turn before the model replies @chat', async ({ page, instance }) => {
  await openChat(page);
  await page.locator('input[type=file]').filter({ visible: false }).first().setInputFiles([
    { name: 'first.png', mimeType: 'image/png', buffer: testImage },
    { name: 'second.png', mimeType: 'application/octet-stream', buffer: testImage }
  ]);
  const draft = page.locator('.pending-files');
  const isDecoded = (image: Element) => (image as HTMLImageElement).naturalWidth > 0;
  await expect.poll(() => draft.locator('img').evaluateAll(images => images.map(image => (image as HTMLImageElement).naturalWidth)), { timeout: 5_000 }).toEqual([1, 1]);
  const marker = uniqueToken();
  const prompt = `Two images ${marker}`;
  const answer = `Images received ${marker}`;
  replyTo(instance.model, prompt, { type: 'thinking', thinking: 'Inspecting the files', text: answer, key: marker });
  await sendText(page, prompt);
  const turn = transcript(page).filter({ hasText: prompt });
  const first = turn.getByRole('img', { name: 'first.png', exact: true });
  const second = turn.getByRole('img', { name: 'second.png', exact: true });
  await expect(first).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => first.evaluate(isDecoded)).toBe(true);
  await expect.poll(() => second.evaluate(isDecoded)).toBe(true);
  await expect(page.getByText(answer, { exact: true })).toHaveCount(0);
  instance.model.release(marker);
  await expectReply(page, answer);
  await expect(first).toHaveAttribute('src', /^https?:/);
  await expect.poll(() => first.evaluate(isDecoded)).toBe(true);
  await expect.poll(() => second.evaluate(isDecoded)).toBe(true);
  await page.goto('about:blank');
  await instance.restartService();
  await page.goto(instance.frontend);
  await expect.poll(() => first.evaluate(isDecoded)).toBe(true);
});

test('a rejected first image upload restores the draft for retry @chat', async ({ page, instance }) => {
  await openChat(page);
  await page.locator('input[type=file]').filter({ visible: false }).first().setInputFiles({
    name: 'retry.png', mimeType: 'image/png', buffer: testImage
  });
  const prompt = `Retry the image ${uniqueToken()}`;
  await page.route('**/molibot-api/api/stream', route => route.fulfill({
    status: 413, json: { error: 'Upload rejected for this attempt' }
  }), { times: 1 });
  await sendText(page, prompt);
  await expect(page.getByRole('alert')).toContainText('Upload rejected for this attempt');
  await expect(transcript(page).filter({ hasText: prompt })).toHaveCount(0);
  await expect(composer(page)).toHaveValue(prompt);
  await expect(page.getByRole('button', { name: 'Remove file: retry.png' })).toBeVisible();

  const answer = `Retried ${uniqueToken()}`;
  replyTo(instance.model, prompt, { type: 'text', text: answer });
  await composer(page).press('Enter');
  await expectReply(page, answer);
  await expect(transcript(page).getByRole('img', { name: 'retry.png', exact: true })).toBeVisible();
});

test('draft attachments preview locally and show the connected upload limit @chat', async ({ page }) => {
  await openChat(page);
  const input = page.locator('input[type=file]').filter({ visible: false }).first();
  await input.setInputFiles({ name: 'reference.png', mimeType: 'image/png', buffer: testImage });
  const status = page.getByRole('status').filter({ hasText: 'Attachments:' });
  await expect(status).toContainText('12 MB per upload');
  await expect(status).toContainText(`Attachments: ${testImage.length} B`);

  const imageTrigger = page.getByRole('button', { name: 'Preview: reference.png', exact: true });
  await imageTrigger.click();
  const imageDialog = page.getByRole('dialog', { name: 'reference.png' });
  const image = imageDialog.getByRole('img', { name: 'reference.png' });
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(1);
  await page.keyboard.press('Escape');
  await expect(imageDialog).toHaveCount(0);
  await expect(imageTrigger).toBeFocused();

  await input.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('<draft>原文</draft>\nNext line') });
  await page.getByRole('button', { name: 'Preview: notes.txt', exact: true }).click();
  const textDialog = page.getByRole('dialog', { name: 'notes.txt' });
  await expect(textDialog).toContainText('<draft>原文</draft>');
  await textDialog.getByRole('button', { name: 'Close preview' }).click();
  await expect(textDialog).toHaveCount(0);

  await input.setInputFiles({ name: 'large.txt', mimeType: 'text/plain', buffer: Buffer.concat([
    Buffer.alloc(256 * 1024, 'log line\n'), Buffer.from('Tail outside preview')
  ]) });
  await page.getByRole('button', { name: 'Preview: large.txt', exact: true }).click();
  const largeTextDialog = page.getByRole('dialog', { name: 'large.txt' });
  await expect(largeTextDialog).toContainText('Showing the first 256 KB');
  await expect(largeTextDialog).not.toContainText('Tail outside preview');
  await largeTextDialog.getByRole('button', { name: 'Close preview' }).click();

  await input.setInputFiles({ name: 'large.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(12 * 1024 ** 2) });
  await expect(status).toContainText('Attachments meet or exceed the 12 MB upload limit');
  await page.getByRole('button', { name: 'Remove file: large.bin', exact: true }).click();
  await expect(status).toContainText('12 MB per upload');
});

test('expanded composer keeps the draft, selection, and message controls @chat', async ({ page }) => {
  await openChat(page);
  const input = composer(page);
  const expand = page.getByRole('button', { name: 'Expand composer', exact: true });
  await input.fill('Short draft');
  await expect(expand).toHaveCount(0);

  const draft = Array.from({ length: 32 }, (_, index) => `Draft line ${index + 1}`).join('\n');
  await input.fill(draft);
  await input.evaluate((node: HTMLTextAreaElement) => {
    node.dataset.expansionTest = 'original';
    node.setSelectionRange(4, 10, 'forward');
  });
  await expect(expand).toBeVisible();
  const compactHeight = (await input.boundingBox())!.height;
  await expand.click();
  await expect.poll(async () => (await input.boundingBox())!.height).toBeGreaterThan(compactHeight + 50);
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute('data-expansion-test', 'original');
  await expect(input).toHaveValue(draft);
  await expect.poll(() => input.evaluate((node: HTMLTextAreaElement) => [node.selectionStart, node.selectionEnd])).toEqual([4, 10]);
  await expect(page.getByRole('button', { name: 'Add files', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Collapse composer', exact: true }).click();
  await expect.poll(async () => (await input.boundingBox())!.height).toBe(compactHeight);
  await expect(input).toHaveValue(draft);

  await expand.click();
  await page.getByRole('button', { name: 'UI Second', exact: true }).click();
  await expect(input).toHaveValue('');
  await page.getByRole('button', { name: 'Momo', exact: true }).click();
  await expect(input).toHaveValue(draft);
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
});

test('thinking stays in the collapsed process and the final answer survives restart @chat', async ({ page, instance }, testInfo) => {
  await openChat(page);
  const marker = uniqueToken();
  const thinking = `Inspect the evidence ${marker}. Check the result ${marker}.`;
  const answer = `ANSWER:${marker} The evidence is ready.`;
  const script = replyTo(instance.model, `think ${marker}`, { type: 'thinking', thinking, text: answer, key: marker });
  await sendText(page, `think ${marker}`);
  const process = page.locator('.streaming-message .turn-process');
  await expect(process).toHaveCount(1);
  await expect(process).not.toHaveAttribute('open');
  await expect(page.getByText(thinking, { exact: true })).toHaveCount(0);
  await process.locator('summary').first().click();
  await expect(process.getByRole('listitem').filter({ hasText: thinking })).toHaveText(thinking);
  instance.model.release(marker);
  await expectReply(page, answer);
  const historyProcess = page.locator('article').filter({ hasText: answer }).last().locator('.turn-process');
  await expect(historyProcess).not.toHaveAttribute('open');
  await historyProcess.locator('summary').first().click();
  await expect(historyProcess.getByRole('listitem').filter({ hasText: thinking })).toHaveText(thinking);
  expect(instance.model.matched(script.name)).toHaveLength(1);
  await page.goto('about:blank');
  await instance.restartService();
  await page.goto(instance.frontend);
  await expectReply(page, answer);
  await expect(historyProcess).not.toHaveAttribute('open');
  await historyProcess.locator('summary').first().click();
  await expect(historyProcess.getByRole('listitem').filter({ hasText: thinking })).toHaveText(thinking);
  await page.addInitScript(() => {
    localStorage.setItem('molibot-desktop-locale', 'zh-CN');
    localStorage.setItem('molibot-desktop-appearance', 'dark');
  });
  await page.setViewportSize({ width: 600, height: 760 });
  await page.reload();
  await expectReply(page, answer);
  await expect(historyProcess.locator('summary').first()).toContainText('查看过程');
  await expect(historyProcess).not.toHaveAttribute('open');
  await historyProcess.locator('summary').first().click();
  await expect(historyProcess.getByRole('listitem').filter({ hasText: thinking })).toHaveText(thinking);
  await page.screenshot({ path: testInfo.outputPath('thinking-history-dark-narrow.png') });
});

test('stopping during thinking retains a collapsed process without inventing an answer @chat', async ({ page, instance }) => {
  await openChat(page);
  const marker = uniqueToken();
  const thinking = `Check cancellation ${marker}. Preserve partial reasoning ${marker}.`;
  replyTo(instance.model, marker, { type: 'thinking', thinking, text: 'Unsent answer', key: marker });
  await sendText(page, marker);
  const process = page.locator('.turn-process').last();
  await expect(process).not.toHaveAttribute('open');
  await process.locator('summary').first().click();
  await expect(process.getByRole('listitem').filter({ hasText: thinking })).toHaveText(thinking);
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);
  await expect(process).not.toHaveAttribute('open');
  await process.locator('summary').first().click();
  await expect(process.getByRole('listitem').filter({ hasText: thinking })).toHaveText(thinking);
  await expect(page.getByText('Unsent answer', { exact: true })).toHaveCount(0);
});

test('provisional text stays in the process until the committed answer arrives @chat', async ({ page, instance }) => {
  await openChat(page);
  const user = `stream ${uniqueToken()}`;
  const marker = uniqueToken();
  const full = `CHUNK-A ${marker} CHUNK-B ${marker} CHUNK-C ${marker}`;
  replyTo(instance.model, user, { type: 'hold', text: full, key: marker });
  await sendText(page, user);
  const process = page.locator('.streaming-message .turn-process');
  await expect(process).toHaveCount(1);
  await expect(process).not.toHaveAttribute('open');
  await expect(page.getByText(full, { exact: true })).toHaveCount(0);
  await process.locator('summary').first().click();
  await expect(process.getByText(full, { exact: true })).toBeVisible();
  instance.model.release(marker);
  await expectReply(page, full);
  await expect(page.locator('.turn-process')).toHaveCount(0);
});

test('editable Web sessions omit refresh and settled turns stay silent @chat', async ({ page, instance }) => {
  await openChat(page);
  const refresh = page.getByRole('button', { name: 'Refresh conversations', exact: true });
  // Agent home never shows the refresh control; the conversation lists don't either.
  await expect(refresh).toHaveCount(0);
  const settled = uniqueToken();
  replyTo(instance.model, `quiet ${settled}`, { type: 'text', text: `REPLY:${settled}` });
  await sendText(page, `quiet ${settled}`);
  await expectReply(page, `REPLY:${settled}`);
  await expect(refresh).toHaveCount(0);
  await expect(page.locator(".chat-session-head-agent")).toHaveText("Momo");
  await expect(page.getByRole("button", { name: "Statistics", exact: true })).toBeVisible();
  await expect(page.locator('.conversation-system-status')).toHaveCount(0);

  const failing = uniqueToken();
  replyTo(instance.model, `fail ${failing}`, { type: 'error', status: 500, message: `boom ${failing}` });
  await sendText(page, `fail ${failing}`);
  await expect(transcript(page).filter({ hasText: `boom ${failing}` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);
  // Failed turns surface the one status divider; success never does.
  await expect(page.locator('.conversation-system-status')).toHaveCount(1);
  await expect(page.locator('.conversation-system-status')).toContainText('Run failed');
});

test('Stop during generation permits another turn @chat @smoke', async ({ page, instance }) => {
  await openChat(page);
  const holding = uniqueToken();
  replyTo(instance.model, `hold ${holding}`, { type: 'hold', text: `WAITING:${holding}`, key: holding, tail: `\n\nREPLY:${holding}`, delayMs: 250 });
  await sendText(page, `hold ${holding}`);
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);

  const next = uniqueToken();
  replyTo(instance.model, `after ${next}`, { type: 'text', text: `REPLY:${next}` });
  await sendText(page, `after ${next}`);
  await expectReply(page, `REPLY:${next}`);
});

test('busy follow-up can be queued and removed without execution @chat', async ({ page, instance }) => {
  await openChat(page);
  const holding = uniqueToken();
  replyTo(instance.model, `queued-turn ${holding}`, { type: 'hold', text: `WAITING:${holding}`, key: holding, tail: `\n\nREPLY:${holding}`, delayMs: 250 });
  await sendText(page, `queued-turn ${holding}`);
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();

  const queuedText = `queued-followup ${uniqueToken()}`;
  await sendText(page, queuedText);
  const row = page.locator('.queued-message-row').filter({ hasText: queuedText });
  await expect(row).toBeVisible();
  await row.locator('.queued-remove').click();
  await row.locator('.queued-remove').click();
  await expect(row).toHaveCount(0);

  instance.model.release(holding);
  await expectReply(page, `REPLY:${holding}`);
  expect(instance.model.requests.filter(request => JSON.stringify(request.messages).includes(queuedText))).toHaveLength(0);
});

test('Agent draft switching preserves independent input @navigation @chat', async ({ page }) => {
  await openChat(page);
  await composer(page).fill('Momo unsent draft');
  await page.getByRole('button', { name: 'UI Second', exact: true }).click();
  await expect(composer(page)).toHaveValue('');
  await composer(page).fill('Second unsent draft');
  await page.getByRole('button', { name: 'Momo', exact: true }).click();
  await expect(composer(page)).toHaveValue('Momo unsent draft');
  await page.getByRole('button', { name: 'UI Second', exact: true }).click();
  await expect(composer(page)).toHaveValue('Second unsent draft');
});

test('service restart preserves selected conversation and saved transcript @recovery @chat', async ({ page, instance }) => {
  await openChat(page);
  const marker = uniqueToken();
  replyTo(instance.model, `persist ${marker}`, { type: 'text', text: `REPLY:${marker}` });
  await sendText(page, `persist ${marker}`);
  await expectReply(page, `REPLY:${marker}`);

  await instance.stopService();
  await instance.startService();
  await page.reload();
  await expectReply(page, `REPLY:${marker}`);

  const next = uniqueToken();
  replyTo(instance.model, `after-restart ${next}`, { type: 'text', text: `REPLY:${next}` });
  await sendText(page, `after-restart ${next}`);
  await expectReply(page, `REPLY:${next}`);
});

const failureScenarios = [
  { name: 'rate limit 429', reply: { type: 'error', status: 429, message: 'rate limited' } as const, needle: 'rate limited' },
  { name: 'server error 500', reply: { type: 'error', status: 500, message: 'boom' } as const, needle: 'boom' },
  { name: 'dropped connection', reply: { type: 'markerThenDrop', kind: 'disconnect', text: 'PARTIAL' } as const, needle: 'PARTIAL' }
];

for (const scenario of failureScenarios) {
  test(`request failure (${scenario.name}) surfaces an error and permits a retry @chat @failure`, async ({ page, instance }) => {
    await openChat(page);
    const failing = uniqueToken();
    const script = replyTo(instance.model, `fail ${failing}`, scenario.reply);
    await sendText(page, `fail ${failing}`);
    // The turn settles as a failed assistant entry: it carries the stop reason
    // and the "Error" state, and Stop is released.
    await expect(transcript(page).filter({ hasText: scenario.needle })).toBeVisible();
    await expect(transcript(page).filter({ hasText: 'Error' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);
    // A failing provider may be retried by the adapter; the guard here is that
    // the turn settled and a fresh send still works, not the retry count.
    expect(instance.model.matched(script.name).length).toBeGreaterThanOrEqual(1);

    const retry = uniqueToken();
    replyTo(instance.model, `retry ${retry}`, { type: 'text', text: `REPLY:${retry}` });
    await sendText(page, `retry ${retry}`);
    await expectReply(page, `REPLY:${retry}`);
  });
}

test('a background reply stays with its originating conversation @navigation @chat', async ({ page, instance }) => {
  await openChat(page);
  const holding = uniqueToken();
  replyTo(instance.model, `background ${holding}`, { type: 'hold', text: `WAITING:${holding}`, key: holding, tail: `\n\nREPLY:${holding}`, delayMs: 250 });
  await sendText(page, `background ${holding}`);
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();

  // The other Agent's view must not show the running conversation's content.
  await page.getByRole('button', { name: 'UI Second', exact: true }).click();
  await expect(transcript(page)).toHaveCount(0);

  instance.model.release(holding);
  await page.getByRole('button', { name: 'Momo', exact: true }).click();
  const row = page.locator('.agent-history-row').filter({ hasText: `background ${holding}` });
  if (await row.count()) await row.first().click();
  await expectReply(page, `REPLY:${holding}`);
});

const stopButton = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'Stop', exact: true });

test('a rapid double submit does not duplicate the message @chat @input', async ({ page, instance }) => {
  await openChat(page);
  const marker = uniqueToken();
  const text = `double ${marker}`;
  const script = replyTo(instance.model, text, { type: 'text', text: `REPLY:${marker}` });
  await composer(page).fill(text);
  // Two clicks in one task: the app must not submit the same message twice.
  await page.getByRole('button', { name: 'Send', exact: true }).evaluate(button => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  await expectReply(page, `REPLY:${marker}`);
  expect(instance.model.matched(script.name)).toHaveLength(1);
});

test('queued follow-ups run in order after the running turn @chat @queue', async ({ page, instance }) => {
  await openChat(page);
  const holding = uniqueToken();
  replyTo(instance.model, `order-hold ${holding}`, { type: 'hold', text: `WAITING:${holding}`, key: holding, tail: `\n\nREPLY:${holding}`, delayMs: 200 });
  await sendText(page, `order-hold ${holding}`);
  await expect(stopButton(page)).toBeVisible();

  const first = uniqueToken();
  const second = uniqueToken();
  const firstScript = replyTo(instance.model, `order-a ${first}`, { type: 'text', text: `REPLY:${first}` });
  const secondScript = replyTo(instance.model, `order-b ${second}`, { type: 'text', text: `REPLY:${second}` });
  await sendText(page, `order-a ${first}`);
  await sendText(page, `order-b ${second}`);
  await expect(page.locator('.queued-message-row')).toHaveCount(2);

  instance.model.release(holding);
  await expect(transcript(page).getByText(`REPLY:${first}`, { exact: true })).toBeVisible();
  await expect(transcript(page).getByText(`REPLY:${second}`, { exact: true })).toBeVisible();
  expect(instance.model.matched(firstScript.name)[0].index).toBeLessThan(instance.model.matched(secondScript.name)[0].index);
});

test('clearing the queue prevents every queued message from running @chat @queue', async ({ page, instance }) => {
  await openChat(page);
  const holding = uniqueToken();
  replyTo(instance.model, `clear-hold ${holding}`, { type: 'hold', text: `WAITING:${holding}`, key: holding, tail: `\n\nREPLY:${holding}`, delayMs: 200 });
  await sendText(page, `clear-hold ${holding}`);
  await expect(stopButton(page)).toBeVisible();

  const first = uniqueToken();
  const second = uniqueToken();
  await sendText(page, `clear-a ${first}`);
  await sendText(page, `clear-b ${second}`);
  const rows = page.locator('.queued-message-row');
  await expect(rows).toHaveCount(2);
  const row = (text: string) => rows.filter({ hasText: text });
  for (const text of [`clear-a ${first}`, `clear-b ${second}`]) {
    await row(text).locator('.queued-remove').click();
    await row(text).locator('.queued-remove').click();
  }
  await expect(rows).toHaveCount(0);

  instance.model.release(holding);
  await expectReply(page, `REPLY:${holding}`);
  const executed = instance.model.requests.filter(request => JSON.stringify(request.messages).includes(first));
  expect(executed).toHaveLength(0);
  expect(instance.model.requests.filter(request => JSON.stringify(request.messages).includes(second))).toHaveLength(0);
});

test('steering injects a queued message into the running turn @chat @queue', async ({ page, instance }) => {
  await openChat(page);
  const holding = uniqueToken();
  replyTo(instance.model, `steer-hold ${holding}`, { type: 'hold', text: `WAITING:${holding}`, key: holding, tail: `\n\nREPLY:${holding}`, delayMs: 200 });
  await sendText(page, `steer-hold ${holding}`);
  await expect(stopButton(page)).toBeVisible();

  const steerText = `steer-now ${uniqueToken()}`;
  const steered = replyTo(instance.model, steerText, { type: 'text', text: `STEERED:${holding}` });
  await sendText(page, steerText);
  const steering = page.waitForResponse(response => response.url().includes('/api/stream/steer') && response.request().method() === 'POST');
  await page.locator('.queued-message-row').filter({ hasText: steerText }).locator('.queued-steer').click();
  const delivered = await (await steering).json();
  expect(delivered.delivered).toBe(true);
  await expect(page.locator('.queued-message-row').filter({ hasText: steerText })).toHaveCount(0);

  instance.model.release(holding);
  // The steering text is delivered into the running turn and reaches the model.
  await expect(transcript(page).getByText(`STEERED:${holding}`, { exact: true })).toBeVisible();
  expect(instance.model.matched(steered.name).length).toBeGreaterThanOrEqual(1);
});

test('Stop while a tool runs permits another turn @chat @stop', async ({ page, instance }) => {
  await openChat(page);
  const marker = uniqueToken();
  replyTo(instance.model, `toolstop ${marker}`, { type: 'toolCalls', calls: [{ name: 'bash', args: { label: `sleep ${marker}`, command: 'sleep 20' } }] });
  await sendText(page, `toolstop ${marker}`);
  const card = page.getByTestId('decision-card');
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: /Just once|Allow once/ }).click();
  await expect(card).toHaveCount(0);
  // The approved command is now running; stopping must end the turn.
  await expect(stopButton(page)).toBeVisible();
  await stopButton(page).click();
  await expect(stopButton(page)).toHaveCount(0);

  const next = uniqueToken();
  replyTo(instance.model, `after-toolstop ${next}`, { type: 'text', text: `REPLY:${next}` });
  await sendText(page, `after-toolstop ${next}`);
  await expectReply(page, `REPLY:${next}`);
});

test('Stop while waiting for approval permits another turn @chat @stop', async ({ page, instance }) => {
  await openChat(page);
  const marker = uniqueToken();
  replyTo(instance.model, `stopapproval ${marker}`, { type: 'toolCalls', calls: [{ name: 'write', args: { label: `probe ${marker}`, path: `ui-probe-${marker}.txt`, content: 'never' } }] });
  await sendText(page, `stopapproval ${marker}`);
  await expect(page.getByTestId('decision-card')).toBeVisible();
  await expect(page.locator('[data-desk-expression="proactive-alert"]')).toBeVisible();
  await expect(page.getByTestId('desk-turn-stamp')).toHaveCount(0);
  await stopButton(page).click();
  await expect(stopButton(page)).toHaveCount(0);

  const next = uniqueToken();
  replyTo(instance.model, `after-stopapproval ${next}`, { type: 'text', text: `REPLY:${next}` });
  await sendText(page, `after-stopapproval ${next}`);
  await expectReply(page, `REPLY:${next}`);

  // The stopped turn's approval may legitimately remain answerable; decline it
  // so it cannot leak into a later test.
  const card = page.getByTestId('decision-card');
  if (await card.count()) await card.getByRole('button', { name: /Deny|Reject/ }).click();
});

test('an approval and a queued follow-up both advance @chat @approval @queue', async ({ page, instance }) => {
  await openChat(page);
  const marker = uniqueToken();
  instance.model.script({
    name: `tool:${marker}`,
    when: request => {
      const matchers = modelRequestMatchers(request);
      return request.tools.length > 0 && !matchers.afterToolResults && matchers.lastUserText.includes(marker);
    },
    reply: { type: 'toolCalls', calls: [{ name: 'write', args: { label: `probe ${marker}`, path: `ui-probe-${marker}.txt`, content: `approved:${marker}` } }] }
  });
  const follow = instance.model.script({
    name: `follow:${marker}`,
    when: request => {
      const matchers = modelRequestMatchers(request);
      return matchers.afterToolResults && matchers.lastUserText.includes(marker);
    },
    reply: { type: 'text', text: `FIRST_DONE:${marker}` }
  });
  await sendText(page, `queueapproval ${marker}`);
  await expect(page.getByTestId('decision-card')).toBeVisible();
  const queued = uniqueToken();
  const queuedScript = replyTo(instance.model, `queued-after ${queued}`, { type: 'text', text: `SECOND_DONE:${queued}` });
  await sendText(page, `queued-after ${queued}`);
  await expect(page.locator('.queued-message-row')).toHaveCount(1);

  await page.getByTestId('decision-card').getByRole('button', { name: /Just once|Allow once/ }).click();
  await expect(transcript(page).getByText(`FIRST_DONE:${marker}`, { exact: true })).toBeVisible();
  await expect(transcript(page).getByText(`SECOND_DONE:${queued}`, { exact: true })).toBeVisible();
  expect(instance.model.matched(follow.name).length).toBeGreaterThanOrEqual(1);
  expect(instance.model.matched(queuedScript.name)[0].index).toBeGreaterThan(instance.model.matched(follow.name)[0].index);
});

/** Capture each turn's stream POST body: it carries the conversation and profile the UI chose. */
function captureStreamTurns(page: import('@playwright/test').Page): Array<{ conversationId: string; profileId: string; message: string }> {
  const turns: Array<{ conversationId: string; profileId: string; message: string }> = [];
  page.on('request', (request) => {
    if (request.method() !== 'POST' || !request.url().endsWith('/api/stream')) return;
    try {
      turns.push(JSON.parse(request.postData() ?? '{}'));
    } catch {
      // A non-JSON body is not a chat turn.
    }
  });
  return turns;
}

/** Read a conversation back from the server's storage, not from the rendered DOM. */
async function readStoredSession(instance: { endpoint: string }, conversationId: string, profileId: string): Promise<string> {
  const url = `${instance.endpoint}/api/sessions/${encodeURIComponent(conversationId)}?profileId=${encodeURIComponent(profileId)}`;
  const response = await fetch(url);
  expect(response.ok, `session read-back failed: HTTP ${response.status}`).toBe(true);
  return JSON.stringify(await response.json());
}

test('each conversation persists its own messages (storage read-back) @navigation @chat', async ({ page, instance }) => {
  const turns = captureStreamTurns(page);
  await openChat(page);
  const momo = uniqueToken();
  replyTo(instance.model, `persist-momo ${momo}`, { type: 'text', text: `MOMO_REPLY:${momo}` });
  await sendText(page, `persist-momo ${momo}`);
  await expectReply(page, `MOMO_REPLY:${momo}`);

  await page.getByRole('button', { name: 'UI Second', exact: true }).click();
  await expect(composer(page)).toBeEnabled();
  const second = uniqueToken();
  replyTo(instance.model, `persist-second ${second}`, { type: 'text', text: `SECOND_REPLY:${second}` });
  await sendText(page, `persist-second ${second}`);
  await expectReply(page, `SECOND_REPLY:${second}`);

  const momoTurn = turns.find((turn) => turn.message === `persist-momo ${momo}`);
  const secondTurn = turns.find((turn) => turn.message === `persist-second ${second}`);
  expect(momoTurn).toBeTruthy();
  expect(secondTurn).toBeTruthy();
  expect(momoTurn!.conversationId).not.toBe(secondTurn!.conversationId);

  // Business state: each turn landed in its own conversation on disk.
  const momoStored = await readStoredSession(instance, momoTurn!.conversationId, momoTurn!.profileId);
  const secondStored = await readStoredSession(instance, secondTurn!.conversationId, secondTurn!.profileId);
  expect(momoStored).toContain(`MOMO_REPLY:${momo}`);
  expect(momoStored).not.toContain(`SECOND_REPLY:${second}`);
  expect(secondStored).toContain(`SECOND_REPLY:${second}`);
  expect(secondStored).not.toContain(`MOMO_REPLY:${momo}`);
});

test('a reply that finishes in the background persists to its originating conversation @navigation @chat', async ({ page, instance }) => {
  const turns = captureStreamTurns(page);
  await openChat(page);
  const holding = uniqueToken();
  replyTo(instance.model, `bg-persist ${holding}`, { type: 'hold', text: `WAITING:${holding}`, key: holding, tail: `\n\nBG_REPLY:${holding}`, delayMs: 100 });
  await sendText(page, `bg-persist ${holding}`);
  await expect(stopButton(page)).toBeVisible();

  // Leave the running conversation for another Agent before the reply is ready;
  // the in-flight content must not appear under the other Agent.
  await page.getByRole('button', { name: 'UI Second', exact: true }).click();
  await expect(transcript(page)).toHaveCount(0);

  instance.model.release(holding);
  const bgTurn = turns.find((turn) => turn.message === `bg-persist ${holding}`);
  expect(bgTurn).toBeTruthy();
  await expect.poll(async () => {
    const stored = await readStoredSession(instance, bgTurn!.conversationId, bgTurn!.profileId);
    return stored.includes(`BG_REPLY:${holding}`);
  }, { message: 'the background reply must land in its own conversation storage' }).toBe(true);

  // Back on the originating Agent the reply is attached to its conversation.
  await page.getByRole('button', { name: /^Momo/ }).click();
  const row = page.locator('.agent-history-row').filter({ hasText: `bg-persist ${holding}` });
  if (await row.count()) await row.first().click();
  await expectReply(page, `BG_REPLY:${holding}`);
});

test('refreshing mid-generation resumes the run without losing or duplicating the reply @recovery @chat', async ({ page, instance }) => {
  // Reloading mid-stream deliberately cancels the in-flight fetches; WebKit
  // reports the cancellations as page errors. They are the price of the
  // navigation under test, not a product failure.
  test.info().annotations.push({ type: 'expected-page-error', description: 'due to access control checks' });
  test.info().annotations.push({ type: 'expected-page-error', description: 'Unhandled Promise Rejection: TypeError: Load failed' });
  await openChat(page);
  const holding = uniqueToken();
  const script = replyTo(instance.model, `refresh ${holding}`, { type: 'hold', text: `WAITING:${holding}`, key: holding, tail: `\n\nREPLY:${holding}`, delayMs: 100 });
  await sendText(page, `refresh ${holding}`);
  await expect(stopButton(page)).toBeVisible();

  // Refresh while the turn is generating. The server keeps the run (it is no
  // longer tied to this request); the Desktop reattaches instead of aborting.
  await page.reload();
  await expect(stopButton(page)).toBeVisible({ timeout: 20_000 });

  instance.model.release(holding);
  // The reply lands exactly once, with no message re-sent to the model.
  await expectReply(page, `REPLY:${holding}`);
  await expect(transcript(page).getByText(`REPLY:${holding}`, { exact: true })).toHaveCount(1);
  expect(instance.model.matched(script.name)).toHaveLength(1);
});

test('a runner discovered on send restores the composer and queues the message @recovery @chat @queue', async ({ page, instance }) => {
  test.info().annotations.push({ type: 'expected-page-error', description: 'due to access control checks' });
  test.info().annotations.push({ type: 'expected-page-error', description: 'Unhandled Promise Rejection: TypeError: Load failed' });
  await openChat(page);
  const holding = uniqueToken();
  const held = replyTo(instance.model, `busy ${holding}`, { type: 'hold', text: `WAITING:${holding}`, key: holding, tail: `\n\nREPLY:${holding}`, delayMs: 100 });
  await sendText(page, `busy ${holding}`);
  await expect.poll(() => instance.model.matched(held.name).length).toBe(1);

  // Model the gap before the reconnect poll sees a run that started server-side.
  let hideRunning = true;
  await page.route('**/api/desktop/session-runs', route =>
    hideRunning ? route.fulfill({ json: { ok: true, runs: [] } }) : route.continue());
  await page.route('**/api/stream', async route => {
    if (!hideRunning) return route.continue();
    const response = await route.fetch();
    hideRunning = false;
    await route.fulfill({ response });
  });
  await page.reload();
  const followUp = uniqueToken();
  const message = `busy follow-up ${followUp}`;
  const script = replyTo(instance.model, message, { type: 'text', text: `REPLY:${followUp}` });
  const busy = page.waitForResponse(response => response.url().endsWith('/api/stream') && response.status() === 409);
  try {
    await sendText(page, message);
    expect(await (await busy).json()).toMatchObject({ code: 'SESSION_BUSY' });
    await expect(stopButton(page)).toBeVisible();
    await expect(page.locator('.queued-message-row')).toContainText(message);
    await expect(page.locator('.composer-error')).toHaveCount(0);
    expect(instance.model.matched(script.name)).toHaveLength(0);
  } finally {
    hideRunning = false;
    instance.model.release(holding);
  }
  await expectReply(page, `REPLY:${followUp}`);
  expect(instance.model.matched(script.name)).toHaveLength(1);
});

test('a stalled stream surfaces the idle timeout and permits another turn @chat @failure', async ({ page, instance }) => {
  test.setTimeout(120_000);
  // Fake page timers so the fixed 90s transport watchdog can be reached without
  // waiting it out; the network is real and the message is never answered.
  await page.clock.install();
  await openChat(page);
  const holding = uniqueToken();
  replyTo(instance.model, `timeout ${holding}`, { type: 'hold', text: `WAITING:${holding}`, key: holding, tail: `\n\nREPLY:${holding}`, delayMs: 50 });

  const streamStarted = page.waitForResponse(response => response.url().endsWith('/api/stream') && response.request().method() === 'POST');
  await sendText(page, `timeout ${holding}`);
  await streamStarted;
  await expect(stopButton(page)).toBeVisible();

  // No frame arrives past the watchdog window: the turn must not hang forever.
  await page.clock.fastForward(95_000);

  const banner = page.locator('.composer-error');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(/idle/i);
  await expect(stopButton(page)).toHaveCount(0);

  // The task may still be finishing server-side; let it settle, then the user
  // can send again rather than facing a permanently blocked composer.
  instance.model.release(holding);
  await expect.poll(async () => {
    const response = await fetch(`${instance.endpoint}/api/desktop/session-runs`);
    const body = (await response.json()) as { runs?: unknown[] };
    return body.runs?.length ?? 0;
  }, { message: 'the held run must settle before the next turn' }).toBe(0);

  const next = uniqueToken();
  replyTo(instance.model, `after-timeout ${next}`, { type: 'text', text: `REPLY:${next}` });
  await sendText(page, `after-timeout ${next}`);
  await expectReply(page, `REPLY:${next}`);
});
