import { test, expect } from './support/fixtures';
import { openSettings } from './support/actions';

/**
 * Verifies the CopilotKit theme family end-to-end: switching from Appearance
 * settings, applying both Light and Dark computed tokens, surviving a cold
 * reload, and switching back to Minimal (macOS).
 */
test('CopilotKit theme family switches in appearance settings, applies light and dark tokens, and survives reload @chat', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await openSettings(page);
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: 'Appearance', exact: true }).click();

  const copilotKitSwatch = page.locator('button.theme-swatch[data-theme-family-preview="copilotkit"]');
  await expect(copilotKitSwatch).toBeVisible();
  await expect(copilotKitSwatch.locator('.theme-name')).toHaveText('CopilotKit');
  await copilotKitSwatch.click();

  await expect(page.locator('html')).toHaveAttribute('data-theme-family', 'copilotkit');
  await expect(page.locator('html')).toHaveAttribute('data-theme-recipe', 'product');
  await expect(copilotKitSwatch).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('molibot-desktop-theme-family'))).toBe('copilotkit');

  const appearanceGroup = page.locator('.appearance-segmented').first();

  // Light appearance: crisp neutral canvas + monochrome primary action + fresh cerulean accent.
  await appearanceGroup.getByRole('radio', { name: /Light|浅色/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-resolved-appearance', 'light');
  const lightTokens = await page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return {
      accent: s.getPropertyValue('--accent').trim(),
      primaryActionBg: s.getPropertyValue('--primary-action-bg').trim(),
      contentBg: s.getPropertyValue('--content-bg').trim(),
      sidebarBg: s.getPropertyValue('--sidebar-bg').trim(),
      cardBg: s.getPropertyValue('--card-bg').trim(),
      radiusPanel: s.getPropertyValue('--radius-panel').trim(),
    };
  });
  expect(lightTokens).toEqual({
    accent: '#0085bc',
    primaryActionBg: '#16161a',
    contentBg: '#fcfcfd',
    sidebarBg: '#f8f8fa',
    cardBg: '#ffffff',
    radiusPanel: '14px',
  });

  // Dark appearance: charcoal ramp (no pure black) + crisp light primary action + sky-cerulean accent.
  await appearanceGroup.getByRole('radio', { name: /Dark|深色/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-resolved-appearance', 'dark');
  const darkTokens = await page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return {
      accent: s.getPropertyValue('--accent').trim(),
      primaryActionBg: s.getPropertyValue('--primary-action-bg').trim(),
      contentBg: s.getPropertyValue('--content-bg').trim(),
      sidebarBg: s.getPropertyValue('--sidebar-bg').trim(),
      cardBg: s.getPropertyValue('--card-bg').trim(),
      glassEdge: s.getPropertyValue('--glass-edge').trim(),
    };
  });
  expect(darkTokens.accent).toBe('#3fbcf0');
  expect(darkTokens.primaryActionBg).toBe('#f5f5f7');
  expect(darkTokens.contentBg).toBe('#0e0e11');
  expect(darkTokens.sidebarBg).toBe('#111114');
  expect(darkTokens.cardBg).toBe('#141418');
  expect(darkTokens.glassEdge).toContain('inset 0 1px 0');

  // Cold reload must restore the saved CopilotKit family and product recipe.
  // (The shared test fixture seeds `molibot-desktop-appearance` to "light" on
  // each navigation, so we assert theme family persistence across reload.)
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme-family', 'copilotkit');
  await expect(page.locator('html')).toHaveAttribute('data-theme-recipe', 'product');

  // Switch back to macOS default cleanly.
  await openSettings(page);
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: 'Appearance', exact: true }).click();
  await page.locator('button.theme-swatch[data-theme-family-preview="macos"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme-family', 'macos');
});
