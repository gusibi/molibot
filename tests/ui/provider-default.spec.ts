import { test, expect } from './support/fixtures';
import { openChat, openSettings } from './support/actions';

test('disabling the last text provider clears the default across service restarts @settings', async ({ page, request, instance }) => {
  const speech = await request.post(`${instance.endpoint}/api/desktop/providers`, {
    data: {
      id: 'speech-fixture', name: 'Speech Fixture', enabled: true, protocol: 'openai-compatible',
      baseUrl: instance.model.url, apiKey: 'speech-fixture-key', path: '/v1/audio/transcriptions',
      defaultModel: 'speech-fixture',
      models: [{ id: 'speech-fixture', enabled: true, tags: ['stt'], supportedRoles: ['user'] }]
    }
  });
  expect(speech.ok()).toBe(true);
  await instance.restartService();

  await openChat(page);
  await openSettings(page);
  const nav = page.getByRole('navigation', { name: 'Settings', exact: true });
  const providers = nav.getByRole('button', { name: 'Providers', exact: true });
  await providers.click();
  const defaultProvider = page.getByLabel('Default provider', { exact: true });
  await expect(defaultProvider).toHaveText('UI Test');
  await page.getByRole('tab', { name: 'Self-hosted providers', exact: true }).click();
  await page.getByRole('region', { name: 'Provider list', exact: true }).getByRole('button', { name: /UI Test/ }).click();
  const enabled = page.getByRole('checkbox', { name: 'Enable provider', exact: true });
  await expect(enabled).toBeChecked();
  await enabled.press('Space');
  await expect(enabled).not.toBeChecked();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Provider saved.', { exact: true })).toBeVisible();
  await expect(defaultProvider).toHaveText('—');
  await defaultProvider.click();
  await expect(page.getByRole('option')).toHaveText(['—']);
  await page.keyboard.press('Escape');

  await nav.getByRole('button', { name: 'General', exact: true }).click();
  await providers.click();
  await expect(defaultProvider).toHaveText('—');
  await instance.restartService();
  await expect(page.getByRole('img', { name: 'Molibot · Online', exact: true })).toBeVisible();
  await expect(defaultProvider).toHaveText('—');
  await page.reload();
  await openChat(page);
  await openSettings(page);
  await providers.click();
  await expect(defaultProvider).toHaveText('—');
});
