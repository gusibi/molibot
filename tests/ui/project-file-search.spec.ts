import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { test, expect } from './support/fixtures';
import { openChat } from './support/actions';

test('collapsed navigation restores expanded styling for the Agent and Project lists @workspace', async ({ page }) => {
  await openChat(page);
  const layout = page.locator('.chat-layout');
  const material = layout.locator(':scope > .window-material');
  const readChrome = () => layout.evaluate(element => {
    const surface = getComputedStyle(element.querySelector('.window-material')!);
    const frame = getComputedStyle(element.querySelector('.workspace-main')!);
    return {
      background: getComputedStyle(element).backgroundColor,
      tint: surface.backgroundColor,
      blur: surface.backdropFilter,
      shadow: frame.boxShadow,
      titleInset: getComputedStyle(element).getPropertyValue('--session-head-lead').trim()
    };
  });
  await page.evaluate(() => delete document.documentElement.dataset.performance);
  await expect(material).toBeVisible();
  const expandedChrome = await readChrome();
  await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
  const flyout = page.locator('.sidebar-flyout');
  await expect(flyout).toHaveCount(0);
  await expect(material).toBeHidden();
  const railChrome = await readChrome();
  expect(railChrome.background).not.toBe(expandedChrome.background);

  for (const name of ['Agents', 'Projects']) {
    const toggle = page.getByRole('button', { name, exact: true }).first();
    await toggle.click();
    await expect(material).toBeVisible({ timeout: 1500 });
    expect(await readChrome()).toEqual(expandedChrome);
    await expect(flyout).toHaveCSS('border-inline-end-width', '0px', { timeout: 1500 });
    const list = (await flyout.boundingBox())!;
    const chat = (await page.locator('.workspace-main').boundingBox())!;
    expect(list.x + list.width).toBeCloseTo(chat.x, 0);
    await toggle.click();
    await expect(flyout).toHaveCount(0);
    await expect(material).toBeHidden();
    expect(await readChrome()).toEqual(railChrome);
  }
});

test('window resizing keeps the project file width stable when space permits @workspace', async ({ page, request, instance }) => {
  const root = join(instance.home, 'resize-project');
  await mkdir(root, { recursive: true });
  const response = await request.post(instance.endpoint + '/api/settings/projects', {
    headers: { origin: instance.endpoint }, data: { name: 'Resize project', rootPath: root }
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { project } = await response.json();
  const session = await request.post(`${instance.endpoint}/api/settings/projects/${project.id}/sessions`, {
    headers: { origin: instance.endpoint }, data: {}
  });
  expect(session.ok(), await session.text()).toBe(true);
  await instance.restartService();
  await page.setViewportSize({ width: 1240, height: 760 });
  await page.addInitScript(() => {
    localStorage.setItem('molibot-desktop-files-width', '420');
    localStorage.setItem('molibot-desktop-low-performance', 'false');
  });
  await openChat(page);
  await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
  await page.getByRole('button', { name: 'Projects', exact: true }).first().click();
  const group = page.locator('.project-tree-group').filter({ has: page.getByRole('button', { name: 'Resize project', exact: true }) });
  await group.getByRole('button', { name: 'Resize project', exact: true }).click();
  await group.locator('.conversation-row').first().click();
  await page.getByRole('button', { name: 'Files', exact: true }).click();
  await expect(page.getByRole('tree', { name: 'Files', exact: true })).toBeVisible();

  const inspector = page.locator('.workspace-inspector');
  const divider = page.getByRole('separator', { name: 'Resize the file panel' });
  const cardSpacing = await inspector.evaluate(panel => {
    const chat = document.querySelector('.workspace-main')!;
    const sidebar = document.querySelector('.chat-sidebar')!.getBoundingClientRect();
    const layout = panel.parentElement!.getBoundingClientRect();
    const files = panel.getBoundingClientRect();
    const main = chat.getBoundingClientRect();
    return {
      gap: files.left - main.right,
      left: main.left - sidebar.right,
      right: layout.right - files.right,
      top: [main.top, files.top].map(top => top - layout.top),
      bottom: [main.bottom, files.bottom].map(bottom => layout.bottom - bottom),
      innerCorners: [getComputedStyle(chat).borderTopRightRadius, getComputedStyle(panel).borderTopLeftRadius]
    };
  });
  expect(cardSpacing).toMatchObject({ gap: 8, left: 8, right: 8, top: [8, 8], bottom: [8, 8] });
  expect(cardSpacing.innerCorners.every(radius => parseFloat(radius) > 0)).toBe(true);
  await divider.hover();
  await expect(divider).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

  const sampleFrames = () => inspector.evaluate(async panel => {
    const chat = document.querySelector('.workspace-main')!;
    const handle = document.querySelector('.files-resizer')!;
    const frames = [];
    for (let frame = 0; frame < 4; frame++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const filesBox = panel.getBoundingClientRect();
      const chatBox = chat.getBoundingClientRect();
      const handleBox = handle.getBoundingClientRect();
      frames.push({
        files: filesBox.width,
        chat: chatBox.width,
        gap: filesBox.left - chatBox.right,
        handleLeft: handleBox.left - chatBox.right,
        handleRight: filesBox.left - handleBox.right
      });
    }
    return frames;
  });
  const [initial] = await sampleFrames();
  for (const width of [1280, 1360, 1240]) {
    await page.setViewportSize({ width, height: 760 });
    for (const frame of await sampleFrames()) {
      expect(frame.files).toBe(initial.files);
      expect(frame.chat).toBe(initial.chat + width - 1240);
      expect(frame.gap).toBe(8);
      expect(frame.handleLeft).toBeCloseTo(0, 0);
      expect(frame.handleRight).toBeCloseTo(0, 0);
    }
  }

  let previousFiles = initial.files;
  for (const width of [1010, 1001, 1000, 999, 960, 860, 1240]) {
    await page.setViewportSize({ width, height: 760 });
    const frames = await sampleFrames();
    for (const frame of frames) {
      expect(frame.gap).toBe(8);
      expect(frame.handleRight).toBeCloseTo(0, 0);
      if (width < 1240) expect(frame.files).toBeLessThanOrEqual(previousFiles);
      else expect(frame.files).toBe(initial.files);
      previousFiles = frame.files;
    }
  }

  await divider.press('ArrowLeft');
  expect((await inspector.boundingBox())!.width).toBe(initial.files + 16);
  expect(await page.evaluate(() => localStorage.getItem('molibot-desktop-files-width'))).toBe('436');

  const handle = (await divider.boundingBox())!;
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 24, y, { steps: 3 });
  await page.mouse.up();
  expect((await inspector.boundingBox())!.width).toBe(initial.files + 40);

  await inspector.getByRole('button', { name: 'Full screen', exact: true }).click();
  await expect(divider).toHaveCount(0);
  expect(await inspector.boundingBox()).toEqual({ x: 0, y: 0, width: 1240, height: 760 });
  await inspector.getByRole('button', { name: 'Exit full screen', exact: true }).click();
  await expect(divider).toBeVisible();
  const [restored] = await sampleFrames();
  expect(restored.gap).toBe(8);
  expect(restored.files).toBe(initial.files + 40);
});

test('project search keeps results above previews for click, Enter and load errors @workspace', async ({ page, request, instance }, testInfo) => {
  const root = join(instance.home, 'search-project');
  await mkdir(join(root, 'reports'), { recursive: true });
  await writeFile(join(root, 'reports', 'daily-2026-11.md'), '# Search preview fixture\n\nVisible Markdown content.\n');
  await writeFile(join(root, 'reports', 'daily-2026-11-next.md'), '# Second preview fixture\n');
  await writeFile(join(root, 'reports', 'notes.txt'), `${'Filler line\n'.repeat(650)}Needle on line 651\nLast line\n`);
  const response = await request.post(instance.endpoint + '/api/settings/projects', {
    headers: { origin: instance.endpoint }, data: { name: 'Search preview project', rootPath: root }
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { project } = await response.json();
  const session = await request.post(`${instance.endpoint}/api/settings/projects/${project.id}/sessions`, {
    headers: { origin: instance.endpoint }, data: {}
  });
  expect(session.ok(), await session.text()).toBe(true);
  await instance.restartService();
  await page.setViewportSize({ width: 1440, height: 940 });
  await openChat(page);
  const projectsToggle = page.getByRole('button', { name: 'Projects', exact: true }).last();
  if (await projectsToggle.getAttribute('aria-expanded') !== 'true') await projectsToggle.click();
  const group = page.locator('.project-tree-group').filter({ has: page.getByRole('button', { name: 'Search preview project', exact: true }) });
  await group.getByRole('button', { name: 'Search preview project', exact: true }).click();
  await group.locator('.conversation-row').first().click();
  await page.getByRole('button', { name: 'Files', exact: true }).click();
  const panel = page.locator('.artifact-panel');
  const searchButton = panel.getByRole('button', { name: 'Search Project files', exact: true });
  const search = panel.getByRole('searchbox', { name: 'Search Project files', exact: true });
  await searchButton.click();
  await search.fill('2026-11');
  const results = panel.locator('.file-search');
  const hit = results.getByRole('button', { name: /daily-2026-11.md/ });
  await expect(hit).toBeVisible();
  let releaseTree!: () => void;
  const treeGate = new Promise<void>(resolve => { releaseTree = resolve; });
  await page.route('**/inspection/tree?path=reports', async route => {
    await treeGate;
    await route.continue();
  });
  await hit.click();
  try {
    await expect(panel.getByRole('heading', { name: 'Search preview fixture', exact: true })).toBeVisible();
  } finally {
    releaseTree();
  }
  await expect(search).toBeVisible();
  await expect(hit).toBeVisible();
  await expect(panel.getByRole('tree')).toHaveCount(0);
  const secondHit = results.getByRole('button', { name: /daily-2026-11-next.md/ });
  await secondHit.click();
  await expect(panel.getByRole('heading', { name: 'Second preview fixture', exact: true })).toBeVisible();
  await expect(hit).toBeVisible();
  await hit.click();
  await expect(panel.getByRole('heading', { name: 'Search preview fixture', exact: true })).toBeVisible();
  const listBox = await results.boundingBox();
  const viewerBox = await panel.getByRole('region', { name: 'File viewer', exact: true }).boundingBox();
  expect(listBox!.y + listBox!.height).toBeLessThanOrEqual(viewerBox!.y);
  await page.screenshot({ path: testInfo.outputPath('search-markdown-preview.png') });

  await expect(search).toHaveValue('2026-11');
  await panel.getByRole('tab', { name: 'By content', exact: true }).click();
  await search.fill('Needle');
  await expect(results.getByRole('button', { name: /Needle on line 651/ })).toBeVisible();
  await search.press('Enter');
  const matchedLine = panel.locator('.code-lines').getByText('Needle on line 651', { exact: true });
  await expect(matchedLine).toBeVisible();
  await expect(matchedLine).toBeInViewport();
  await expect(search).toBeVisible();

  await panel.getByRole('tab', { name: 'By name', exact: true }).click();
  await search.fill('daily-2026-11');
  await expect(hit).toBeVisible();
  await unlink(join(root, 'reports', 'daily-2026-11.md'));
  await hit.click();
  await expect(panel.locator('.project-viewer [role="alert"]')).toBeVisible();
  await expect(search).toBeVisible();
  await expect(hit).toBeVisible();
  await search.press('Escape');
  await expect(search).toHaveCount(0);
  await expect(panel.getByRole('tree', { name: 'Files', exact: true })).toBeVisible();
  await expect(panel.locator('.project-viewer [role="alert"]')).toBeVisible();

  await panel.locator('.file-panel-head').getByRole('button', { name: 'Collapse', exact: true }).click();
  await page.getByRole('button', { name: 'Momo', exact: true }).click();
  await group.locator('.conversation-row').first().click();
  await page.getByRole('button', { name: 'Files', exact: true }).click();
  await instance.restartService();
  await searchButton.click();
  await search.fill('notes.txt');
  await expect(panel.getByRole('button', { name: /notes.txt/ })).toBeVisible();
  await search.press('Enter');
  await expect(panel.getByRole('tabpanel', { name: 'notes.txt', exact: true })).toContainText('Filler line');
});

test('project chat header opens the context monitor for the selected project session @workspace', async ({ page, request, instance }, testInfo) => {
  const key = randomUUID().slice(0, 8);
  const root = join(instance.home, `context-project-${key}`);
  await mkdir(root, { recursive: true });
  const projectResponse = await request.post(instance.endpoint + '/api/settings/projects', {
    headers: { origin: instance.endpoint }, data: { name: `Context project ${key}`, rootPath: root }
  });
  expect(projectResponse.ok(), await projectResponse.text()).toBe(true);
  const { project } = await projectResponse.json();
  const sessionResponse = await request.post(`${instance.endpoint}/api/settings/projects/${project.id}/sessions`, {
    headers: { origin: instance.endpoint }, data: {}
  });
  expect(sessionResponse.ok(), await sessionResponse.text()).toBe(true);
  const sessionBody = await sessionResponse.json();
  const sessionId = sessionBody.session.conversationId;
  const renameResponse = await request.patch(`${instance.endpoint}/api/settings/projects/${project.id}/sessions/${sessionId}`, {
    headers: { origin: instance.endpoint }, data: { title: 'Fixed context title' }
  });
  expect(renameResponse.ok(), await renameResponse.text()).toBe(true);

  await openChat(page);
  const projectsToggle = page.getByRole('button', { name: 'Projects', exact: true }).last();
  if (await projectsToggle.getAttribute('aria-expanded') !== 'true') await projectsToggle.click();
  const group = page.locator('.project-tree-group').filter({ has: page.getByRole('button', { name: `Context project ${key}`, exact: true }) });
  await group.getByRole('button', { name: `Context project ${key}`, exact: true }).click();
  await group.locator('.conversation-row').first().click();

  const trigger = page.locator('.chat-session-head').getByRole('button', { name: 'Statistics', exact: true });
  const composer = page.getByPlaceholder('Give Molibot a task in this project…');
  await expect(composer).toBeVisible();
  await composer.fill('Keep this draft');
  await expect(composer).toHaveValue('Keep this draft');
  await expect(trigger).toBeVisible();
  const sessionRefresh = page.waitForResponse(response => response.url().includes(`/api/settings/projects/${project.id}/sessions/${sessionId}`)
    && response.request().method() === 'GET');
  await trigger.click();
  expect((await sessionRefresh).ok()).toBe(true);
  const stats = page.locator('.chat-stats-page');
  const heading = stats.getByRole('heading', { level: 2, name: 'Statistics' });
  await expect(heading).toBeVisible();
  expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(
    await page.locator('.chat-session-head').evaluate(element => element.getBoundingClientRect().bottom)
  );
  await expect(stats.getByRole('heading', { level: 3, name: 'Context Window' })).toBeVisible();
  await expect(stats).toContainText('Fixed context title');
  await expect(stats).toContainText('Send a message — usage appears after the first reply');
  await expect(composer).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath('project-context-window.png') });
  await stats.getByRole('button', { name: 'Back to conversation', exact: true }).click();
  await expect(stats).toHaveCount(0);
  await expect(composer).toHaveValue('Keep this draft');
  await expect(trigger).toBeFocused();
});
