import { routeMomo } from './support/super-momo-routing';
import type { Page, APIRequestContext } from '@playwright/test';
import { openChat, replyTo, sendText } from './support/actions';
import { createIsolatedUiTest, expect } from './support/fixtures';
import { modelRequestMatchers } from './support/model-service';

const test = createIsolatedUiTest();
const approvalTest = createIsolatedUiTest();

async function openMomoWithHistory(page: Page, request: APIRequestContext, frontend: string) {
  const api = `${frontend}/molibot-api/api/super-momo`;
  for (let index = 0; index < 12; index++) {
    expect((await request.post(api, { data: { action: 'submit', text: '进度' } })).ok()).toBe(true);
  }
  await openChat(page);
  await page.getByRole('button', { name: 'MOMO', exact: true }).click();
}

test('silent work stays stoppable without interrupting reading @workspace', async ({ page, instance, request }) => {
  routeMomo(instance.model);
  const waiting = 'Silent report feedback';
  const hold = replyTo(instance.model, waiting, { type: 'hold', text: '', key: 'no-output' });
  await openMomoWithHistory(page, request, instance.frontend);
  const stream = page.locator('.super-momo-stream');
  const status = page.getByRole('region', { name: 'Current tasks', exact: true });
  const stop = status.getByRole('button', { name: 'Stop', exact: true });
  await sendText(page, waiting);
  await expect.poll(() => instance.model.matched(hold.name).length).toBe(1);
  await expect(status).toContainText('MOMO is still working');
  await stream.evaluate(el => { el.scrollTop = 0; });
  for (let index = 0; index < 5; index++) {
    await page.waitForResponse(response => response.url().includes('view=history') && response.ok());
  }
  await expect(page.getByRole('article', { name: waiting, exact: true }).locator('[data-streaming]')).toHaveCount(0);
  await expect(stop).toBeInViewport();
  expect(await stream.evaluate(el => el.scrollTop)).toBeLessThan(5);
  const waitingEntry = page.getByRole('article', { name: waiting, exact: true });
  const requestId = await waitingEntry.getAttribute('data-momo-reading-anchor');
  const stopReceipt = page.waitForResponse(response => response.url().endsWith('/api/super-momo')
    && response.request().method() === 'POST' && response.request().postDataJSON().action === 'stop');
  await stop.click();
  const stopResponse = await stopReceipt;
  expect(stopResponse.request().postDataJSON().requestId).toBe(requestId);
  const receipt = await stopResponse.json();
  expect(['cancelled', 'needs_verification']).toContain(receipt.request.status);
  await expect(waitingEntry).toHaveAttribute('data-status', receipt.request.status);
  if (receipt.request.status === 'needs_verification') {
    await expect(waitingEntry.getByRole('alert')).toContainText('无法确认任务是否已停止');
  }
  await expect(status).toHaveCount(0);
  instance.model.release('no-output');
});

approvalTest('a real pending approval asks for input and opens only on request @workspace', async ({ page, instance, request }) => {
  routeMomo(instance.model);
  const approval = 'Prepare an approval fixture';
  instance.model.script({
    name: 'approval-probe',
    when: (input) => modelRequestMatchers(input).lastUserText.includes(approval) && !modelRequestMatchers(input).afterToolResults,
    reply: { type: 'toolCalls', calls: [{ name: 'write', args: { label: 'approval fixture', path: 'momo-approval-fixture.txt', content: 'approved' } }] }
  });
  instance.model.script({
    name: 'approval-result',
    when: (input) => modelRequestMatchers(input).hasToolResults,
    reply: { type: 'text', text: 'Approval confirmed.' }
  });

  await openMomoWithHistory(page, request, instance.frontend);
  const stream = page.locator('.super-momo-stream');
  const status = page.getByRole('region', { name: 'Current tasks', exact: true });
  await expect(stream.getByText('进度', { exact: true })).toHaveCount(12);
  await stream.evaluate(el => { el.scrollTop = 0; });
  await sendText(page, approval);
  const approvalCard = page.getByRole('region', { name: 'Waiting for approval', exact: true });
  await expect(status).toContainText('Needs your approval');
  await page.waitForResponse(response => response.url().includes('view=history') && response.ok());
  expect(await stream.evaluate(el => el.scrollTop)).toBeLessThan(5);
  await expect(approvalCard).not.toBeInViewport();
  await status.getByRole('button', { name: 'Review approval', exact: true }).click();
  await expect(approvalCard).toBeInViewport();
  await expect(approvalCard).toBeFocused();
  await approvalCard.getByRole('button', { name: 'Approve & continue', exact: true }).click();
  await expect(page.getByRole('article', { name: approval, exact: true })).toContainText('Approval confirmed.');
  await expect(status).toHaveCount(0);
  expect(instance.model.matched('approval-result')).toHaveLength(1);
});
