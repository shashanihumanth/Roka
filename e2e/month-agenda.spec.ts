import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import type { TestServer } from './helpers/server';

const FIRST_RUN_TIME = new Date('2026-12-23T09:00:00Z');
const TODAY = '2026-12-23';

async function setSettings(server: TestServer, patch: Record<string, unknown>): Promise<void> {
  const response = await fetch(`${server.baseUrl}/api/settings`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(patch),
  });
  expect(response.status).toBe(200);
}

async function createEvent(server: TestServer, body: Record<string, unknown>): Promise<string> {
  const response = await fetch(`${server.baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify({ calendarId: 'personal', title: '', ...body }),
  });
  expect(response.status).toBe(201);
  const event = (await response.json()) as { id: string };
  return event.id;
}

async function createCalendar(server: TestServer, body: Record<string, unknown>): Promise<string> {
  const response = await fetch(`${server.baseUrl}/api/calendars`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  const calendar = (await response.json()) as { id: string };
  return calendar.id;
}

async function openMonth(page: Page, server: TestServer, month = '2026-12'): Promise<void> {
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/month/${month}`);
  await expect(page.getByRole('region', { name: 'Month view' })).toBeVisible();
}

async function openAgenda(page: Page, server: TestServer, date = TODAY): Promise<void> {
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/agenda/${date}`);
  await expect(page.getByRole('region', { name: 'Agenda view' })).toBeVisible();
}

function blockingViolations(
  violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'],
): unknown[] {
  return violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
}

test('the root opens today in the Month view when Month is the default view', async ({
  page,
  server,
}) => {
  await setSettings(server, { displayTimezone: 'UTC', defaultView: 'month' });
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/`);

  await expect(page).toHaveURL(/\/month\/2026-12$/);
  await expect(page.getByRole('region', { name: 'Month view' })).toBeVisible();
  await expect(
    page.getByRole('main').getByRole('heading', { name: 'December 2026' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Month', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(
    page.getByRole('main').getByRole('button', { name: 'Previous month' }),
  ).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: 'Next month' })).toBeVisible();
  await expect(page.getByRole('status').getByText('No events this month')).toBeVisible();
});

test('the root opens today in the Agenda view when Agenda is the default view', async ({
  page,
  server,
}) => {
  await setSettings(server, { displayTimezone: 'UTC', defaultView: 'agenda' });
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/`);

  await expect(page).toHaveURL(/\/agenda\/2026-12-23$/);
  await expect(page.getByRole('region', { name: 'Agenda view' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Dec 23, 2026.*Jan 21, 2027/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Agenda', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('status').getByText('Nothing coming up')).toBeVisible();
});

test('Month and Agenda routes redirect missing or invalid parameters to today', async ({
  page,
  server,
}) => {
  await setSettings(server, { displayTimezone: 'UTC' });
  await page.clock.install({ time: FIRST_RUN_TIME });

  await page.goto(`${server.baseUrl}/month`);
  await expect(page).toHaveURL(/\/month\/2026-12$/);
  await expect(
    page.getByRole('main').getByRole('heading', { name: 'December 2026' }),
  ).toBeVisible();

  await page.goto(`${server.baseUrl}/month/not-a-month`);
  await expect(page).toHaveURL(/\/month\/2026-12$/);

  await page.goto(`${server.baseUrl}/agenda`);
  await expect(page).toHaveURL(/\/agenda\/2026-12-23$/);
  await expect(page.getByRole('region', { name: 'Agenda view' })).toBeVisible();

  await page.goto(`${server.baseUrl}/agenda/not-a-date`);
  await expect(page).toHaveURL(/\/agenda\/2026-12-23$/);

  await page.goto(`${server.baseUrl}/month/2026-11`);
  await expect(
    page.getByRole('main').getByRole('heading', { name: 'November 2026' }),
  ).toBeVisible();
});

test('the four view tabs keep the view and selected date in the URL and history works', async ({
  page,
  server,
}) => {
  await setSettings(server, { displayTimezone: 'UTC' });
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/week/2026-12-23`);

  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page).toHaveURL(/\/month\/2026-12$/);
  await expect(page.getByRole('region', { name: 'Month view' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Month', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByRole('button', { name: 'Agenda', exact: true }).click();
  await expect(page).toHaveURL(/\/agenda\/2026-12-23$/);
  await expect(page.getByRole('region', { name: 'Agenda view' })).toBeVisible();

  await page.getByRole('button', { name: 'Day', exact: true }).click();
  await expect(page).toHaveURL(/\/day\/2026-12-23$/);
  await expect(page.getByRole('region', { name: 'Day time grid' })).toBeVisible();

  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page).toHaveURL(/\/week\/2026-12-23$/);
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/day\/2026-12-23$/);
  await expect(page.getByRole('region', { name: 'Day time grid' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/agenda\/2026-12-23$/);
  await expect(page.getByRole('region', { name: 'Agenda view' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/month\/2026-12$/);
  await expect(page.getByRole('region', { name: 'Month view' })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\/agenda\/2026-12-23$/);
});

test('Month and Agenda arrows, Today, and the mini month keep the view and move the date', async ({
  page,
  server,
}) => {
  await setSettings(server, { displayTimezone: 'UTC' });
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/month/2026-12`);

  await page.getByRole('main').getByRole('button', { name: 'Next month' }).click();
  await expect(page).toHaveURL(/\/month\/2027-01$/);
  await expect(page.getByRole('main').getByRole('heading', { name: 'January 2027' })).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Previous month' }).click();
  await expect(page).toHaveURL(/\/month\/2026-12$/);

  await page.getByRole('main').getByRole('button', { name: 'Next month' }).click();
  await page.getByRole('button', { name: 'Today' }).click();
  await expect(page).toHaveURL(/\/month\/2026-12$/);

  await page.goto(`${server.baseUrl}/month/2026-12`);
  const sidebar = page.getByRole('complementary', { name: 'Calendars and navigation' });
  await sidebar.getByRole('button', { name: 'Friday, January 1, 2027' }).click();
  await expect(page).toHaveURL(/\/month\/2027-01$/);
  await expect(page.getByRole('main').getByRole('heading', { name: 'January 2027' })).toBeVisible();

  await page.goto(`${server.baseUrl}/agenda/2026-11-01`);
  await page.getByRole('button', { name: 'Next 30 days' }).click();
  await expect(page).toHaveURL(/\/agenda\/2026-12-01$/);
  await page.getByRole('button', { name: 'Previous 30 days' }).click();
  await expect(page).toHaveURL(/\/agenda\/2026-11-01$/);
  await page.getByRole('button', { name: 'Today' }).click();
  await expect(page).toHaveURL(/\/agenda\/2026-12-23$/);
  await sidebar.getByRole('button', { name: 'Thursday, December 24, 2026' }).click();
  await expect(page).toHaveURL(/\/agenda\/2026-12-24$/);
});

test('Month view renders a six-week grid that follows the week start setting', async ({
  page,
  server,
}) => {
  await setSettings(server, { displayTimezone: 'UTC', weekStart: 'monday' });
  await openMonth(page, server);

  await expect(page.getByRole('button', { name: /^Open .* in Day view$/ })).toHaveCount(42);
  await expect(
    page.getByRole('button', { name: 'Open Monday, November 30, 2026 in Day view' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Open Sunday, January 10, 2027 in Day view' }),
  ).toBeVisible();
  await expect(page.locator('.month-weekday')).toHaveText([
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
    'Sun',
  ]);
  await expect(
    page.getByRole('button', { name: 'Open Wednesday, December 23, 2026 in Day view' }),
  ).toHaveAttribute('aria-current', 'date');
});

test('Month view follows a Sunday week start', async ({ page, server }) => {
  await setSettings(server, { displayTimezone: 'UTC', weekStart: 'sunday' });
  await openMonth(page, server);

  await expect(page.getByRole('button', { name: /^Open .* in Day view$/ })).toHaveCount(42);
  await expect(
    page.getByRole('button', { name: 'Open Sunday, November 29, 2026 in Day view' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Open Saturday, January 9, 2027 in Day view' }),
  ).toBeVisible();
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

test('Month view shows up to three chips per day with +N more, spanning all-day bars, midnight crossings, and no hidden calendars', async ({
  page,
  server,
}) => {
  await setSettings(server, { displayTimezone: 'UTC' });
  const healthId = await createCalendar(server, {
    name: 'Health',
    color: 'violet',
    visible: false,
  });
  await createEvent(server, {
    title: 'Weekly planning',
    kind: 'timed',
    startUtc: '2026-12-23T09:00:00.000Z',
    endUtc: '2026-12-23T10:00:00.000Z',
  });
  await createEvent(server, {
    title: 'Design review',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:30:00.000Z',
  });
  await createEvent(server, {
    title: 'Lunch with Ravi',
    kind: 'timed',
    startUtc: '2026-12-23T12:30:00.000Z',
    endUtc: '2026-12-23T13:30:00.000Z',
  });
  await createEvent(server, {
    title: 'Grocery run',
    kind: 'timed',
    startUtc: '2026-12-23T15:00:00.000Z',
    endUtc: '2026-12-23T16:00:00.000Z',
  });
  await createEvent(server, {
    title: 'Late plan',
    kind: 'timed',
    startUtc: '2026-12-22T23:00:00.000Z',
    endUtc: '2026-12-23T01:00:00.000Z',
  });
  await createEvent(server, {
    title: 'Winter break',
    kind: 'all_day',
    startDate: '2026-12-23',
    endDate: '2026-12-27',
  });
  await createEvent(server, {
    calendarId: healthId,
    title: 'Hidden yoga',
    kind: 'timed',
    startUtc: '2026-12-23T17:00:00.000Z',
    endUtc: '2026-12-23T18:00:00.000Z',
  });
  await openMonth(page, server);

  const december22 = page.locator('[data-date="2026-12-22"]');
  const december23 = page.locator('[data-date="2026-12-23"]');
  const december26 = page.locator('[data-date="2026-12-26"]');

  const winterBreak = page.getByRole('button', { name: /Winter break.*all day.*Personal/ });
  await expect(winterBreak).toHaveCount(1);
  await expect(winterBreak).toBeVisible();
  await expect(
    december23.getByRole('button', { name: /Weekly planning.*09:00 – 10:00.*Personal/ }),
  ).toBeVisible();
  await expect(december23.getByRole('button', { name: /Design review/ })).toHaveCount(0);
  await expect(december23.getByRole('button', { name: /Lunch with Ravi/ })).toHaveCount(0);
  await expect(december23.getByRole('button', { name: /Grocery run/ })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: '+3 more events on Wednesday, December 23, 2026' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /Hidden yoga/ })).toHaveCount(0);

  await expect(december22.getByRole('button', { name: /Late plan/ })).toBeVisible();
  await expect(december23.getByRole('button', { name: /Late plan/ })).toBeVisible();

  const barBox = await winterBreak.boundingBox();
  const startBox = await december23.boundingBox();
  const endBox = await december26.boundingBox();
  if (barBox === null || startBox === null || endBox === null) {
    throw new Error('The all-day span or its day cells are not rendered.');
  }
  expect(barBox.x).toBeGreaterThanOrEqual(startBox.x);
  expect(barBox.x).toBeLessThan(startBox.x + 12);
  expect(barBox.x + barBox.width).toBeLessThanOrEqual(endBox.x + endBox.width);
  expect(barBox.x + barBox.width).toBeGreaterThan(endBox.x + endBox.width - 12);

  await december23.getByRole('button', { name: /Weekly planning/ }).click();
  const editDialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(editDialog.getByLabel('Title', { exact: true })).toHaveValue('Weekly planning');
  await editDialog.getByRole('button', { name: 'Cancel' }).click();

  await winterBreak.click();
  const allDayDialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(allDayDialog.getByLabel('Title', { exact: true })).toHaveValue('Winter break');
  await allDayDialog.getByRole('button', { name: 'Cancel' }).click();

  await page
    .getByRole('button', { name: '+3 more events on Wednesday, December 23, 2026' })
    .click();
  await expect(page).toHaveURL(/\/day\/2026-12-23$/);
  await expect(page.getByRole('region', { name: 'Day time grid' })).toBeVisible();
});

test('clicking a day number or an empty area of a Month cell opens that date in Day view', async ({
  page,
  server,
}) => {
  await setSettings(server, { displayTimezone: 'UTC' });
  await openMonth(page, server);

  await page.getByRole('button', { name: 'Open Thursday, December 24, 2026 in Day view' }).click();
  await expect(page).toHaveURL(/\/day\/2026-12-24$/);
  await expect(page.getByRole('region', { name: 'Day time grid' })).toBeVisible();

  await page.goto(`${server.baseUrl}/month/2026-12`);
  await expect(page.getByRole('region', { name: 'Month view' })).toBeVisible();
  const cell = page.locator('[data-date="2026-12-24"]');
  const box = await cell.boundingBox();
  if (box === null) {
    throw new Error('The Month day cell is not rendered.');
  }
  await page.mouse.click(box.x + box.width - 12, box.y + box.height - 12);
  await expect(page).toHaveURL(/\/day\/2026-12-24$/);
  await expect(page.getByRole('region', { name: 'Day time grid' })).toBeVisible();
});

test('Month view shows an empty state when the month has no events', async ({ page, server }) => {
  await setSettings(server, { displayTimezone: 'UTC' });
  await openMonth(page, server);

  await expect(page.getByRole('status').getByText('No events this month')).toBeVisible();
});

test('Agenda view lists occurrences from the selected date for 30 days, grouped by day, without hidden calendars', async ({
  page,
  server,
}) => {
  await setSettings(server, { displayTimezone: 'UTC' });
  const healthId = await createCalendar(server, {
    name: 'Health',
    color: 'violet',
    visible: false,
  });
  await createEvent(server, {
    title: 'Today plan',
    kind: 'timed',
    startUtc: '2026-12-23T09:00:00.000Z',
    endUtc: '2026-12-23T10:00:00.000Z',
  });
  await createEvent(server, {
    title: 'Tomorrow plan',
    kind: 'timed',
    startUtc: '2026-12-24T10:00:00.000Z',
    endUtc: '2026-12-24T11:00:00.000Z',
  });
  await createEvent(server, {
    title: 'Winter break',
    kind: 'all_day',
    startDate: '2026-12-24',
    endDate: '2026-12-27',
  });
  await createEvent(server, {
    title: 'Before start',
    kind: 'timed',
    startUtc: '2026-12-22T23:00:00.000Z',
    endUtc: '2026-12-23T01:00:00.000Z',
  });
  await createEvent(server, {
    title: 'Last day plan',
    kind: 'timed',
    startUtc: '2027-01-21T16:00:00.000Z',
    endUtc: '2027-01-21T17:00:00.000Z',
  });
  await createEvent(server, {
    title: 'Too far plan',
    kind: 'timed',
    startUtc: '2027-01-22T09:00:00.000Z',
    endUtc: '2027-01-22T10:00:00.000Z',
  });
  await createEvent(server, {
    calendarId: healthId,
    title: 'Hidden yoga',
    kind: 'timed',
    startUtc: '2026-12-23T17:00:00.000Z',
    endUtc: '2026-12-23T18:00:00.000Z',
  });
  await openAgenda(page, server);

  await expect(page.getByRole('heading', { name: /Dec 23, 2026.*Jan 21, 2027/ })).toBeVisible();

  const december23Group = page.getByRole('region', { name: 'Wednesday, December 23, 2026' });
  const december24Group = page.getByRole('region', { name: 'Thursday, December 24, 2026' });
  const january21Group = page.getByRole('region', { name: 'Thursday, January 21, 2027' });
  await expect(
    december23Group.getByRole('button', { name: /Today plan.*09:00 – 10:00/ }),
  ).toBeVisible();
  await expect(
    december24Group.getByRole('button', { name: /Tomorrow plan.*10:00 – 11:00/ }),
  ).toBeVisible();
  await expect(
    december24Group.getByRole('button', { name: /Winter break.*all day/ }),
  ).toBeVisible();
  await expect(
    january21Group.getByRole('button', { name: /Last day plan.*16:00 – 17:00/ }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /Too far plan/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Before start/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Hidden yoga/ })).toHaveCount(0);

  await december23Group.getByRole('button', { name: /Today plan/ }).click();
  const editDialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(editDialog.getByLabel('Title', { exact: true })).toHaveValue('Today plan');
  await editDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(editDialog).toBeHidden();
});

test('Agenda view shows an empty state when nothing is coming up', async ({ page, server }) => {
  await setSettings(server, { displayTimezone: 'UTC' });
  await openAgenda(page, server);

  await expect(page.getByRole('status').getByText('Nothing coming up')).toBeVisible();
});

test('automated accessibility checks find no critical or serious issues in the Month and Agenda views', async ({
  page,
  server,
}) => {
  await setSettings(server, { displayTimezone: 'UTC' });
  await createEvent(server, {
    title: 'Weekly planning',
    kind: 'timed',
    startUtc: '2026-12-23T09:00:00.000Z',
    endUtc: '2026-12-23T10:00:00.000Z',
  });
  await createEvent(server, {
    title: 'Winter break',
    kind: 'all_day',
    startDate: '2026-12-23',
    endDate: '2026-12-27',
  });
  await createEvent(server, {
    title: 'Late plan',
    kind: 'timed',
    startUtc: '2026-12-22T23:00:00.000Z',
    endUtc: '2026-12-23T01:00:00.000Z',
  });

  await openMonth(page, server);
  await expect(page.getByRole('button', { name: /Winter break/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Weekly planning/ })).toBeVisible();

  const monthResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(monthResults.violations)).toEqual([]);

  await page.getByRole('button', { name: /Weekly planning/ }).click();
  await expect(page.getByRole('dialog', { name: 'Edit event' })).toBeVisible();
  const monthDialogResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(monthDialogResults.violations)).toEqual([]);
  await page
    .getByRole('dialog', { name: 'Edit event' })
    .getByRole('button', { name: 'Cancel' })
    .click();

  await page.goto(`${server.baseUrl}/agenda/2026-12-23`);
  await expect(page.getByRole('button', { name: /Weekly planning/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Winter break/ })).toBeVisible();

  const agendaResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(agendaResults.violations)).toEqual([]);
});
