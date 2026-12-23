import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import type { TestServer } from './helpers/server';

const FIRST_RUN_TIME = new Date('2026-12-23T09:00:00Z');

async function openWeek(page: Page, server: TestServer): Promise<void> {
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/`);
  await expect(page).toHaveURL(/\/week\/2026-12-23$/);
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeVisible();
}

function sidebar(page: Page) {
  return page.getByRole('complementary', { name: 'Calendars and navigation' });
}

async function openSettings(page: Page) {
  const trigger = sidebar(page).getByRole('button', { name: 'Settings' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  return { trigger, dialog };
}

async function createEvent(server: TestServer, body: Record<string, unknown>): Promise<void> {
  const response = await fetch(`${server.baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify({ calendarId: 'personal', kind: 'timed', title: '', ...body }),
  });
  expect(response.status).toBe(201);
}

async function readSettings(server: TestServer): Promise<Record<string, unknown>> {
  const response = await fetch(`${server.baseUrl}/api/settings`);
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

test('opens from the sidebar with the current values, traps focus, and Escape returns focus to the opener', async ({
  page,
  server,
}) => {
  await openWeek(page, server);
  const { trigger, dialog } = await openSettings(page);

  await expect(dialog.getByLabel('Display timezone')).toHaveValue('UTC');
  await expect(dialog.getByLabel('Week start')).toHaveValue('monday');
  await expect(dialog.getByLabel('Clock format')).toHaveValue('24h');
  await expect(dialog.getByLabel('Default view')).toHaveValue('week');
  await expect(dialog.getByLabel('Display timezone')).toBeFocused();

  for (let index = 0; index < 12; index += 1) {
    await page.keyboard.press('Tab');
    const focusInside = await dialog.evaluate((element) =>
      element.contains(document.activeElement),
    );
    expect(focusInside).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  const topbarTrigger = page.getByRole('banner').getByRole('button', { name: 'Settings' });
  await topbarTrigger.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(topbarTrigger).toBeFocused();
});

test('Cancel discards edits and reopening shows the saved values', async ({ page, server }) => {
  await openWeek(page, server);
  const { dialog } = await openSettings(page);

  await dialog.getByLabel('Display timezone').fill('Asia/Tokyo');
  await dialog.getByLabel('Week start').selectOption('sunday');
  await dialog.getByLabel('Clock format').selectOption('12h');
  await dialog.getByLabel('Default view').selectOption('month');
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  await expect(dialog).toBeHidden();
  await expect(sidebar(page).getByText('UTC', { exact: true })).toBeVisible();
  const settings = (await (await fetch(`${server.baseUrl}/api/settings`)).json()) as Record<
    string,
    unknown
  >;
  expect(settings).toMatchObject({
    displayTimezone: 'UTC',
    weekStart: 'monday',
    timeFormat: '24h',
    defaultView: 'week',
  });

  const reopened = await openSettings(page);
  await expect(reopened.dialog.getByLabel('Display timezone')).toHaveValue('UTC');
  await expect(reopened.dialog.getByLabel('Week start')).toHaveValue('monday');
  await expect(reopened.dialog.getByLabel('Clock format')).toHaveValue('24h');
  await expect(reopened.dialog.getByLabel('Default view')).toHaveValue('week');
});

test('rejects an invalid display timezone inline without saving', async ({ page, server }) => {
  await openWeek(page, server);
  const { dialog } = await openSettings(page);

  await dialog.getByLabel('Display timezone').fill('Not/AZone');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog.getByRole('alert')).toContainText('valid IANA time zone');
  await expect(dialog.getByLabel('Display timezone')).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog).toBeVisible();
  expect((await readSettings(server)).displayTimezone).toBe('UTC');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(sidebar(page).getByText('UTC', { exact: true })).toBeVisible();
});

test('a valid display timezone applies immediately and persists across reloads and browsers', async ({
  page,
  server,
}) => {
  await createEvent(server, {
    title: 'Team sync',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await openWeek(page, server);
  await expect(page.locator('.now-line__label')).toHaveText('09:00');
  await expect(page.getByRole('button', { name: /Team sync 10:00 – 11:00/ })).toBeVisible();

  const { trigger, dialog } = await openSettings(page);
  await dialog.getByLabel('Display timezone').fill('Asia/Kolkata');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  await expect(sidebar(page).getByText('Asia/Kolkata', { exact: true })).toBeVisible();
  await expect(sidebar(page).getByText('GMT+5:30', { exact: true })).toBeVisible();
  await expect(page.locator('.now-line__label')).toHaveText('14:30');
  await expect(page.getByRole('button', { name: /Team sync 15:30 – 16:30/ })).toBeVisible();
  expect((await readSettings(server)).displayTimezone).toBe('Asia/Kolkata');

  await page.reload();
  await expect(sidebar(page).getByText('Asia/Kolkata', { exact: true })).toBeVisible();
  await expect(page.locator('.now-line__label')).toHaveText('14:30');

  const browser = page.context().browser();
  if (browser === null) {
    throw new Error('The test browser is not available.');
  }
  const otherContext = await browser.newContext({
    locale: 'en-US',
    timezoneId: 'America/New_York',
  });
  try {
    const otherPage = await otherContext.newPage();
    await otherPage.clock.install({ time: FIRST_RUN_TIME });
    await otherPage.goto(`${server.baseUrl}/`);
    await expect(otherPage).toHaveURL(/\/week\/2026-12-23$/);
    await expect(
      otherPage
        .getByRole('complementary', { name: 'Calendars and navigation' })
        .getByText('Asia/Kolkata', { exact: true }),
    ).toBeVisible();
    expect((await readSettings(server)).displayTimezone).toBe('Asia/Kolkata');
  } finally {
    await otherContext.close();
  }
});

test('changes the display timezone across a week boundary and moves today and the date range to the new zone', async ({
  page,
  server,
}) => {
  await page.clock.install({ time: new Date('2026-12-27T23:30:00Z') });
  await page.goto(`${server.baseUrl}/`);
  await expect(page).toHaveURL(/\/week\/2026-12-27$/);
  await expect(page.getByRole('heading', { name: /Dec 21.*27, 2026/ })).toBeVisible();
  await expect(page.locator('.now-line__label')).toHaveText('23:30');

  const { dialog } = await openSettings(page);
  await dialog.getByLabel('Display timezone').fill('Asia/Tokyo');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/week\/2026-12-28$/);
  await expect(page.getByRole('heading', { name: /Dec 28.*Jan 3, 2027/ })).toBeVisible();
  await expect(page.locator('.now-line__label')).toHaveText('08:30');
  await expect(page.locator('.week-day--today .week-day__number')).toHaveText('28');
});

test('changing week start immediately reflows the Week columns and Month grid', async ({
  page,
  server,
}) => {
  await openWeek(page, server);
  await expect(page.locator('.week-day__name')).toHaveText([
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
    'Sun',
  ]);

  const { dialog } = await openSettings(page);
  await dialog.getByLabel('Week start').selectOption('sunday');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.locator('.week-day__name')).toHaveText([
    'Sun',
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
  ]);
  await expect(page.locator('.week-day__number')).toHaveText([
    '20',
    '21',
    '22',
    '23',
    '24',
    '25',
    '26',
  ]);
  await expect(page.getByRole('heading', { name: /Dec 20.*26, 2026/ })).toBeVisible();
  expect((await readSettings(server)).weekStart).toBe('sunday');

  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page).toHaveURL(/\/month\/2026-12$/);
  await expect(page.locator('.month-weekday')).toHaveText([
    'Sun',
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
  ]);
  await expect(
    page.getByRole('button', { name: 'Open Sunday, November 29, 2026 in Day view' }),
  ).toBeVisible();

  await page.reload();
  await expect(page.locator('.month-weekday')).toHaveText([
    'Sun',
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
  ]);
});

test('changing the clock format immediately changes displayed times', async ({ page, server }) => {
  await createEvent(server, {
    title: 'Team sync',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await openWeek(page, server);
  await expect(page.locator('.now-line__label')).toHaveText('09:00');

  const { dialog } = await openSettings(page);
  await dialog.getByLabel('Clock format').selectOption('12h');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.locator('.now-line__label')).toHaveText('09:00 AM');
  await expect(page.getByRole('button', { name: /Team sync 10:00 AM – 11:00 AM/ })).toBeVisible();
  await expect(page.locator('.week-times__label').filter({ hasText: '9:00 AM' })).toHaveCount(0);
  await expect(page.locator('.week-times__label').filter({ hasText: '10:00 AM' })).toHaveCount(1);
  expect((await readSettings(server)).timeFormat).toBe('12h');

  await page.reload();
  await expect(page.locator('.now-line__label')).toHaveText('09:00 AM');
});

test('the event dialog uses the chosen clock format for timed start and end', async ({
  page,
  server,
}) => {
  await createEvent(server, {
    title: 'Team sync',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await openWeek(page, server);
  const { dialog: settingsDialog } = await openSettings(page);
  await settingsDialog.getByLabel('Clock format').selectOption('12h');
  await settingsDialog.getByRole('button', { name: 'Save' }).click();
  await expect(settingsDialog).toBeHidden();

  await page.getByRole('button', { name: /Team sync/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(dialog.getByLabel('Start date', { exact: true })).toHaveValue('2026-12-23');
  await expect(dialog.getByLabel('Start time', { exact: true })).toHaveValue('10:00 AM');
  await expect(dialog.getByLabel('End time', { exact: true })).toHaveValue('11:00 AM');
  await dialog.getByLabel('Start time', { exact: true }).fill('11:00 AM');
  await dialog.getByLabel('End time', { exact: true }).fill('12:00 PM');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  const response = await fetch(`${server.baseUrl}/api/events?from=2026-12-23&to=2026-12-24`);
  expect(response.status).toBe(200);
  const occurrences = (await response.json()) as {
    startUtc: string;
    endUtc: string;
  }[];
  expect(occurrences).toEqual([
    expect.objectContaining({
      startUtc: '2026-12-23T11:00:00.000Z',
      endUtc: '2026-12-23T12:00:00.000Z',
    }),
  ]);
});

test('changing the default view changes where the root route opens', async ({ page, server }) => {
  await openWeek(page, server);
  const { dialog } = await openSettings(page);

  await dialog.getByLabel('Default view').selectOption('month');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/week\/2026-12-23$/);
  expect((await readSettings(server)).defaultView).toBe('month');

  await page.goto(`${server.baseUrl}/`);
  await expect(page).toHaveURL(/\/month\/2026-12$/);
  await expect(page.getByRole('region', { name: 'Month view' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Month', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.reload();
  await expect(page).toHaveURL(/\/month\/2026-12$/);
});

test('keeps the dialog open with a message when saving fails, and Save retries', async ({
  page,
  server,
}) => {
  await openWeek(page, server);
  const { dialog } = await openSettings(page);

  let failNext = true;
  await page.route(
    (url) => url.pathname === '/api/settings',
    async (route) => {
      if (route.request().method() === 'PATCH' && failNext) {
        failNext = false;
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Settings could not be saved.' }),
        });
        return;
      }
      await route.continue();
    },
  );

  await dialog.getByLabel('Clock format').selectOption('12h');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog.getByRole('alert')).toContainText('Settings could not be saved.');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Clock format')).toHaveValue('12h');
  expect((await readSettings(server)).timeFormat).toBe('24h');

  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.now-line__label')).toHaveText('09:00 AM');
});

test('automated accessibility checks find no critical or serious issues', async ({
  page,
  server,
}) => {
  await openWeek(page, server);
  const { dialog } = await openSettings(page);

  const violations = (await new AxeBuilder({ page }).analyze()).violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
  expect(violations).toEqual([]);

  await dialog.getByLabel('Display timezone').fill('Not a zone');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  const errorViolations = (await new AxeBuilder({ page }).analyze()).violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
  expect(errorViolations).toEqual([]);
});
