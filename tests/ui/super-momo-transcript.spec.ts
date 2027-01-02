import { routeMomo } from './support/super-momo-routing';
import { composer, openChat, replyTo } from './support/actions';
import { createIsolatedUiTest, expect } from './support/fixtures';
import { modelRequestMatchers } from './support/model-service';

const test = createIsolatedUiTest();
const testImage = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=', 'base64');

test('MOMO places user messages on the right and replies on the left like Agent chat @workspace', async ({ page, instance }) => {
  routeMomo(instance.model);
  const prompt = 'User bubble alignment probe';
  const answer = 'Assistant reply on the left.';
  replyTo(instance.model, prompt, { type: 'text', text: answer });
  await openChat(page);
  await page.getByRole('button', { name: 'MOMO', exact: true }).click();
  await expect(page.locator('.super-momo-stream')).toBeVisible();
  await composer(page).fill(prompt);
  await composer(page).press('Enter');

  const entry = page.getByRole('article', { name: prompt, exact: true });
  await expect(entry).toContainText(answer);
  const bubble = entry.locator('.super-momo-user-bubble');
  const reply = entry.locator('.super-momo-message[data-role="assistant"]').last();
  await expect(bubble).toContainText(prompt);
  await expect(reply).toContainText(answer);

  const entryBox = await entry.boundingBox();
  const bubbleBox = await bubble.boundingBox();
  const replyBox = await reply.boundingBox();
  expect(entryBox && bubbleBox && replyBox).toBeTruthy();
  // The user bubble hugs the right edge of the reading column and stays narrower than it.
  expect(Math.abs(bubbleBox!.x + bubbleBox!.width - (entryBox!.x + entryBox!.width))).toBeLessThan(2);
  expect(bubbleBox!.x).toBeGreaterThan(entryBox!.x + 40);
  // The assistant reply starts at the left edge of the same column.
  expect(Math.abs(replyBox!.x - entryBox!.x)).toBeLessThan(2);
  const avatarBox = await page.locator('.super-momo-actions .super-momo-avatar').first().boundingBox();
  expect(avatarBox).toBeTruthy();
  // The oversized header avatar keeps clear of the transcript below.
  expect(avatarBox!.width).toBeGreaterThanOrEqual(90);
  expect(avatarBox!.y + avatarBox!.height).toBeLessThanOrEqual(entryBox!.y + 1);
  const bubbleStyle = await bubble.evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, color: style.color, radius: style.borderTopLeftRadius };
  });
  const replyStyle = await reply.evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, radius: style.borderTopLeftRadius };
  });
  const palette = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;background:var(--accent);color:var(--on-accent)';
    document.body.appendChild(probe);
    const style = getComputedStyle(probe);
    const colors = { accent: style.backgroundColor, onAccent: style.color };
    probe.remove();
    return colors;
  });
  // The user bubble carries the theme accent, while the reply keeps the neutral bubble surface.
  expect(bubbleStyle.background).toBe(palette.accent);
  expect(bubbleStyle.color).toBe(palette.onAccent);
  expect(bubbleStyle.radius).not.toBe('0px');
  expect(replyStyle.background).not.toBe('rgba(0, 0, 0, 0)');
  expect(replyStyle.background).not.toBe(bubbleStyle.background);
  expect(replyStyle.radius).not.toBe('0px');
});

test('MOMO header stays compact with the theme header surface and a floating avatar @workspace', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('molibot-desktop-theme-family', 'raft'));
  await openChat(page);
  await page.getByRole('button', { name: 'MOMO', exact: true }).click();
  const header = page.locator('.super-momo-actions');
  await expect(header).toBeVisible();
  const metrics = await header.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const avatar = element.querySelector('.super-momo-avatar')!.getBoundingClientRect();
    return {
      height: rect.height,
      bottom: rect.bottom,
      surface: getComputedStyle(element, '::before').backgroundColor,
      avatarHeight: avatar.height,
      avatarBottom: avatar.bottom
    };
  });
  // The header keeps its compact height but wears the same theme surface as every conversation header.
  expect(metrics.height).toBeLessThanOrEqual(66);
  expect(metrics.surface).toBe('rgb(255, 250, 239)');
  expect(metrics.avatarHeight).toBeGreaterThanOrEqual(90);
  expect(metrics.avatarBottom).toBeGreaterThan(metrics.bottom + 16);
});

test('MOMO composer shares file/image attachment and voice controls @workspace', async ({ page, instance }) => {
  routeMomo(instance.model);
  const prompt = 'MOMO attachment probe';
  const answer = 'Attachment received.';
  const replyScript = replyTo(instance.model, prompt, { type: 'text', text: answer });
  await openChat(page);
  await page.getByRole('button', { name: 'MOMO', exact: true }).click();
  await expect(page.locator('.super-momo-stream')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add files', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start recording', exact: true })).toBeVisible();
  await expect(page.locator('.composer-selectors .composer-model-menu')).toHaveCount(0);
  await page.locator('input[type=file]').filter({ visible: false }).first().setInputFiles({
    name: 'probe.png',
    mimeType: 'image/png',
    buffer: testImage
  });
  await expect(page.locator('.pending-files')).toContainText('probe.png');
  await composer(page).fill(prompt);
  await composer(page).press('Enter');
  const entry = page.getByRole('article', { name: prompt, exact: true });
  await expect(entry).toContainText(answer);
  await expect(entry.locator('.super-momo-attachment')).toContainText('probe.png');
  await expect(page.locator('.pending-files')).toHaveCount(0);
  expect(modelRequestMatchers(instance.model.matched(replyScript.name)[0]).lastUserText).toContain('probe.png');
});
