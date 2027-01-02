import { readFile } from 'node:fs/promises';
import { composer, openChat, sendText } from './support/actions';
import { createIsolatedUiTest, expect } from './support/fixtures';
import { routeMomo } from './support/super-momo-routing';

const test = createIsolatedUiTest();

test('MOMO welcomes new users in the conversation and keeps common tools reversible @workspace', async ({ page, instance }) => {
  routeMomo(instance.model);
  await openChat(page);
  await page.getByRole('button', { name: 'MOMO', exact: true }).click();
  const welcome = page.getByRole('article', { name: 'Welcome from MOMO' });
  await expect(welcome).toBeVisible({ timeout: 4000 });
  await welcome.getByRole('button', { name: 'Make a plan', exact: true }).click();
  await expect(composer(page)).toBeFocused();
  await expect(composer(page)).not.toHaveValue('');
  const draft = await composer(page).inputValue();
  await expect(welcome.getByRole('button', { name: 'Summarize notes', exact: true })).toBeDisabled();

  const rail = page.getByRole('navigation', { name: 'Utility panels' });
  const history = rail.getByRole('button', { name: 'History search', exact: true });
  const search = page.getByRole('textbox', { name: /Search messages/ });
  await history.click();
  await expect(search).toBeFocused();
  const fieldHeight = await search.locator('..').evaluate(el => el.getBoundingClientRect().height);
  expect(fieldHeight).toBeLessThan(64);
  await search.press('Escape');
  await expect(search).toHaveCount(0);
  await expect(history).toBeFocused();
  await history.click();
  await history.click();
  await expect(search).toHaveCount(0);
  await expect(composer(page)).toHaveValue(draft);

  await rail.getByRole('button', { name: 'Data', exact: true }).click();
  const pendingDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export current scope', exact: true }).click();
  const download = await pendingDownload;
  expect(download.suggestedFilename()).toMatch(/^momo-.*\.json$/);
  expect(JSON.parse(await readFile(await download.path(), 'utf8')).messages).toEqual([]);
  await page.getByRole('button', { name: 'Collapse', exact: true }).click();

  await sendText(page, '停止');
  const feed = page.locator('.super-momo-stream');
  await expect(feed.getByText('当前没有可停止的任务。', { exact: true })).toBeVisible();
  await sendText(page, '进度');
  await expect(feed.getByText('没有找到相关任务记录，无法确认状态（结果未知）。', { exact: true })).toHaveCount(1);
  await expect(welcome).toHaveCount(0);
});
