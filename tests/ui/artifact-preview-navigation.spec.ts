import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { test, expect } from './support/fixtures';
import { openChat } from './support/actions';

async function openProjectFiles(
  page: import('@playwright/test').Page,
  request: import('@playwright/test').APIRequestContext,
  instance: { endpoint: string; restartService: () => Promise<void> },
  projectName: string,
  root: string
) {
  const response = await request.post(instance.endpoint + '/api/settings/projects', {
    headers: { origin: instance.endpoint },
    data: { name: projectName, rootPath: root }
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { project } = await response.json();
  const session = await request.post(`${instance.endpoint}/api/settings/projects/${project.id}/sessions`, {
    headers: { origin: instance.endpoint },
    data: {}
  });
  expect(session.ok(), await session.text()).toBe(true);
  await instance.restartService();
  await openChat(page);
  const projectsToggle = page.getByRole('button', { name: 'Projects', exact: true }).last();
  if (await projectsToggle.getAttribute('aria-expanded') !== 'true') await projectsToggle.click();
  const group = page.locator('.project-tree-group').filter({
    has: page.getByRole('button', { name: projectName, exact: true })
  });
  await group.getByRole('button', { name: projectName, exact: true }).click();
  await group.locator('.conversation-row').first().click();
  await page.getByRole('button', { name: 'Files', exact: true }).click();
  return page.locator('.artifact-panel');
}

test('wide panel splits the list and preview, keeps the path, and steps through tree files', async ({ page, request, instance }, testInfo) => {
  const key = randomUUID().slice(0, 8);
  const projectName = `Artifact preview ${key}`;
  const root = join(instance.home, `artifact-preview-${key}`);
  const notes = join(root, 'notes');
  await mkdir(notes, { recursive: true });
  await writeFile(join(notes, 'alpha.md'), '# Alpha note\n\nFirst preview body.\n');
  await writeFile(join(notes, 'beta.md'), '# Beta note\n\nSecond preview body.\n');
  await writeFile(join(notes, 'gamma.md'), '# Gamma note\n\nThird preview body.\n');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem('molibot-desktop-files-width', '600');
  });
  const panel = await openProjectFiles(page, request, instance, projectName, root);

  await panel.getByRole('button', { name: 'notes', exact: true }).click();
  await panel.getByRole('button', { name: /^alpha\.md/ }).click();

  // A wide panel splits without fullscreen: list stays beside the viewer.
  const surface = panel.locator('.artifact-file-surface');
  await expect(surface).toHaveClass(/is-wide-split/);
  await expect(panel.locator('.artifact-browser-column')).toBeVisible();
  await expect(panel.locator('.project-viewer')).toBeVisible();
  await expect(panel.locator('.project-viewer-body')).toContainText('First preview body.');

  // Path is visible in the wide split toolbar even though this project is git-dirty-agnostic.
  const bar = panel.locator('.artifact-preview-bar');
  await expect(bar.locator('.project-breadcrumb')).toContainText('notes');
  await expect(bar.locator('.project-breadcrumb')).toContainText('alpha.md');

  // The tree's visible file rows drive the pager.
  const pager = panel.locator('.artifact-preview-pager');
  await expect(pager).toContainText('1 / 3');
  await pager.getByRole('button', { name: 'Next file', exact: true }).click();
  await expect(panel.locator('.project-viewer-body')).toContainText('Second preview body.');
  await expect(pager).toContainText('2 / 3');
  await expect(bar.locator('.project-breadcrumb')).toContainText('beta.md');
  await expect(bar.locator('.project-breadcrumb')).not.toContainText('alpha.md');

  // Arrow keys step too, without leaving the split layout.
  await page.keyboard.press('ArrowRight');
  await expect(panel.locator('.project-viewer-body')).toContainText('Third preview body.');
  await expect(pager).toContainText('3 / 3');
  await page.keyboard.press('ArrowLeft');
  await expect(panel.locator('.project-viewer-body')).toContainText('Second preview body.');

  await page.screenshot({ path: testInfo.outputPath('artifact-wide-split.png') });
});

test('narrow preview shows the path and inline pager, and returning restores the list scroll', async ({ page, request, instance }, testInfo) => {
  const key = randomUUID().slice(0, 8);
  const projectName = `Artifact narrow ${key}`;
  const root = join(instance.home, `artifact-narrow-${key}`);
  const notes = join(root, 'notes');
  await mkdir(notes, { recursive: true });
  for (let index = 1; index <= 40; index += 1) {
    const id = String(index).padStart(2, '0');
    await writeFile(join(notes, `file-${id}.md`), `# Doc ${id}\n\nBody ${id}.\n`);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem('molibot-desktop-files-width', '280');
  });
  const panel = await openProjectFiles(page, request, instance, projectName, root);

  await panel.getByRole('button', { name: 'notes', exact: true }).click();
  const browser = panel.locator('.artifact-browser-column .project-browser');
  await browser.evaluate((element) => { element.scrollTop = 300; });
  const before = await browser.evaluate((element) => element.scrollTop);
  expect(before).toBeGreaterThan(0);

  const target = panel.getByRole('button', { name: /^file-12\.md/ });
  await target.evaluate((element) => (element as HTMLElement).click());

  // Single-flow preview hides the list (not unmounting it) and names the full relative path.
  await expect(panel).toHaveClass(/is-single-preview/);
  await expect(panel.locator('.artifact-browser-column')).toBeHidden();
  const headPath = panel.locator('.artifact-head-path');
  await expect(headPath).toBeVisible();
  await expect(headPath).toHaveText('notes/file-12.md');
  await expect(headPath).toHaveAttribute('title', 'notes/file-12.md');

  const pager = panel.locator('.artifact-preview-pager');
  await expect(pager).toBeVisible();
  await expect(pager).toContainText('12 / 40');

  await page.keyboard.press('ArrowRight');
  await expect(panel.locator('.project-viewer-body')).toContainText('Body 13.');
  await expect(headPath).toHaveText('notes/file-13.md');
  await expect(pager).toContainText('13 / 40');

  await page.screenshot({ path: testInfo.outputPath('artifact-narrow-preview.png') });

  await panel.getByRole('button', { name: 'Back to list', exact: true }).click();
  await expect(panel.locator('.artifact-browser-column')).toBeVisible();
  await expect.poll(() => browser.evaluate((element) => element.scrollTop)).toBe(before);
});

test('Files rail button switches an open Mini App back to project files', async ({ page, request, instance }, testInfo) => {
  const key = randomUUID().slice(0, 8);
  const projectName = `Artifact rail ${key}`;
  const root = join(instance.home, `artifact-rail-${key}`);
  await mkdir(root, { recursive: true });
  await writeFile(join(root, 'welcome.md'), '# Welcome\n\nProject notes.\n');
  const installed = await request.post(instance.endpoint + '/api/desktop/miniapps/builtin', {
    headers: { origin: instance.endpoint },
    data: { appId: 'note' }
  });
  expect(installed.ok(), await installed.text()).toBe(true);

  await page.setViewportSize({ width: 1440, height: 900 });
  const panel = await openProjectFiles(page, request, instance, projectName, root);
  const rail = page.locator('.right-utility-rail');

  // Open a Mini App from the rail inspector: the panel mounts in Mini Apps mode.
  await rail.getByRole('button', { name: 'Mini Apps', exact: true }).click();
  await page.locator('.miniapps-inspector .miniapp-inspector-item').first().click();
  await expect(panel).toHaveClass(/miniapp-active/);
  await expect(panel.locator('.artifact-miniapp-viewer')).toBeVisible();

  // Selecting Files on the rail must leave Mini Apps mode, not keep the old mode.
  await rail.getByRole('button', { name: 'Files', exact: true }).click();
  await expect(panel).not.toHaveClass(/miniapp-active/);
  await expect(panel.locator('.artifact-file-surface')).toBeVisible();
  await expect(panel.locator('.artifact-browser-column')).toBeVisible();
  await expect(panel.getByRole('button', { name: /^welcome\.md/ })).toBeVisible();
  await expect(panel.locator('.artifact-miniapp-viewer')).toBeHidden();
  await expect(rail.getByRole('button', { name: 'Files', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: testInfo.outputPath('files-after-miniapp.png') });
});
