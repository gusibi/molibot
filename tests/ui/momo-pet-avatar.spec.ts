import { test, expect } from './support/fixtures';

test('MOMO pet shapes switch in Appearance and survive service recovery @workspace', async ({ page, instance }) => {
  await page.setViewportSize({ width: 1200, height: 960 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Go to settings' }).click();
  await page.getByRole('navigation', { name: 'Settings' }).getByText('Appearance', { exact: true }).click();
  const shape = page.locator('.momo-avatar-controls [aria-label="Shape"]');
  const preview = page.locator('.momo-avatar-stage-preview');
  await expect(shape).toHaveText(/Puppy/);
  await preview.scrollIntoViewIfNeeded();
  await shape.press('Enter');
  await page.getByRole('option', { name: 'Pug', exact: true }).click();
  await expect(shape).toHaveText(/Pug/);
  const material = page.locator('.momo-avatar-controls [aria-label="Material"]');
  for (const name of ['Flat', 'Sticker', 'Matrix', 'Plush']) {
    await material.press('Enter');
    await page.getByRole('option', { name, exact: true }).click();
    await expect(material).toHaveText(new RegExp(name));
    await expect(preview.locator('canvas')).toHaveCSS('filter', name === 'Matrix' ? 'none' : /url\(/);
  }
  for (const name of ['Puppy', 'Schnauzer', 'Circle', 'Cat', 'Pug']) {
    await shape.press('Enter');
    await page.getByRole('option', { name, exact: true }).click();
    await expect(shape).toHaveText(new RegExp(name));
    await expect(preview.locator('canvas')).toHaveCSS('filter', ['Puppy', 'Pug'].includes(name) ? /url\(/ : 'none');
    await expect(preview.locator('svg')).toHaveCount(name === 'Circle' ? 0 : 1);
  }
  await instance.restartService();
  await page.reload();
  await page.getByRole('button', { name: 'Go to settings' }).click();
  await page.getByRole('navigation', { name: 'Settings' }).getByText('Appearance', { exact: true }).click();
  await expect(shape).toHaveText(/Pug/);
});
