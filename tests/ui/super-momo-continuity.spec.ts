import { routeMomo } from './support/super-momo-routing';
import { composer, openChat, replyTo, sendText } from './support/actions';
import { createIsolatedUiTest, expect } from './support/fixtures';

const test = createIsolatedUiTest();

test('MOMO keeps named parallel work, corrections and reading in one conversation @workspace', async ({ page, instance, request }) => {
  const api = `${instance.frontend}/molibot-api/api`;
  const submit = async (body: Record<string, unknown>) => (await request.post(`${api}/super-momo`, { data: body })).json();

  const created = await request.put(`${api}/desktop/agents`, {
    data: { id: 'momo-writer', name: 'Writer', description: 'Writing specialist', enabled: true }
  });
  expect(created.ok()).toBe(true);
  instance.model.script({
    name: 'writer-profile',
    when: input => input.system.includes('Create a short routing profile'),
    reply: {
      type: 'text',
      text: JSON.stringify({
        name: 'Writer', description: 'Writing specialist', useWhen: 'Summaries of supplied text',
        avoidWhen: 'Unrelated work'
      })
    }
  });
  expect((await submit({ action: 'app_routing_profile', agentId: 'momo-writer' })).ok).toBe(true);
  expect((await submit({ action: 'app_routing_save', agentIds: ['momo-writer'] })).ok).toBe(true);

  const a = '让Momo助手整理甲号报告';
  const b = '让Writer助手只做乙号摘要';
  const correction = '把甲号报告改成三段';
  const answerA = '甲号报告初稿完成';
  const answerB = '乙号摘要完成';
  const answerCorrection = '甲号报告已改成三段';
  routeMomo(instance.model, text => text === b ? 'Writer' : 'default');
  const runA = replyTo(instance.model, a, { type: 'hold', text: '正在整理甲号报告', key: 'report-a', tail: answerA });
  const runB = replyTo(instance.model, b, { type: 'hold', text: '正在写乙号摘要', key: 'summary-b', tail: answerB });
  const fixA = replyTo(instance.model, correction, { type: 'text', text: answerCorrection });

  await openChat(page);
  const enterMomo = () => page.getByRole('button', { name: 'MOMO', exact: true }).click();
  const state = async () => (await (await request.get(`${api}/super-momo?view=state`)).json()).state;
  const findRequest = async (text: string) => (await state()).requests.find((item: { text: string }) => item.text === text);
  const entry = (text: string) => page.getByRole('article', { name: text, exact: true });
  await enterMomo();
  await sendText(page, a);
  await expect(entry(a)).toHaveAttribute('data-status', 'running');
  await expect.poll(() => instance.model.matched(runA.name).length).toBe(1);
  await sendText(page, b);
  await expect(entry(b)).toHaveAttribute('data-status', 'running');
  await expect.poll(() => instance.model.matched(runB.name).length).toBe(1);
  const original = await findRequest(a);
  const parallel = await findRequest(b);
  expect(original.agentId).toBe('default');
  expect(parallel.agentId).toBe('momo-writer');
  expect(parallel.conversationId).not.toBe(original.conversationId);
  expect(parallel.parentRequestId).toBeUndefined();
  await expect(entry(a)).toHaveAttribute('data-status', 'running');

  instance.model.release('report-a');
  await expect(entry(a)).toContainText(answerA);
  await expect(entry(a)).toHaveAttribute('data-status', 'completed');
  const more = entry(a).getByLabel('Reply details', { exact: true });
  await expect(entry(a).locator('.super-momo-entry-head')).toHaveCount(0);
  await expect(more).toHaveCSS('opacity', '0');
  await entry(a).locator('.super-momo-message[data-role=assistant]').hover();
  await expect(more).toHaveCSS('opacity', '1');
  await more.press('ArrowDown');
  const details = entry(a).getByRole('dialog', { name: 'Reply details', exact: true });
  await expect(details.getByText('Agent · Momo', { exact: true })).toBeVisible();
  await expect(details.getByRole('button', { name: 'Open session', exact: true })).toBeFocused();
  await details.getByRole('button', { name: 'Open session', exact: true }).press('Escape');
  await expect(details).toHaveCount(0);
  await expect(more).toBeFocused();
  const { items } = await (await request.get(`${api}/super-momo?view=history`)).json();
  const answer = items.find((group: { request: { id: string } }) => group.request.id === original.id)
    .messages.find((message: { role: string }) => message.role === 'assistant');
  await expect(entry(a).locator('time')).toHaveAttribute('datetime', answer.createdAt);
  await expect(entry(b).getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  for (let index = 0; index < 50; index++) {
    const result = await submit({ action: 'submit', text: '进度' });
    expect(result.request?.action).toBe('query');
  }

  const stream = page.locator('.super-momo-stream');
  const loadMore = page.getByRole('button', { name: 'Load more', exact: true });
  const restoreMomo = async () => {
    await page.reload();
    if (!await stream.isVisible()) await enterMomo();
    await expect(stream).toBeVisible();
  };
  await restoreMomo();
  await loadMore.click();
  await expect(entry(a)).toBeAttached();
  await composer(page).fill(correction);
  await more.press('Enter');
  await details.getByRole('button', { name: 'Correct', exact: true }).click();
  await expect(composer(page)).toHaveValue(correction);
  await expect(page.getByRole('button', { name: 'Cancel correction', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel correction', exact: true }).click();
  await expect(composer(page)).toHaveValue(correction);
  await more.press('Enter');
  await details.getByRole('button', { name: 'Correct', exact: true }).click();

  const anchor = () => entry(b).evaluate(el => el.getBoundingClientRect().top
    - el.closest('.super-momo-stream')!.getBoundingClientRect().top);
  await entry(b).evaluate(el => {
    const stream = el.closest('.super-momo-stream')!;
    stream.scrollTop += el.getBoundingClientRect().top - stream.getBoundingClientRect().top - 28;
  });
  await expect.poll(anchor).toBeCloseTo(28, 0);
  const offset = await anchor();
  const nextPoll = page.waitForResponse(response => response.url().includes('view=history') && response.ok());
  await nextPoll;
  await expect(entry(a)).toBeAttached();
  await expect.poll(anchor).toBeCloseTo(offset, 0);

  await page.getByRole('button', { name: 'Auto tasks', exact: true }).click();
  await expect(page.locator('[data-workspace-pane=automations]')).toBeVisible();
  await enterMomo();
  await expect(composer(page)).toHaveValue(correction);
  await expect(page.getByRole('button', { name: 'Cancel correction', exact: true })).toBeVisible();
  await expect.poll(anchor).toBeCloseTo(offset, 0);
  await composer(page).press('Enter');
  await expect(entry(a).getByRole('article', { name: correction, exact: true })).toContainText(answerCorrection);
  await expect(entry(b)).toHaveAttribute('data-status', 'running');
  const revised = await findRequest(correction);
  expect(revised.parentRequestId).toBe(original.id);
  expect(revised.conversationId).toBe(original.conversationId);
  expect(instance.model.matched(fixA.name)).toHaveLength(1);
  await expect(composer(page)).toHaveValue('');

  instance.model.release('summary-b');
  await expect(entry(b)).toContainText(answerB);
  await expect(entry(b)).toHaveAttribute('data-status', 'completed');
  await expect(stream).toBeVisible();
  await instance.stopService();
  await expect.poll(async () => (await request.get(`${api}/super-momo?view=state`).catch(() => null))?.ok() ?? false).toBe(false);
  await instance.startService();
  await restoreMomo();
  await expect(composer(page)).toBeEnabled();
  await loadMore.click();
  await expect(entry(a)).toContainText(answerCorrection);
  await expect(entry(b)).toContainText(answerB);
});

test('MOMO answers general engineering questions and can continue without a Project @workspace', async ({ page, instance, request }) => {
  const api = `${instance.frontend}/molibot-api/api`;
  expect((await request.post(`${api}/super-momo`, {
    data: { action: 'app_routing_save', agentIds: [] }
  })).ok()).toBe(true);
  for (const name of ['Alpha UI', 'Beta UI']) {
    expect((await request.post(`${api}/settings/projects`, { data: { name, createDirectory: true } })).ok()).toBe(true);
  }

  const generic = 'Agent 项目有哪些技术要点和容易掉进去的坑';
  const ambiguous = '帮我整理一份技术报告';
  const genericReply = '技术要点包括工具权限和上下文管理。';
  const continuedReply = '这里是一份通用技术报告。';
  routeMomo(instance.model, text => text === ambiguous ? 'clarify' : 'default');
  replyTo(instance.model, generic, { type: 'text', text: genericReply });
  const run = replyTo(instance.model, ambiguous, { type: 'text', text: continuedReply });

  await openChat(page);
  await page.getByRole('button', { name: 'MOMO', exact: true }).click();
  await sendText(page, generic);
  await expect(page.getByRole('article', { name: generic, exact: true })).toContainText(genericReply);
  await sendText(page, ambiguous);
  const entry = page.getByRole('article', { name: ambiguous, exact: true });
  await expect(entry).toHaveAttribute('data-status', 'needs_clarification');
  await expect(entry.getByRole('button', { name: 'Cancel request', exact: true })).toBeVisible();
  await expect(entry.getByRole('button', { name: /Alpha UI|Beta UI/ })).toHaveCount(0);
  await entry.getByRole('button', { name: 'Continue with the default Agent', exact: true }).click();
  await expect(entry).toContainText(continuedReply);
  await expect(entry).toHaveAttribute('data-status', 'completed');
  await expect(entry).toHaveCount(1);
  expect(instance.model.matched(run.name)).toHaveLength(1);
  const { state } = await (await request.get(`${api}/super-momo?view=state`)).json();
  const matching = state.requests.filter((item: { text: string }) => item.text === ambiguous);
  expect(matching).toHaveLength(1);
  expect(matching[0]).toMatchObject({ agentId: 'default', status: 'completed' });
  expect(matching[0].projectId).toBeUndefined();
});
