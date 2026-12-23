import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures';

const FIRST_RUN_TIME = new Date('2026-12-23T09:00:00Z');

async function openFirstRun(
  page: import('@playwright/test').Page,
  server: import('./helpers/server').TestServer,
): Promise<void> {
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/`);
  await expect(page).toHaveURL(/\/week\/2026-12-23$/);
  await expect(page.getByText('No events this week')).toBeVisible();
}

test('first run shows the calendar shell with the seeded Personal calendar and an empty Week view', async ({
  page,
  server,
}) => {
  await openFirstRun(page, server);

  const banner = page.getByRole('banner');
  await expect(page.getByRole('heading', { level: 1, name: 'Roka' })).toBeVisible();
  await expect(banner.getByRole('button', { name: 'Search events' })).toBeVisible();
  await expect(banner.getByRole('button', { name: 'New event' })).toBeVisible();
  await expect(banner.getByRole('button', { name: 'Settings' })).toBeVisible();

  const sidebar = page.getByRole('complementary', { name: 'Calendars and navigation' });
  await expect(sidebar.getByRole('heading', { name: 'December 2026' })).toBeVisible();
  await expect(
    sidebar.getByRole('button', { name: 'Wednesday, December 23, 2026' }),
  ).toHaveAttribute('aria-current', 'date');
  await expect(sidebar.getByRole('heading', { name: 'Calendars' })).toBeVisible();
  await expect(sidebar.getByText('Personal', { exact: true })).toBeVisible();
  await expect(sidebar.getByText('Visible', { exact: true })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'Import .ics' })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'Export' })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'Settings' })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'About' })).toBeVisible();

  await expect(page.getByRole('button', { name: 'Today' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Previous week' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next week' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Dec 21.*27, 2026/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Week', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  for (const label of ['Day', 'Month', 'Agenda']) {
    await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
  }

  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeVisible();
  await expect(page.getByRole('status').getByText('No events this week')).toBeVisible();
});

test('Today, the arrows, and the mini month keep the selected week in the URL', async ({
  page,
  server,
}) => {
  await openFirstRun(page, server);

  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page).toHaveURL(/\/week\/2026-12-30$/);
  await expect(page.getByRole('heading', { name: /Dec 28.*Jan 3, 2027/ })).toBeVisible();

  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(page).toHaveURL(/\/week\/2026-12-23$/);

  await page.getByRole('button', { name: 'Thursday, December 24, 2026' }).click();
  await expect(page).toHaveURL(/\/week\/2026-12-24$/);

  await page.getByRole('button', { name: 'Today' }).click();
  await expect(page).toHaveURL(/\/week\/2026-12-23$/);

  await page.goBack();
  await expect(page).toHaveURL(/\/week\/2026-12-24$/);
});

test('the built app requests nothing outside its own origin', async ({ page, server }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    requests.push(request.url());
  });

  await openFirstRun(page, server);

  const origin = new URL(server.baseUrl).origin;
  const externalRequests = requests.filter((url) => {
    const parsed = new URL(url);
    return parsed.protocol.startsWith('http') && parsed.origin !== origin;
  });
  expect(externalRequests).toEqual([]);

  const paths = requests.map((url) => new URL(url).pathname);
  expect(paths).toContain('/api/settings');
  expect(paths).toContain('/api/calendars');
});

test('automated accessibility checks find no critical or serious issues', async ({
  page,
  server,
}) => {
  await openFirstRun(page, server);

  const results = await new AxeBuilder({ page }).analyze();
  const blocking = results.violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
  expect(blocking).toEqual([]);
});
