import { test, expect } from './support/fixtures';
import { openChat } from './support/actions';

test('Agent overview presents activity in pages and recovers after the activity feed reconnects', async ({ page }, info) => {
  const agents = Array.from({ length: 120 }, (_, index) => ({
    id: index === 0 ? 'default' : `atelier-${index}`,
    name: index === 0 ? 'Momo' : `Atelier Agent ${index}`,
    description: '', enabled: true, canExecute: true, permissionMode: null, modelOverrides: 0,
    modelRouting: { textModelKey: '', sttModelKey: '' }
  }));
  const workingAgents = [agents[0], ...agents.slice(-19)];
  const startedAt = new Date().toISOString();
  let active = 2;
  let disconnected = false;

  await page.route('**/api/desktop/agents', route => route.fulfill({
    json: { ok: true, summary: { items: agents, counts: { total: agents.length, enabled: agents.length }, defaultAgentId: 'default' } }
  }));
  await page.route('**/api/desktop/agent-activity', route => {
    if (disconnected) return route.fulfill({ status: 503, json: { ok: false, error: 'Test feed unavailable' } });
    const items = workingAgents.slice(0, active).map((agent, index) => ({
      agentId: agent.id, status: 'working', runId: `run-${index}`, channel: 'web', botId: '',
      botName: '', taskPreview: `Validate task ${index}`, startedAt, finishedAt: '', subagents: [], runs: [],
      currentAction: { id: `action-${index}`, kind: index === 2 ? 'approval' : 'tool_call', name: index === 0 ? 'read' : 'bash',
        status: index === 2 ? 'waiting' : 'working', startedAt, finishedAt: '', durationMs: 0 }
    }));
    return route.fulfill({ json: { ok: true, generatedAt: startedAt, items } });
  });

  await page.addInitScript(() => localStorage.setItem('molibot-agent-studio-view-v2', '3d'));
  await openChat(page);
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Atelier', selected: true })).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Agent Studio', exact: true }).getByRole('tab'))
    .toHaveText(['Atelier', 'Team Workbench']);
  const atelier = page.locator('.atelier');
  const jobs = atelier.locator('.atelier-job');
  await expect(jobs).toHaveCount(2);
  await expect(jobs.filter({ hasText: 'Momo' })).toContainText('Reading files');
  await expect(jobs.filter({ hasText: 'Atelier Agent 101' })).toContainText('Running a command');
  await expect.poll(() => atelier.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    return pixels.some((value, index) => index % 4 === 3 && value > 0);
  })).toBe(true);
  const stage = atelier.locator('canvas');
  const sampleFrame = () => stage.evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 470, canvas.width, 390).data;
    let checksum = 0;
    for (const value of pixels) checksum = (checksum * 31 + value) | 0;
    return checksum;
  });
  const firstFrame = await sampleFrame();
  await expect.poll(sampleFrame).not.toBe(firstFrame);
  await atelier.screenshot({ path: info.outputPath('atelier.png') });
  await atelier.locator('summary').click();
  await expect(atelier.locator('.atelier-members li')).toHaveCount(120);
  await atelier.locator('summary').click();

  active = 20;
  await expect(jobs).toHaveCount(10);
  await expect(atelier.getByText('1–10 / 120')).toBeVisible();
  await expect(atelier.getByText('Waiting for approval · 1')).toBeVisible();
  const firstPage = await jobs.allTextContents();
  await atelier.getByRole('button', { name: 'Next Agents' }).click();
  await expect(atelier.getByText('11–20 / 120')).toBeVisible();
  await expect(jobs).toHaveCount(10);
  expect((await jobs.allTextContents()).some(name => firstPage.includes(name))).toBe(false);

  active = 2;
  await expect(jobs).toHaveCount(0);
  await expect(atelier.locator('.atelier-actor.resting')).toHaveCount(10);
  await atelier.getByRole('button', { name: 'Previous Agents' }).click();
  await expect(jobs).toHaveCount(2);
  await expect(atelier.locator('.atelier-actor.resting')).toHaveCount(8);
  await jobs.filter({ hasText: 'Momo' }).click();
  await expect(page.locator('.agent-city-inspector')).toContainText('Momo');
  await page.getByRole('tab', { name: 'Team Workbench' }).click();
  await expect(page.locator('.agent-studio-card').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Atelier' }).click();

  disconnected = true;
  await expect(page.locator('.agent-studio-state[role="alert"]')).toBeVisible();
  await expect(atelier).toHaveCount(0);
  disconnected = false;
  await expect(jobs).toHaveCount(2);
});

test('the office places ten resting Agents in the lounge and ten workers at distinct desks', async ({ page }, info) => {
  const agents = Array.from({ length: 10 }, (_, index) => ({
    id: index === 0 ? 'default' : `studio-${index}`,
    name: index === 0 ? 'Momo' : `Studio Agent ${index}`,
    description: '', enabled: true, canExecute: true, permissionMode: null, modelOverrides: 0,
    modelRouting: { textModelKey: '', sttModelKey: '' }
  }));
  const startedAt = new Date().toISOString();

  await page.route('**/api/desktop/agents', route => route.fulfill({
    json: { ok: true, summary: { items: agents, counts: { total: 10, enabled: 10 }, defaultAgentId: 'default' } }
  }));
  let active = 0;
  await page.route('**/api/desktop/agent-activity', route => route.fulfill({
    json: { ok: true, generatedAt: startedAt, items: agents.slice(0, active).map(agent => ({
      agentId: agent.id, status: 'working', runId: `run-${agent.id}`, channel: 'web', botId: '', botName: '',
      taskPreview: 'Review the studio layout', startedAt, finishedAt: '', subagents: [], runs: []
    })) }
  }));

  await openChat(page);
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  const atelier = page.locator('.atelier');
  const resting = atelier.locator('.atelier-actor.resting');
  const working = atelier.locator('.atelier-actor.working');
  await expect(resting).toHaveCount(10);
  await expect(atelier.locator('.resting[data-character="pug"]')).toHaveCount(3);
  await expect(atelier.locator('.resting[data-character="robot"]')).toHaveCount(4);
  await expect(atelier.locator('.resting[data-character="alien"]')).toHaveCount(3);
  await expect(resting.filter({ hasText: 'Momo' })).toHaveAttribute('data-character', 'pug');
  await expect(resting.getByText('Studio Agent 9')).toBeAttached();
  const castFor = (actors: typeof resting) => actors.evaluateAll(entries => Object.fromEntries(
    entries.map(entry => [entry.textContent?.trim(), entry.getAttribute('data-character')])
  ));
  const restingCast = await castFor(resting);
  await expect(atelier.locator('.atelier-actor.resting[data-activity="sofa"]')).toHaveCount(6);
  await expect(atelier.locator('.atelier-actor.resting[data-activity="ping-pong"]')).toHaveCount(2);
  await expect(atelier.locator('.atelier-actor.resting[data-activity="ball"]')).toHaveCount(1);
  await expect(atelier.locator('.atelier-actor.resting[data-activity="bike"]')).toHaveCount(1);
  const rallyFrame = () => atelier.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(1058, 151, 99, 122).data;
    let checksum = 0;
    for (const value of pixels) checksum = (checksum * 31 + value) | 0;
    return checksum;
  });
  await expect.poll(rallyFrame).not.toBe(0);
  const firstRallyFrame = await rallyFrame();
  await expect.poll(rallyFrame).not.toBe(firstRallyFrame);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const scene = atelier.locator('.atelier-scene');
  await expect.poll(() => scene.evaluate(async element => {
    const background = getComputedStyle(element).backgroundImage;
    const url = background.match(/^url\(["']?(.*?)["']?\)$/)?.[1];
    if (!url) return false;
    const image = new Image();
    image.src = url;
    await image.decode();
    return image.naturalWidth === 1536 && image.naturalHeight === 1024;
  })).toBe(true);
  const loungeBoundary = Math.max(...await resting.evaluateAll(actors =>
    actors.map(actor => Number.parseFloat((actor as HTMLElement).style.top))
  ));
  await scene.screenshot({ path: info.outputPath('ten-resting.png') });

  active = 10;
  await expect(working).toHaveCount(10);
  await expect(resting).toHaveCount(0);
  expect(await castFor(working)).toEqual(restingCast);
  await expect.poll(() => scene.evaluate(element => {
    const canvas = element.querySelector('canvas')!;
    const context = canvas.getContext('2d')!;
    return Array.from(element.querySelectorAll<HTMLElement>('.working[data-character]')).every(actor => {
      const x = Number.parseFloat(actor.style.left) / 100 * canvas.width;
      const y = Number.parseFloat(actor.style.top) / 100 * canvas.height;
      const pixels = context.getImageData(x - 21, y - 75, 42, 50).data;
      return pixels.some((value, index) => index % 4 === 3 && value > 0);
    });
  })).toBe(true);
  await expect(atelier.locator('.atelier-job')).toHaveCount(10);
  await expect.poll(() => scene.evaluate(element => new Set(
    Array.from(element.querySelectorAll<HTMLElement>('.atelier-actor.working'),
      actor => `${actor.style.left}:${actor.style.top}`)
  ).size)).toBe(10);
  const deskBoundary = Math.min(...await working.evaluateAll(actors =>
    actors.map(actor => Number.parseFloat((actor as HTMLElement).style.top))
  ));
  expect(deskBoundary).toBeGreaterThan(loungeBoundary);
  await scene.screenshot({ path: info.outputPath('ten-working.png') });

  active = 4;
  await expect(working).toHaveCount(4);
  await expect(resting).toHaveCount(6);

  active = 7;
  await expect(resting).toHaveCount(3);
  await expect(atelier.locator('.atelier-actor.resting[data-activity="ping-pong"]')).toHaveCount(0);
  await expect(atelier.locator('.atelier-actor.resting[data-activity="ball"]')).toHaveCount(1);

  active = 0;
  await expect(resting).toHaveCount(10);
  await expect(atelier.locator('.atelier-actor.resting[data-activity="ping-pong"]')).toHaveCount(2);
});
