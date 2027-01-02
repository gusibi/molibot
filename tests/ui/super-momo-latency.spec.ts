import { composer, openChat, replyTo } from './support/actions';
import { createIsolatedUiTest, expect } from './support/fixtures';
import { routeMomo } from './support/super-momo-routing';

const test = createIsolatedUiTest();

test('MOMO displays the first answer and frees input while the submit response is held @workspace', async ({ page, instance }) => {
  const prompt = 'Compare the two sample totals';
  routeMomo(instance.model);
  let modelStarted = 0;
  replyTo(instance.model, prompt, () => {
    modelStarted = Date.now();
    return { type: 'hold', text: 'The first total is 42.', key: 'partial', tail: ' The second is 25.' };
  });
  await openChat(page);
  await page.getByRole('button', { name: 'MOMO', exact: true }).click();
  await expect(page.locator('.super-momo-stream')).toBeVisible();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/super-momo', async route => {
    const response = await route.fetch();
    await gate;
    await route.fulfill({ response });
  });
  await composer(page).fill(prompt);
  const timing = page.evaluate(() => new Promise<{ entry: number; preview: number }>(resolve => {
    let entry = 0;
    const observer = new MutationObserver(() => {
      if (!entry && document.querySelector('.super-momo-entry')) entry = Date.now();
      if (document.querySelector('.super-momo-entry [data-streaming]')?.textContent?.trim()) {
        observer.disconnect();
        resolve({ entry, preview: Date.now() });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }));
  const start = Date.now();
  const entry = page.getByRole('article', { name: prompt, exact: true });
  try {
    await composer(page).press('Enter');
    await entry.waitFor({ state: 'visible' });

    await expect(composer(page)).toHaveValue('');
    await composer(page).fill('Keep this next draft');
    await entry.locator('[data-streaming]').waitFor({ state: 'visible' });
    const measured = await timing;
    console.log('MOMO timing (ms)', { sendToEntry: measured.entry - start, modelToPreview: measured.preview - modelStarted, sendToPreview: measured.preview - start });
    await expect(entry).toContainText('The first total is 42.');
  } finally {
    release();
    instance.model.release('partial');
  }
  await expect(entry).toHaveAttribute('data-status', 'completed');
  await expect(entry).toContainText('The second is 25.');
  await expect(composer(page)).toHaveValue('Keep this next draft');
  await expect(entry.locator('[data-streaming]')).toHaveCount(0);
});
