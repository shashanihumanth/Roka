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

async function createEvent(server: TestServer, body: Record<string, unknown>): Promise<string> {
  const response = await fetch(`${server.baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  const event = (await response.json()) as { id: string };
  return event.id;
}

async function clickSlot(page: Page, columnIndex: number, hour: number, minute = 0): Promise<void> {
  const box = await page.locator('.week-column').nth(columnIndex).boundingBox();
  if (box === null) {
    throw new Error('The week column is not rendered.');
  }
  const x = box.x + box.width / 2;
  const y = box.y + ((hour * 60 + minute) / (24 * 60)) * box.height;
  await page.mouse.click(x, y);
}

test('clicking an empty slot opens a one-hour event dialog and saving shows the event', async ({
  page,
  server,
}) => {
  await openWeek(page, server);

  await clickSlot(page, 2, 10);

  const dialog = page.getByRole('dialog', { name: 'New event' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Start date', { exact: true })).toHaveValue('2026-12-23');
  await expect(dialog.getByLabel('Start time', { exact: true })).toHaveValue('10:00');
  await expect(dialog.getByLabel('End date', { exact: true })).toHaveValue('2026-12-23');
  await expect(dialog.getByLabel('End time', { exact: true })).toHaveValue('11:00');

  await dialog.getByLabel('Title', { exact: true }).fill('Design review');
  await dialog.getByLabel('Location', { exact: true }).fill('Studio');
  await dialog.getByLabel('Description', { exact: true }).fill('Bring the sketches');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /Design review 10:00 – 11:00/ })).toBeVisible();
  await expect(page.getByText('No events this week')).toBeHidden();
});

test('an empty title renders as "(No title)"', async ({ page, server }) => {
  await openWeek(page, server);

  await page.getByRole('button', { name: 'New event' }).click();
  const dialog = page.getByRole('dialog', { name: 'New event' });
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /\(No title\) 10:00 – 11:00/ })).toBeVisible();
});

test('editing an event keeps focus in the dialog, closes on Escape, and returns focus to its opener', async ({
  page,
  server,
}) => {
  await createEvent(server, {
    calendarId: 'personal',
    title: 'Grocery run',
    kind: 'timed',
    startUtc: '2026-12-23T13:00:00.000Z',
    endUtc: '2026-12-23T14:00:00.000Z',
  });
  await openWeek(page, server);

  const eventButton = page.getByRole('button', { name: /Grocery run/ });
  await eventButton.click();
  const dialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Title', { exact: true })).toHaveValue('Grocery run');

  for (let index = 0; index < 20; index += 1) {
    await page.keyboard.press('Tab');
    const focusIsInside = await page.evaluate(
      () => document.activeElement?.closest('[role="dialog"]') !== null,
    );
    expect(focusIsInside).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(eventButton).toBeFocused();

  await eventButton.click();
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Title', { exact: true }).fill('Grocery run updated');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /Grocery run updated/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Grocery run 13:00/ })).toHaveCount(0);
});

test('creates a multi-day all-day event that spans the all-day row', async ({ page, server }) => {
  await openWeek(page, server);

  await page.getByRole('button', { name: 'New event' }).click();
  const dialog = page.getByRole('dialog', { name: 'New event' });
  await dialog.getByRole('switch', { name: 'All day' }).click();
  await expect(dialog.getByRole('switch', { name: 'All day' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await dialog.getByLabel('Start date', { exact: true }).fill('2026-12-24');
  await dialog.getByLabel('End date', { exact: true }).fill('2026-12-26');
  await dialog.getByLabel('Title', { exact: true }).fill('Winter break');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog).toBeHidden();
  const bar = page.getByRole('button', { name: /Winter break.*all day/ });
  await expect(bar).toBeVisible();
  const barBox = await bar.boundingBox();
  const columnBox = await page.locator('.week-column').nth(0).boundingBox();
  if (barBox === null || columnBox === null) {
    throw new Error('The all-day bar or week column is not rendered.');
  }
  expect(barBox.width).toBeGreaterThan(columnBox.width * 2.5);

  await bar.click();
  const editDialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(editDialog.getByLabel('Start date', { exact: true })).toHaveValue('2026-12-24');
  await expect(editDialog.getByLabel('End date', { exact: true })).toHaveValue('2026-12-26');
  await editDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(editDialog).toBeHidden();
});

async function setDisplayTimezone(server: TestServer, displayTimezone: string): Promise<void> {
  const response = await fetch(`${server.baseUrl}/api/settings`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify({ displayTimezone }),
  });
  expect(response.status).toBe(200);
}

test('a timed event keeps its event timezone when edited away from the display timezone', async ({
  page,
  server,
}) => {
  await setDisplayTimezone(server, 'Asia/Kolkata');
  const eventId = await createEvent(server, {
    calendarId: 'personal',
    title: 'Late call',
    kind: 'timed',
    startUtc: '2026-12-23T05:00:00.000Z',
    endUtc: '2026-12-23T06:00:00.000Z',
  });
  await setDisplayTimezone(server, 'America/New_York');
  await openWeek(page, server);

  const eventButton = page.getByRole('button', { name: /Late call 00:00 – 01:00/ });
  await expect(eventButton).toBeVisible();
  await eventButton.click();

  const dialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(dialog.getByLabel('Start date', { exact: true })).toHaveValue('2026-12-23');
  await expect(dialog.getByLabel('Start time', { exact: true })).toHaveValue('10:30');
  await expect(dialog.getByLabel('End date', { exact: true })).toHaveValue('2026-12-23');
  await expect(dialog.getByLabel('End time', { exact: true })).toHaveValue('11:30');
  await expect(dialog.getByText('Times are in Asia/Kolkata, the event time zone.')).toBeVisible();

  await dialog.getByLabel('Title', { exact: true }).fill('Late call updated');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  const response = await fetch(`${server.baseUrl}/api/events/${eventId}`);
  await expect(response.json()).resolves.toMatchObject({
    title: 'Late call updated',
    startUtc: '2026-12-23T05:00:00.000Z',
    endUtc: '2026-12-23T06:00:00.000Z',
    timezone: 'Asia/Kolkata',
  });
});

test('lays overlapping timed events side by side and splits an event across midnight', async ({
  page,
  server,
}) => {
  await createEvent(server, {
    calendarId: 'personal',
    title: 'Overlap A',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await createEvent(server, {
    calendarId: 'personal',
    title: 'Overlap B',
    kind: 'timed',
    startUtc: '2026-12-23T10:30:00.000Z',
    endUtc: '2026-12-23T11:30:00.000Z',
  });
  await createEvent(server, {
    calendarId: 'personal',
    title: 'Late plan',
    kind: 'timed',
    startUtc: '2026-12-22T23:00:00.000Z',
    endUtc: '2026-12-23T01:00:00.000Z',
  });
  await openWeek(page, server);

  const wednesday = page.locator('.week-column').nth(2);
  const overlapA = wednesday.getByRole('button', { name: /Overlap A/ });
  const overlapB = wednesday.getByRole('button', { name: /Overlap B/ });
  await expect(overlapA).toBeVisible();
  await expect(overlapB).toBeVisible();
  const boxA = await overlapA.boundingBox();
  const boxB = await overlapB.boundingBox();
  const columnBox = await wednesday.boundingBox();
  if (boxA === null || boxB === null || columnBox === null) {
    throw new Error('Overlapping events or their column are not rendered.');
  }
  expect(Math.abs(boxA.x - boxB.x)).toBeGreaterThan(10);
  expect(boxA.width).toBeLessThan(columnBox.width * 0.6);
  expect(boxB.width).toBeLessThan(columnBox.width * 0.6);

  const tuesday = page.locator('.week-column').nth(1);
  await expect(tuesday.getByRole('button', { name: /Late plan/ })).toHaveCount(1);
  await expect(wednesday.getByRole('button', { name: /Late plan/ })).toHaveCount(1);
});

test('the event dialog rejects an end that is not after the start and keeps the dialog open', async ({
  page,
  server,
}) => {
  await openWeek(page, server);

  await page.getByRole('button', { name: 'New event' }).click();
  const dialog = page.getByRole('dialog', { name: 'New event' });
  await dialog.getByLabel('Start date', { exact: true }).fill('2026-12-23');
  await dialog.getByLabel('Start time', { exact: true }).fill('10:00');
  await dialog.getByLabel('End date', { exact: true }).fill('2026-12-23');
  await dialog.getByLabel('End time', { exact: true }).fill('09:00');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog.getByRole('alert')).toContainText('End must be after start.');
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('End time', { exact: true }).fill('11:00');
  await dialog.getByLabel('Title', { exact: true }).fill('Fixed end');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /Fixed end/ })).toBeVisible();
});

test('deleting an event shows a five-second Undo toast that restores it', async ({
  page,
  server,
}) => {
  await createEvent(server, {
    calendarId: 'personal',
    title: 'Grocery run',
    kind: 'timed',
    startUtc: '2026-12-23T13:00:00.000Z',
    endUtc: '2026-12-23T14:00:00.000Z',
  });
  await openWeek(page, server);

  await page.getByRole('button', { name: /Grocery run/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit event' });
  await dialog.getByRole('button', { name: 'Delete' }).click();

  await expect(dialog).toBeHidden();
  const toast = page.getByRole('status').filter({ hasText: 'Event deleted' });
  await expect(toast).toBeVisible();
  await expect(page.getByRole('button', { name: /Grocery run/ })).toHaveCount(0);

  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(toast).toBeHidden();
  await expect(page.getByRole('button', { name: /Grocery run/ })).toBeVisible();
});

test('the Undo toast expires after five seconds and the deletion stands', async ({
  page,
  server,
}) => {
  await createEvent(server, {
    calendarId: 'personal',
    title: 'Short lived',
    kind: 'timed',
    startUtc: '2026-12-23T13:00:00.000Z',
    endUtc: '2026-12-23T14:00:00.000Z',
  });
  await openWeek(page, server);

  await page.getByRole('button', { name: /Short lived/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit event' });
  await dialog.getByRole('button', { name: 'Delete' }).click();

  const toast = page.getByRole('status').filter({ hasText: 'Event deleted' });
  await expect(toast).toBeVisible();
  await page.clock.runFor(5_000);
  await expect(toast).toBeHidden();
  await expect(page.getByRole('button', { name: /Short lived/ })).toHaveCount(0);
  await expect(page.getByText('No events this week')).toBeVisible();
});

test('automated accessibility checks find no critical or serious issues in the Week view and event dialog', async ({
  page,
  server,
}) => {
  await createEvent(server, {
    calendarId: 'personal',
    title: 'Design review',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await createEvent(server, {
    calendarId: 'personal',
    title: 'Winter break',
    kind: 'all_day',
    startDate: '2026-12-24',
    endDate: '2026-12-27',
  });
  await openWeek(page, server);
  await expect(page.getByRole('button', { name: /Design review/ })).toBeVisible();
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
