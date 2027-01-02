import { expect, test } from './support/fixtures';
import { openChat } from './support/actions';
import { modelRequestMatchers } from './support/model-service';

test('MOMO recommends, previews, refreshes and saves a routing shortlist @workspace', async ({ page, instance, request }) => {
  const api = `${instance.frontend}/molibot-api/api`;
  const agents = ['Market', 'Writing', 'Fitness', 'Research', 'Planning'];
  for (const name of agents) {
    const response = await request.put(`${api}/desktop/agents`, {
      data: { id: `momo-${name.toLowerCase()}`, name, description: `${name} specialist`, enabled: true }
    });
    expect(response.ok()).toBe(true);
  }
  const project = await request.post(`${api}/settings/projects`, {
    data: { name: 'Market Digest', createDirectory: true, instructions: 'PRIVATE_PROJECT_INSTRUCTIONS' }
  });
  expect(project.ok()).toBe(true);

  let marketGenerations = 0;
  let projectGenerations = 0;
  instance.model.script({
    name: 'momo-routing-profile',
    when: input => input.system.includes('Create a short routing profile'),
    reply: input => {
      const { id, existingLabel } = JSON.parse(modelRequestMatchers(input).lastUserText);
      if (input.system.includes("specialist Project")) {
        projectGenerations++;
        return { type: 'text', text: JSON.stringify({
          name: 'Digest project',
          description: projectGenerations === 1 ? 'Summarizes this project’s reports' : 'Updated project report summary',
          useWhen: 'This project’s reports are needed',
          avoidWhen: 'General market questions'
        }) };
      }
      const market = id === 'momo-market';
      if (market) marketGenerations++;
      return {
        type: 'text',
        text: market && marketGenerations === 2 ? '{}' : JSON.stringify({
          name: market && marketGenerations === 3 ? 'Market Analyst' : `${existingLabel} Agent`,
          description: `${existingLabel} scope`,
          useWhen: `Use for ${existingLabel} requests`,
          avoidWhen: 'General questions and private project data'
        })
      };
    }
  });

  await openChat(page);
  const utilityRail = () => page.getByRole('navigation', { name: 'Utility panels' });
  const openRouting = async () => {
    await page.getByRole('button', { name: 'MOMO', exact: true }).click();
    await utilityRail().getByRole('button', { name: 'Settings', exact: true }).click();
  };
  await openRouting();
  await utilityRail().getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Generate missing profiles', exact: true }).click();
  await expect(page.getByText('This project’s reports are needed')).toBeVisible();
  await page.getByRole('button', { name: 'Refresh profile · Market Digest', exact: true }).click();
  await expect(page.getByText('Updated project report summary')).toBeVisible();
  await utilityRail().getByRole('button', { name: 'Settings', exact: true }).click();
  const selected = page.getByRole('region', { name: 'Selected Agents', exact: true });
  const recommended = page.getByRole('region', { name: 'Recommended Agents', exact: true });
  const confirm = page.getByRole('button', { name: 'Confirm list', exact: true });
  await expect(page.getByRole('region', { name: 'Default Agent', exact: true }).getByText('Momo', { exact: true })).toBeVisible();
  await expect(recommended.getByRole('listitem')).toHaveCount(5);

  await recommended.getByRole('button', { name: 'Select · Market', exact: true }).click();
  await expect(selected.getByText('Market Agent', { exact: true })).toBeVisible();
  await expect(selected.getByText('Use for Market requests')).toBeVisible();
  await expect(selected.getByText('General questions and private project data')).toBeVisible();
  await expect.poll(async () => {
    const { config } = await (await request.get(`${api}/super-momo?view=config`)).json();
    return config.appRouting.confirmedAgentIds;
  }).toBeNull();

  await selected.getByRole('button', { name: 'Refresh profile · Market Agent' }).click();
  await expect(selected.getByRole('alert')).toContainText('The previous version is still available.');
  await expect(selected.getByText('Market Agent', { exact: true })).toBeVisible();
  await selected.getByRole('button', { name: 'Refresh profile · Market Agent' }).click();
  await expect(selected.getByText('Market Analyst', { exact: true })).toBeVisible();

  await recommended.getByRole('button', { name: 'Use recommendations' }).click();
  await expect(selected.getByRole('listitem')).toHaveCount(5);
  await expect(confirm).toBeEnabled();
  await selected.getByRole('button', { name: 'Remove · Fitness Agent' }).click();
  await page.getByRole('searchbox', { name: 'Search Agents' }).fill('UI Second');
  await page.getByRole('button', { name: 'Select · UI Second', exact: true }).click();
  await expect(selected.getByText('UI Second Agent', { exact: true })).toBeVisible();

  await utilityRail().getByRole('button', { name: 'Settings', exact: true }).click();
  await openRouting();
  await expect(selected.getByText('UI Second Agent', { exact: true })).toBeVisible();
  await expect(selected.getByText('Fitness Agent', { exact: true })).toHaveCount(0);
  await confirm.click();
  await expect(page.getByText('Agent list saved.', { exact: true })).toBeVisible();

  await page.getByRole('heading', { name: 'Agent routing', exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('momo-routing-settings.png') });
  await instance.stopService();
  await utilityRail().getByRole('button', { name: 'Settings', exact: true }).click();
  await openRouting();
  await expect(page.getByText(/Couldn't load MOMO settings|The local service is currently unavailable/)).toBeVisible();
  await instance.startService();
  await page.reload();
  const configRefresh = page.waitForResponse(response => response.url().endsWith('/api/super-momo?view=config') && response.ok());
  await openRouting();
  await configRefresh;
  await expect(selected.getByRole('listitem')).toHaveCount(5);
  await expect(selected.getByText('Market Analyst', { exact: true })).toBeVisible();
  await expect(selected.getByText('UI Second Agent', { exact: true })).toBeVisible();
  await expect(confirm).toBeDisabled();
  expect(marketGenerations).toBe(3);
  expect(projectGenerations).toBe(2);

  await page.setViewportSize({ width: 390, height: 780 });
  const collapse = page.getByRole('button', { name: 'Collapse sidebar', exact: true });
  if (await collapse.isVisible()) await collapse.click();
  await expect(confirm).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(utilityRail().getByRole('button', { name: 'Settings', exact: true })).toBeInViewport();
  await page.evaluate(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'molibot-desktop-locale', newValue: 'zh-CN' }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'molibot-desktop-appearance', newValue: 'dark' }));
  });
  await expect(page.locator('html')).toHaveAttribute('data-resolved-appearance', 'dark');
  await expect(page.getByRole('navigation', { name: '右侧工具面板' }).getByRole('button', { name: '设置', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: '确认名单', exact: true })).toBeInViewport();
  const narrowRoster = page.getByRole('region', { name: '选用名单', exact: true });
  await expect(narrowRoster.getByText('Market Analyst', { exact: true })).toBeInViewport();
  expect((await narrowRoster.boundingBox())?.width).toBeGreaterThan(240);
  await page.screenshot({ path: test.info().outputPath('momo-routing-settings-narrow.png') });
});
