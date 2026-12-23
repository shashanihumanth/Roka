import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import type { TestServer } from './helpers/server';

const FIRST_RUN_TIME = new Date('2026-12-23T09:00:00Z');

interface CalendarSummary {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  eventCount: number;
}

async function openWeek(page: Page, server: TestServer): Promise<void> {
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/`);
  await expect(page).toHaveURL(/\/week\/2026-12-23$/);
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeVisible();
}

async function createCalendar(
  server: TestServer,
  body: { name: string; color: string; visible?: boolean },
): Promise<CalendarSummary> {
  const response = await fetch(`${server.baseUrl}/api/calendars`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as CalendarSummary;
}

async function fetchCalendars(server: TestServer): Promise<CalendarSummary[]> {
  const response = await fetch(`${server.baseUrl}/api/calendars`);
  expect(response.status).toBe(200);
  return (await response.json()) as CalendarSummary[];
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

async function fetchOccurrences(
  server: TestServer,
  from: string,
  to: string,
): Promise<Array<{ eventId: string; calendarId: string; title: string }>> {
  const response = await fetch(
    `${server.baseUrl}/api/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as Array<{
    eventId: string;
    calendarId: string;
    title: string;
  }>;
}

function calendarRow(page: Page, name: string) {
  return page.locator('.calendar-row').filter({ hasText: name });
}

test('creates a calendar from the sidebar with a trimmed name and chosen palette colour', async ({
  page,
  server,
}) => {
  await openWeek(page, server);

  const sidebar = page.getByRole('complementary', { name: 'Calendars and navigation' });
  await sidebar.getByRole('button', { name: 'New calendar' }).click();
  const dialog = page.getByRole('dialog', { name: 'New calendar' });
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('Name', { exact: true }).fill('  Work  ');
  await dialog.getByRole('radio', { name: 'Green' }).check();
  await dialog.getByRole('button', { name: 'Create calendar' }).click();

  await expect(dialog).toBeHidden();
  await expect(sidebar.getByText('Work', { exact: true })).toBeVisible();
  await expect(calendarRow(page, 'Work').locator('.calendar-dot')).toHaveAttribute(
    'data-color',
    'green',
  );

  const calendars = await fetchCalendars(server);
  expect(calendars.find((calendar) => calendar.name === 'Work')).toMatchObject({
    name: 'Work',
    color: 'green',
    visible: true,
    eventCount: 0,
  });
});

test('validates calendar names in the create dialog and keeps the dialog open', async ({
  page,
  server,
}) => {
  await openWeek(page, server);

  await page.getByRole('button', { name: 'New calendar' }).click();
  const dialog = page.getByRole('dialog', { name: 'New calendar' });
  await dialog.getByRole('button', { name: 'Create calendar' }).click();

  await expect(dialog.getByRole('alert')).toContainText('Enter a name from 1 to 80 characters.');
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('Name', { exact: true }).fill('a'.repeat(81));
  await dialog.getByRole('button', { name: 'Create calendar' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Enter a name from 1 to 80 characters.');
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(await fetchCalendars(server)).toHaveLength(1);
});

test('renames a calendar, changes its colour, and keyboard-operates the row menu', async ({
  page,
  server,
}) => {
  const work = await createCalendar(server, { name: 'Work', color: 'green' });
  await createEvent(server, {
    calendarId: work.id,
    title: 'Team sync',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await openWeek(page, server);

  const trigger = page.getByRole('button', { name: 'More options for Work' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const renameDialog = page.getByRole('dialog', { name: 'Rename calendar' });
  await expect(renameDialog.getByLabel('Name', { exact: true })).toHaveValue('Work');
  await renameDialog.getByLabel('Name', { exact: true }).fill('Studio');
  await renameDialog.getByRole('button', { name: 'Save' }).click();
  await expect(renameDialog).toBeHidden();

  const sidebar = page.getByRole('complementary', { name: 'Calendars and navigation' });
  await expect(sidebar.getByText('Studio', { exact: true })).toBeVisible();
  await expect(sidebar.getByText('Work', { exact: true })).toHaveCount(0);
  expect((await fetchCalendars(server)).find((calendar) => calendar.id === work.id)?.name).toBe(
    'Studio',
  );

  await page.getByRole('button', { name: 'More options for Studio' }).click();
  await page.getByRole('menuitem', { name: 'Change colour' }).click();
  const colourDialog = page.getByRole('dialog', { name: 'Change calendar colour' });
  await expect(colourDialog.getByRole('radio', { name: 'Green' })).toBeChecked();
  await colourDialog.getByRole('radio', { name: 'Amber' }).check();
  await colourDialog.getByRole('button', { name: 'Save' }).click();
  await expect(colourDialog).toBeHidden();

  await expect(calendarRow(page, 'Studio').locator('.calendar-dot')).toHaveAttribute(
    'data-color',
    'amber',
  );
  expect((await fetchCalendars(server)).find((calendar) => calendar.id === work.id)?.color).toBe(
    'amber',
  );
  await expect(page.getByRole('button', { name: /Team sync/ })).toHaveAttribute(
    'data-calendar-color',
    'amber',
  );
});

test('toggling visibility persists, hides events without deleting them, and can show them again', async ({
  page,
  server,
}) => {
  const work = await createCalendar(server, { name: 'Work', color: 'green' });
  await createEvent(server, {
    calendarId: work.id,
    title: 'Work standup',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await createEvent(server, {
    calendarId: 'personal',
    title: 'Personal plan',
    kind: 'timed',
    startUtc: '2026-12-23T12:00:00.000Z',
    endUtc: '2026-12-23T13:00:00.000Z',
  });
  await openWeek(page, server);

  const workEvent = page.getByRole('button', { name: /Work standup/ });
  await expect(workEvent).toBeVisible();

  await page.getByRole('button', { name: 'Hide calendar Work' }).click();
  await expect(page.getByRole('button', { name: 'Show calendar Work' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Work standup/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Personal plan/ })).toBeVisible();

  const hidden = await fetchCalendars(server);
  expect(hidden.find((calendar) => calendar.id === work.id)).toMatchObject({
    visible: false,
    eventCount: 1,
  });
  expect(
    (await fetchOccurrences(server, '2026-12-21', '2026-12-28')).map((o) => o.title),
  ).toContain('Work standup');

  await page.reload();
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show calendar Work' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Work standup/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Show calendar Work' }).click();
  await expect(page.getByRole('button', { name: 'Hide calendar Work' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Work standup/ })).toBeVisible();
  expect((await fetchCalendars(server)).find((calendar) => calendar.id === work.id)?.visible).toBe(
    true,
  );
});

test('deleting a calendar confirms the stored-event count and cascades to its events', async ({
  page,
  server,
}) => {
  const work = await createCalendar(server, { name: 'Work', color: 'green' });
  await createEvent(server, {
    calendarId: work.id,
    title: 'Standup',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await createEvent(server, {
    calendarId: work.id,
    title: 'Offsite',
    kind: 'all_day',
    startDate: '2026-12-24',
    endDate: '2026-12-26',
  });
  await createEvent(server, {
    calendarId: 'personal',
    title: 'Keep me',
    kind: 'timed',
    startUtc: '2026-12-23T12:00:00.000Z',
    endUtc: '2026-12-23T13:00:00.000Z',
  });
  await openWeek(page, server);

  await page.getByRole('button', { name: 'More options for Work' }).click();
  await page.getByRole('menuitem', { name: 'Delete calendar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete calendar' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('2 stored events');

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'More options for Work' })).toBeVisible();

  await page.getByRole('button', { name: 'More options for Work' }).click();
  await page.getByRole('menuitem', { name: 'Delete calendar' }).click();
  const confirmation = page.getByRole('dialog', { name: 'Delete calendar' });
  await confirmation.getByRole('button', { name: 'Delete calendar' }).click();
  await expect(confirmation).toBeHidden();

  const sidebar = page.getByRole('complementary', { name: 'Calendars and navigation' });
  await expect(sidebar.getByText('Work', { exact: true })).toHaveCount(0);
  await expect(sidebar.getByText('Personal', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Standup/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Offsite/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Keep me/ })).toBeVisible();
  await expect(page.getByText('Calendar deleted. Removed 2 events.')).toBeAttached();

  const calendars = await fetchCalendars(server);
  expect(calendars.map((calendar) => calendar.id)).toEqual(['personal']);
  const occurrences = await fetchOccurrences(server, '2026-12-21', '2026-12-28');
  expect(occurrences.map((occurrence) => occurrence.title)).toEqual(['Keep me']);
});

test('the last calendar is blocked from deletion in the UI until another calendar exists', async ({
  page,
  server,
}) => {
  await openWeek(page, server);

  await page.getByRole('button', { name: 'More options for Personal' }).click();
  await page.getByRole('menuitem', { name: 'Delete calendar' }).click();
  const blocked = page.getByRole('dialog', { name: "Can't delete your only calendar" });
  await expect(blocked).toBeVisible();
  await expect(blocked).toContainText('Roka needs at least one calendar');
  await expect(blocked).toContainText('Create another calendar first.');
  await expect(blocked.getByRole('button', { name: 'Delete calendar' })).toHaveCount(0);

  const results = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(results.violations)).toEqual([]);

  await blocked.getByRole('button', { name: 'Close' }).click();
  await expect(blocked).toBeHidden();
  await expect(page.getByRole('button', { name: 'More options for Personal' })).toBeVisible();
  expect(await fetchCalendars(server)).toHaveLength(1);

  await page.getByRole('button', { name: 'New calendar' }).click();
  const createDialog = page.getByRole('dialog', { name: 'New calendar' });
  await createDialog.getByLabel('Name', { exact: true }).fill('Backup');
  await createDialog.getByRole('radio', { name: 'Violet' }).check();
  await createDialog.getByRole('button', { name: 'Create calendar' }).click();
  await expect(createDialog).toBeHidden();

  await page.getByRole('button', { name: 'More options for Personal' }).click();
  await page.getByRole('menuitem', { name: 'Delete calendar' }).click();
  const deleteDialog = page.getByRole('dialog', { name: 'Delete calendar' });
  await expect(deleteDialog).toContainText('0 stored events');
  await deleteDialog.getByRole('button', { name: 'Delete calendar' }).click();
  await expect(deleteDialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'More options for Backup' })).toBeVisible();
  expect((await fetchCalendars(server)).map((calendar) => calendar.name)).toEqual(['Backup']);
});

test('moves an event to another calendar from the event dialog and repaints it', async ({
  page,
  server,
}) => {
  const work = await createCalendar(server, { name: 'Work', color: 'green' });
  const eventId = await createEvent(server, {
    calendarId: 'personal',
    title: 'Grocery run',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await openWeek(page, server);

  const eventButton = page.getByRole('button', { name: /Grocery run/ });
  await expect(eventButton).toHaveAttribute('data-calendar-color', 'blue');
  await eventButton.click();

  const dialog = page.getByRole('dialog', { name: 'Edit event' });
  await dialog.getByLabel('Calendar', { exact: true }).selectOption({ label: 'Work' });
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByRole('button', { name: /Grocery run/ })).toHaveAttribute(
    'data-calendar-color',
    'green',
  );
  const response = await fetch(`${server.baseUrl}/api/events/${eventId}`);
  await expect(response.json()).resolves.toMatchObject({
    calendarId: work.id,
    title: 'Grocery run',
  });
});

test('automated accessibility checks find no critical or serious issues in calendar menus and dialogs', async ({
  page,
  server,
}) => {
  await createCalendar(server, { name: 'Work', color: 'green' });
  await openWeek(page, server);

  await page.getByRole('button', { name: 'New calendar' }).click();
  const createDialog = page.getByRole('dialog', { name: 'New calendar' });
  await expect(createDialog).toBeVisible();
  const createResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(createResults.violations)).toEqual([]);
  await createDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(createDialog).toBeHidden();

  await page.getByRole('button', { name: 'More options for Work' }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const menuResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(menuResults.violations)).toEqual([]);

  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const renameDialog = page.getByRole('dialog', { name: 'Rename calendar' });
  await expect(renameDialog).toBeVisible();
  const renameResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(renameResults.violations)).toEqual([]);
  await renameDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(renameDialog).toBeHidden();

  await page.getByRole('button', { name: 'More options for Work' }).click();
  await page.getByRole('menuitem', { name: 'Change colour' }).click();
  const colourDialog = page.getByRole('dialog', { name: 'Change calendar colour' });
  await expect(colourDialog).toBeVisible();
  const colourResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(colourResults.violations)).toEqual([]);
  await colourDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(colourDialog).toBeHidden();

  await page.getByRole('button', { name: 'More options for Work' }).click();
  await page.getByRole('menuitem', { name: 'Delete calendar' }).click();
  const deleteDialog = page.getByRole('dialog', { name: 'Delete calendar' });
  await expect(deleteDialog).toBeVisible();
  const deleteResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(deleteResults.violations)).toEqual([]);
  await deleteDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(deleteDialog).toBeHidden();
});

function blockingViolations(
  violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'],
): unknown[] {
  return violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
}
