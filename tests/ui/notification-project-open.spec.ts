import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from './support/fixtures';

test('a project conversation notification opens its transcript with the sidebar collapsed since launch', async ({ page, request, instance }, testInfo) => {
  testInfo.annotations.push({ type: 'expected-page-error', description: 'due to access control checks' });
  const root = await mkdtemp(join(tmpdir(), 'molibot-notice-project-'));
  const projectResponse = await request.post(`${instance.endpoint}/api/settings/projects`, {
    headers: { origin: instance.endpoint },
    data: { name: 'Notice project', rootPath: root }
  });
  expect(projectResponse.ok(), await projectResponse.text()).toBe(true);
  const { project } = await projectResponse.json();
  const sessionResponse = await request.post(`${instance.endpoint}/api/settings/projects/${project.id}/sessions`, {
    headers: { origin: instance.endpoint },
    data: {}
  });
  expect(sessionResponse.ok(), await sessionResponse.text()).toBe(true);
  const { session } = await sessionResponse.json();
  const conversationId = session.conversationId as string;
  const renameResponse = await request.patch(`${instance.endpoint}/api/settings/projects/${project.id}/sessions/${conversationId}`, {
    headers: { origin: instance.endpoint },
    data: { title: 'Project transcript title' }
  });
  expect(renameResponse.ok(), await renameResponse.text()).toBe(true);

  const now = new Date().toISOString();
  const row = {
    id: 'notice-project-row',
    type: 'session-completed',
    dedupeKey: `session-completed:${conversationId}`,
    refId: conversationId,
    botId: 'default',
    projectId: project.id,
    payload: {
      sessionId: conversationId,
      projectId: project.id,
      title: 'Seeded project notice',
      preview: 'Project work finished',
      agentId: 'default',
      channel: 'web',
      completedAt: now
    },
    status: 'unread',
    createdAt: now,
    updatedAt: now
  };
  await page.route('**/api/desktop/notifications**', route => {
    if (route.request().method() === 'POST') {
      return route.fulfill({ json: { ok: true, notifications: [{ ...row, status: 'read' }] } });
    }
    return route.fulfill({ json: { ok: true, notifications: [row] } });
  });

  // The owner collapsed the sidebar before launch, so ProjectTree never
  // mounts and the project catalog is only loaded lazily by the click.
  await page.addInitScript(() => {
    localStorage.setItem('molibot-desktop-sidebar-collapsed', 'true');
  });
  await page.goto('/');
  await expect(page.locator('.agent-home')).toBeVisible();
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(page.locator('.agent-notifications-page')).toBeVisible();
  await page.getByRole('button', { name: 'Seeded project notice', exact: true }).click();

  await expect(page.getByText('Project transcript title').first()).toBeVisible();
  await expect(page.getByText('Notice project').first()).toBeVisible();
  await expect(page.locator('.project-welcome')).toHaveCount(0);
});

test('a follow-up notification opens the plan that owns its execution instead of a dead toggle', async ({ page, instance }, testInfo) => {
  testInfo.annotations.push({ type: 'expected-page-error', description: 'due to access control checks' });
  const now = new Date().toISOString();
  const row = {
    id: 'notice-follow-up-row',
    type: 'follow-up',
    dedupeKey: 'follow-up:exec-1',
    refId: 'exec-1',
    payload: {
      planId: 'exec-1',
      title: 'Follow-up task notice',
      summary: 'Watching the release branch'
    },
    status: 'unread',
    createdAt: now,
    updatedAt: now
  };
  await page.route('**/api/desktop/notifications**', route => {
    if (route.request().method() === 'POST') {
      return route.fulfill({ json: { ok: true, notifications: [{ ...row, status: 'read' }] } });
    }
    return route.fulfill({ json: { ok: true, notifications: [row] } });
  });
  await page.goto('/');
  await expect(page.locator('.agent-home')).toBeVisible();
  await page.getByRole('button', { name: /^Notifications/ }).first().click();
  await expect(page.locator('.agent-notifications-page')).toBeVisible();
  await page.getByRole('button', { name: 'Follow-up task notice', exact: true }).click();
  await expect(page.locator('[data-workspace-pane="plans"]')).toBeVisible();
});
