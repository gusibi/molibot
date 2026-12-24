import { test, expect } from './support/fixtures';
import { openChat } from './support/actions';

test('an open Mini App iframe fills the artifact panel and the hidden file surface takes no space', async ({ instance, page, request }) => {
  const installed = await request.post(instance.endpoint + '/api/desktop/miniapps/builtin', {
    headers: { origin: instance.endpoint },
    data: { appId: 'md-preview' }
  });
  expect(installed.ok(), await installed.text()).toBe(true);

  await page.setViewportSize({ width: 1440, height: 900 });
  await openChat(page);
  const panel = page.locator('.artifact-panel');
  await page.locator('.right-utility-rail').getByRole('button', { name: 'Mini Apps', exact: true }).click();
  await page.locator('.miniapps-inspector .miniapp-inspector-item').filter({ hasText: 'MD Preview' }).first().click();
  await expect(panel).toHaveClass(/miniapp-active/);

  const fileSurface = panel.locator('.artifact-file-surface');
  await expect(fileSurface).toBeHidden();
  const frame = panel.locator('iframe.miniapp-frame');
  await expect(frame).toBeVisible();

  const layout = await panel.evaluate((element) => {
    const body = element.querySelector('.miniapp-viewer-body')!.getBoundingClientRect();
    const iframe = element.querySelector('iframe.miniapp-frame')!.getBoundingClientRect();
    const surface = element.querySelector('.artifact-file-surface')!;
    return {
      bodyBottom: body.bottom,
      frameBottom: iframe.bottom,
      frameHeight: iframe.height,
      surfaceDisplay: getComputedStyle(surface).display,
      surfaceHeight: surface.getBoundingClientRect().height
    };
  });
  expect(layout.surfaceDisplay).toBe('none');
  expect(layout.surfaceHeight).toBe(0);
  expect(Math.abs(layout.frameBottom - layout.bodyBottom)).toBeLessThan(2);
});
