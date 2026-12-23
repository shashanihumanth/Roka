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

async function openDay(page: Page, server: TestServer, date = TODAY): Promise<void> {
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/day/${date}`);
  await expect(page.getByRole('region', { name: 'Day time grid' })).toBeVisible();
}

async function clickDaySlot(page: Page, hour: number, minute = 0): Promise<void> {
  const box = await page.locator('.week-column').boundingBox();
  if (box === null) {
    throw new Error('The day column is not rendered.');
  }
  await page.mouse.click(
    box.x + box.width / 2,
    box.y + ((hour * 60 + minute) / (24 * 60)) * box.height,
  );
}

test('the root opens today in the Day view when Day is the default view', async ({
  page,
  server,
}) => {
  await setSettings(server, { displayTimezone: 'UTC', defaultView: 'day' });
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/`);

  await expect(page).toHaveURL(/\/day\/2026-12-23$/);
  await expect(page.getByRole('region', { name: 'Day time grid' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dec 23, 2026' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Day', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Week', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByText('No events on this day')).toBeVisible();
});

test('Day view navigation keeps the selected date and view in the URL and follows history', async ({
  page,
  server,
}) => {
  await openDay(page, server);

  await page.getByRole('button', { name: 'Previous day' }).click();
  await expect(page).toHaveURL(/\/day\/2026-12-22$/);
  await expect(page.getByRole('heading', { name: 'Dec 22, 2026' })).toBeVisible();

  await page.getByRole('button', { name: 'Next day' }).click();
  await expect(page).toHaveURL(/\/day\/2026-12-23$/);

  const sidebar = page.getByRole('complementary', { name: 'Calendars and navigation' });
  await sidebar.getByRole('button', { name: 'Thursday, December 24, 2026' }).click();
  await expect(page).toHaveURL(/\/day\/2026-12-24$/);
  await expect(page.getByRole('heading', { name: 'Dec 24, 2026' })).toBeVisible();

  await page.getByRole('button', { name: 'Today' }).click();
  await expect(page).toHaveURL(/\/day\/2026-12-23$/);

  await page.goBack();
  await expect(page).toHaveURL(/\/day\/2026-12-24$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/day\/2026-12-23$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/day\/2026-12-24$/);

  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page).toHaveURL(/\/week\/2026-12-24$/);
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeVisible();

  await page.getByRole('button', { name: 'Day', exact: true }).click();
  await expect(page).toHaveURL(/\/day\/2026-12-24$/);
  await expect(page.getByRole('region', { name: 'Day time grid' })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/week\/2026-12-24$/);
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeVisible();
});

test('deep links open the same view and date, and date-less routes open today', async ({
  page,
  server,
}) => {
  await page.clock.install({ time: FIRST_RUN_TIME });

  await page.goto(`${server.baseUrl}/week/2026-12-24`);
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Dec 21.*27, 2026/ })).toBeVisible();
  await expect(page.locator('.week-day--today .week-day__number')).toHaveAttribute(
    'aria-current',
    'date',
  );
  await expect(page.locator('.week-day--today .week-day__number')).toHaveText('23');

  await page.goto(`${server.baseUrl}/day/2026-12-24`);
  await expect(page.getByRole('region', { name: 'Day time grid' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dec 24, 2026' })).toBeVisible();
  await expect(page.locator('.week-day--today')).toHaveCount(0);

  await page.goto(`${server.baseUrl}/day`);
  await expect(page).toHaveURL(/\/day\/2026-12-23$/);
  await expect(page.getByRole('heading', { name: 'Dec 23, 2026' })).toBeVisible();

  await page.goto(`${server.baseUrl}/week`);
  await expect(page).toHaveURL(/\/week\/2026-12-23$/);

  await page.goto(`${server.baseUrl}/day/not-a-date`);
  await expect(page).toHaveURL(/\/day\/2026-12-23$/);
});

test('the Day view lays out timed, overlapping, overnight, and all-day events', async ({
  page,
  server,
}) => {
  await createEvent(server, {
    title: 'Weekly planning',
    kind: 'timed',
    startUtc: '2026-12-23T09:00:00.000Z',
    endUtc: '2026-12-23T10:00:00.000Z',
  });
  await createEvent(server, {
    title: 'Design review',
    kind: 'timed',
    startUtc: '2026-12-23T09:30:00.000Z',
    endUtc: '2026-12-23T10:30:00.000Z',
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
    title: 'Next day only',
    kind: 'timed',
    startUtc: '2026-12-24T09:00:00.000Z',
    endUtc: '2026-12-24T10:00:00.000Z',
  });
  await openDay(page, server);

  const column = page.locator('.week-column');
  await expect(column.getByRole('button', { name: /Weekly planning 09:00 – 10:00/ })).toBeVisible();
  await expect(column.getByRole('button', { name: /Design review 09:30 – 10:30/ })).toBeVisible();
  await expect(column.getByRole('button', { name: /Late plan 23:00 – 01:00/ })).toBeVisible();
  await expect(column.getByRole('button', { name: /Next day only/ })).toHaveCount(0);

  const weekly = column.getByRole('button', { name: /Weekly planning/ });
  const design = column.getByRole('button', { name: /Design review/ });
  const weeklyBox = await weekly.boundingBox();
  const designBox = await design.boundingBox();
  const columnBox = await column.boundingBox();
  if (weeklyBox === null || designBox === null || columnBox === null) {
    throw new Error('Overlapping events or the day column are not rendered.');
  }
  expect(Math.abs(weeklyBox.x - designBox.x)).toBeGreaterThan(10);
  expect(weeklyBox.width).toBeLessThan(columnBox.width * 0.6);
  expect(designBox.width).toBeLessThan(columnBox.width * 0.6);

  const overnight = column.getByRole('button', { name: /Late plan/ });
  const overnightBox = await overnight.boundingBox();
  if (overnightBox === null) {
    throw new Error('The overnight event is not rendered.');
  }
  expect(overnightBox.height).toBeLessThan(100);

  const allDay = page.getByRole('button', { name: /Winter break.*all day/ });
  await expect(allDay).toBeVisible();

  await weekly.click();
  const editDialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(editDialog.getByLabel('Title', { exact: true })).toHaveValue('Weekly planning');
  await editDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(editDialog).toBeHidden();

  await allDay.click();
  const allDayDialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(allDayDialog.getByLabel('Start date', { exact: true })).toHaveValue('2026-12-23');
  await expect(allDayDialog.getByLabel('End date', { exact: true })).toHaveValue('2026-12-26');
});

test('clicking an empty Day slot opens a prefilled dialog and saving shows the event there', async ({
  page,
  server,
}) => {
  await openDay(page, server);

  await clickDaySlot(page, 10);

  const dialog = page.getByRole('dialog', { name: 'New event' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Start date', { exact: true })).toHaveValue('2026-12-23');
  await expect(dialog.getByLabel('Start time', { exact: true })).toHaveValue('10:00');
  await expect(dialog.getByLabel('End date', { exact: true })).toHaveValue('2026-12-23');
  await expect(dialog.getByLabel('End time', { exact: true })).toHaveValue('11:00');

  await dialog.getByLabel('Title', { exact: true }).fill('Lunch with team');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /Lunch with team 10:00 – 11:00/ })).toBeVisible();
  await expect(page.getByText('No events on this day')).toBeHidden();

  const response = await fetch(`${server.baseUrl}/api/events?from=2026-12-23&to=2026-12-24`);
  await expect(response.json()).resolves.toEqual([
    expect.objectContaining({
      title: 'Lunch with team',
      kind: 'timed',
      startUtc: '2026-12-23T10:00:00.000Z',
      endUtc: '2026-12-23T11:00:00.000Z',
    }),
  ]);
});

test('today is highlighted and the current-time line advances every minute in Day and Week', async ({
  page,
  server,
}) => {
  await openDay(page, server);

  await expect(page.locator('.week-day--today .week-day__number')).toHaveText('23');
  await expect(page.locator('.week-day--today .week-day__number')).toHaveAttribute(
    'aria-current',
    'date',
  );
  await expect(page.locator('.now-line__label')).toHaveText('09:00');

  await page.clock.runFor(60_000);
  await expect(page.locator('.now-line__label')).toHaveText('09:01');

  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page).toHaveURL(/\/week\/2026-12-23$/);
  await expect(page.locator('.week-day--today .week-day__number')).toHaveText('23');
  await expect(page.locator('.week-day--today .week-day__number')).toHaveAttribute(
    'aria-current',
    'date',
  );
  await expect(page.locator('.now-line__label')).toHaveText('09:01');

  await page.clock.runFor(60_000);
  await expect(page.locator('.now-line__label')).toHaveText('09:02');
});

test('Week columns follow the week start setting', async ({ page, server }) => {
  await setSettings(server, { weekStart: 'sunday' });
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/week/2026-12-23`);

  await expect(page.getByRole('heading', { name: /Dec 20.*26, 2026/ })).toBeVisible();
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
  await expect(page.locator('.week-column')).toHaveCount(7);
});

test('times follow the clock format and display timezone, and hidden calendars leave both views', async ({
  page,
  server,
}) => {
  await setSettings(server, { displayTimezone: 'Asia/Kolkata', timeFormat: '12h' });
  const workId = await createCalendar(server, { name: 'Work', color: 'green' });
  const healthId = await createCalendar(server, {
    name: 'Health',
    color: 'violet',
    visible: false,
  });
  await createEvent(server, {
    calendarId: workId,
    title: 'Morning sync',
    kind: 'timed',
    startUtc: '2026-12-23T03:30:00.000Z',
    endUtc: '2026-12-23T04:30:00.000Z',
  });
  await createEvent(server, {
    calendarId: healthId,
    title: 'Hidden yoga',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await openDay(page, server);

  await expect(page.locator('.week-times__label').filter({ hasText: '9:00 AM' })).toHaveCount(1);
  await expect(
    page.getByRole('button', { name: /Morning sync 09:00 AM – 10:00 AM/ }),
  ).toBeVisible();
  await expect(page.locator('.now-line__label')).toHaveText('02:30 PM');
  await expect(page.getByRole('button', { name: /Hidden yoga/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page).toHaveURL(/\/week\/2026-12-23$/);
  await expect(
    page.getByRole('button', { name: /Morning sync 09:00 AM – 10:00 AM/ }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /Hidden yoga/ })).toHaveCount(0);
});

test('the routed date is interpreted in the display timezone', async ({ page, server }) => {
  await setSettings(server, { displayTimezone: 'Asia/Kolkata' });
  await createEvent(server, {
    title: 'Early in Kolkata',
    kind: 'timed',
    startUtc: '2026-12-22T20:00:00.000Z',
    endUtc: '2026-12-22T21:00:00.000Z',
  });
  await createEvent(server, {
    title: 'Next day in Kolkata',
    kind: 'timed',
    startUtc: '2026-12-23T20:00:00.000Z',
    endUtc: '2026-12-23T21:00:00.000Z',
  });
  await openDay(page, server);

  await expect(page.getByRole('button', { name: /Early in Kolkata 01:30 – 02:30/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Next day in Kolkata/ })).toHaveCount(0);
});

test('the root opens today in the display timezone', async ({ page, server }) => {
  await setSettings(server, { displayTimezone: 'America/New_York' });
  await page.clock.install({ time: new Date('2026-12-23T02:00:00Z') });
  await page.goto(`${server.baseUrl}/`);

  await expect(page).toHaveURL(/\/week\/2026-12-22$/);
  await expect(page.locator('.week-day--today .week-day__number')).toHaveText('22');
});

test('events crossing the Week range boundary appear on their visible portion', async ({
  page,
  server,
}) => {
  await createEvent(server, {
    title: 'Boundary plan',
    kind: 'timed',
    startUtc: '2026-12-20T23:00:00.000Z',
    endUtc: '2026-12-21T01:00:00.000Z',
  });
  await createEvent(server, {
    title: 'Boundary break',
    kind: 'all_day',
    startDate: '2026-12-20',
    endDate: '2026-12-22',
  });
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/week/2026-12-23`);

  const monday = page.locator('.week-column').first();
  const boundary = monday.getByRole('button', { name: /Boundary plan 23:00 – 01:00/ });
  await expect(boundary).toBeVisible();
  const boundaryBox = await boundary.boundingBox();
  if (boundaryBox === null) {
    throw new Error('The boundary event is not rendered.');
  }
  expect(boundaryBox.height).toBeLessThan(100);
  await expect(page.getByRole('button', { name: /Boundary break.*all day/ })).toBeVisible();
});

test('automated accessibility checks find no critical or serious issues in the Day view', async ({
  page,
  server,
}) => {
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
    endDate: '2026-12-26',
  });
  await openDay(page, server);
  await expect(page.getByRole('button', { name: /Weekly planning/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Winter break/ })).toBeVisible();

  const viewResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(viewResults.violations)).toEqual([]);

  await page.getByRole('button', { name: 'New event' }).click();
  await expect(page.getByRole('dialog', { name: 'New event' })).toBeVisible();

  const dialogResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(dialogResults.violations)).toEqual([]);
});

function blockingViolations(
  violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'],
): unknown[] {
  return violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
}
