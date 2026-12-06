import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect } from './support/fixtures';
import { openChat, replyTo, uniqueToken } from './support/actions';
import { modelRequestMatchers } from './support/model-service';

test('an open project observes another client’s tool run and its final reply after reconnect @workspace', async ({ page, context, request, instance }) => {
  const marker = uniqueToken();
  const name = `Observed project ${marker}`;
  const title = 'Observed conversation';
  const root = join(instance.home, `observed-${marker}`);
  await mkdir(root, { recursive: true });
  await writeFile(join(root, 'source.txt'), 'Observed tool receipt');
  const headers = { origin: instance.endpoint };
  const projectResponse = await request.post(instance.endpoint + '/api/settings/projects', { headers, data: { name, rootPath: root } });
  expect(projectResponse.ok(), await projectResponse.text()).toBe(true);
  const { project } = await projectResponse.json();
  const sessionsUrl = `${instance.endpoint}/api/settings/projects/${project.id}/sessions`;
  const sessionResponse = await request.post(sessionsUrl, { headers, data: {} });
  expect(sessionResponse.ok(), await sessionResponse.text()).toBe(true);
  const sessionId = (await sessionResponse.json()).session.conversationId;
  const sessionUrl = `${sessionsUrl}/${sessionId}`;
  expect((await request.patch(sessionUrl, { headers, data: { title } })).ok()).toBe(true);

  const starting = await (await request.get(sessionUrl)).json();
  const identical = await (await request.get(sessionUrl, { params: { revision: starting.revision } })).json();
  expect(identical).toMatchObject({ unchanged: true, revision: starting.revision });

  await openChat(page);
  const projects = page.getByRole('button', { name: 'Projects', exact: true }).last();
  if (await projects.getAttribute('aria-expanded') !== 'true') await projects.click();
  const group = page.locator('.project-tree-group').filter({ has: page.getByRole('button', { name, exact: true }) });
  await group.getByRole('button', { name, exact: true }).click();
  await group.locator('.conversation-row').filter({ hasText: title }).click();

  const final = `Observed final reply ${marker}`;
  let generationsAfterTools = 0;
  const script = replyTo(instance.model, marker, modelRequest => {
    if (!modelRequestMatchers(modelRequest).afterToolResults) {
      return { type: 'toolCalls', calls: [{ name: 'read', args: { path: join(root, 'source.txt') } }] };
    }
    if (++generationsAfterTools === 1) return { type: 'error', status: 503, message: 'read ECONNRESET' };
    return { type: 'hold', text: final, key: marker };
  });
  const background = fetch(instance.endpoint + '/api/stream', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ conversationId: sessionId, projectId: project.id, message: marker })
  }).then(async response => ({ ok: response.ok, body: await response.text() }));

  const live = page.locator('.turn-process[data-state="live"]');
  try {
    await expect(live).toBeVisible();
    await expect.poll(() => generationsAfterTools).toBe(2);
    await expect(live).toContainText('1 tool');
    await live.locator('summary').click();
    const rail = live.locator('.process-timeline').first();
    await expect(rail).toBeVisible();
    const offset = await rail.evaluate(element => {
      const avatar = element.closest('.turn-head')!.querySelector('.turn-head-icon')!;
      return element.getBoundingClientRect().left - avatar.getBoundingClientRect().right;
    });
    expect(offset).toBeLessThanOrEqual(16);
    await page.getByRole('button', { name: 'Momo', exact: true }).click();
    await expect(live).toHaveCount(0);
    await group.locator('.conversation-row').filter({ hasText: title }).click();
    await expect(live).toBeVisible();
    await context.setOffline(true);
    instance.model.release(marker);
    expect((await background).ok).toBe(true);
    await context.setOffline(false);
    await expect(page.locator('.markdown-body').filter({ hasText: final })).toBeVisible();
    await expect(live).toHaveCount(0);
    await expect(page.locator('.turn-process[data-state="error"]')).toHaveCount(0);
    const requests = instance.model.matched(script.name);
    expect(requests).toHaveLength(3);
    expect(requests[2].messages.filter(message => message.role === 'tool')).toEqual(
      requests[1].messages.filter(message => message.role === 'tool')
    );
    await instance.restartService();
    await page.reload();
    const answer = page.locator('.markdown-body').filter({ hasText: final });
    await expect(answer).toBeVisible();
    await expect(live).toHaveCount(0);
  } finally {
    instance.model.release(marker);
    await context.setOffline(false);
  }
});
