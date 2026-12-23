import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import type { TestServer } from './helpers/server';

const FIRST_RUN_TIME = new Date('2026-12-23T09:00:00Z');
const FIXTURES = fileURLToPath(new URL('../fixtures/icalendar', import.meta.url));

function fixture(name: string): string {
  return `${FIXTURES}/${name}`;
}

async function createEvent(server: TestServer, body: Record<string, unknown>): Promise<string> {
  const response = await fetch(`${server.baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function openWeek(page: Page, server: TestServer): Promise<void> {
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/`);
  await expect(page).toHaveURL(/\/week\/2026-12-23$/);
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeVisible();
}

function blockingViolations(
  violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'],
): unknown[] {
  return violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
}

async function expectNoBlockingViolations(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(results.violations), `Accessibility violations in ${label}`).toEqual(
    [],
  );
}

test('the current-time line is named for assistive technology and follows the clock', async ({
  page,
  server,
}) => {
  await openWeek(page, server);

  const nowLine = page.getByRole('img', { name: 'Current time 09:00' });
  await expect(nowLine).toHaveCount(1);
  await expect(nowLine).toBeVisible();

  await page.clock.runFor(60_000);
  await expect(page.getByRole('img', { name: 'Current time 09:01' })).toHaveCount(1);

  await page.keyboard.press('1');
  await expect(page).toHaveURL(/\/day\/2026-12-23$/);
  await expect(page.getByRole('img', { name: 'Current time 09:01' })).toHaveCount(1);
});

test('the Agenda marks today without relying on colour', async ({ page, server }) => {
  await createEvent(server, {
    calendarId: 'personal',
    title: 'Design review',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/agenda/2026-12-23`);
  await expect(page.getByRole('region', { name: 'Agenda view' })).toBeVisible();

  const heading = page.getByRole('heading', { name: 'Wednesday, December 23, 2026' });
  await expect(heading).toHaveAttribute('aria-current', 'date');
});

test('the undo toast is keyboard-dismissible, pauses while focused, and restores focus', async ({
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
  await eventButton.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();

  const toast = page.getByRole('status').filter({ hasText: 'Event deleted' });
  await expect(toast).toBeVisible();
  const dismiss = toast.getByRole('button', { name: 'Dismiss' });
  await dismiss.focus();
  await page.clock.runFor(5_000);
  await expect(toast).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(toast).toBeHidden();
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeFocused();
});

test('the undo toast can be dismissed with its button', async ({ page, server }) => {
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
  const toast = page.getByRole('status').filter({ hasText: 'Event deleted' });
  await expect(toast).toBeVisible();

  const dismiss = toast.getByRole('button', { name: 'Dismiss' });
  await dismiss.focus();
  await page.keyboard.press('Enter');
  await expect(toast).toBeHidden();
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeFocused();
});

test('automated accessibility checks find no critical or serious issues across the shell, all views, event dialog, scope prompt, and undo toast', async ({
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
  await createEvent(server, {
    calendarId: 'personal',
    title: 'Team sync',
    kind: 'timed',
    startUtc: '2026-12-23T16:00:00.000Z',
    endUtc: '2026-12-23T17:00:00.000Z',
    recurrence: {
      frequency: 'weekly',
      interval: 1,
      weekdays: [1, 3],
      end: { kind: 'never' },
    },
  });
  await openWeek(page, server);

  await expectNoBlockingViolations(page, 'Week view and shell');

  await page.keyboard.press('1');
  await expect(page).toHaveURL(/\/day\/2026-12-23$/);
  await expectNoBlockingViolations(page, 'Day view');

  await page.keyboard.press('3');
  await expect(page).toHaveURL(/\/month\/2026-12$/);
  await expectNoBlockingViolations(page, 'Month view');

  await page.keyboard.press('4');
  await expect(page).toHaveURL(/\/agenda\/2026-12-23$/);
  await expectNoBlockingViolations(page, 'Agenda view');

  await page.keyboard.press('2');
  await expect(page).toHaveURL(/\/week\/2026-12-23$/);
  await page.keyboard.press('c');
  const newEvent = page.getByRole('dialog', { name: 'New event' });
  await expect(newEvent).toBeVisible();
  await expectNoBlockingViolations(page, 'New event dialog');
  await newEvent.getByLabel('Repeat').selectOption('weekly');
  await expectNoBlockingViolations(page, 'Event dialog repeat controls');
  await page.keyboard.press('Escape');
  await expect(newEvent).toBeHidden();

  const seriesButton = page
    .locator('.week-column')
    .nth(2)
    .getByRole('button', { name: /Team sync/ });
  await seriesButton.focus();
  await page.keyboard.press('Enter');
  const editDialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(editDialog).toBeVisible();
  await expectNoBlockingViolations(page, 'Edit event dialog');
  await editDialog.getByLabel('Title', { exact: true }).fill('Team sync moved');
  await editDialog.getByRole('button', { name: 'Save' }).click();
  const scopePrompt = page.getByRole('dialog', { name: 'Apply changes to repeating events' });
  await expect(scopePrompt).toBeVisible();
  await expectNoBlockingViolations(page, 'Occurrence scope prompt');
  await scopePrompt.getByRole('button', { name: 'Cancel' }).click();
  await expect(scopePrompt).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(editDialog).toBeHidden();

  await page.getByRole('button', { name: /Design review/ }).focus();
  await page.keyboard.press('Enter');
  const deleteDialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.getByRole('button', { name: 'Delete' }).click();
  await expect(deleteDialog).toBeHidden();
  const toast = page.getByRole('status').filter({ hasText: 'Event deleted' });
  await expect(toast).toBeVisible();
  await expectNoBlockingViolations(page, 'Undo toast');
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(toast).toBeHidden();
});

test('automated accessibility checks find no critical or serious issues across calendar dialogs, settings, search, and import/export', async ({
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
  const calendarResponse = await fetch(`${server.baseUrl}/api/calendars`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify({ name: 'Work', color: 'green', visible: true }),
  });
  expect(calendarResponse.status).toBe(201);
  await openWeek(page, server);
  const sidebar = page.getByRole('complementary', { name: 'Calendars and navigation' });

  await sidebar.getByRole('button', { name: 'New calendar' }).click();
  const createDialog = page.getByRole('dialog', { name: 'New calendar' });
  await expect(createDialog).toBeVisible();
  await expectNoBlockingViolations(page, 'New calendar dialog');
  await page.keyboard.press('Escape');
  await expect(createDialog).toBeHidden();

  await sidebar.getByRole('button', { name: 'More options for Personal' }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expectNoBlockingViolations(page, 'Calendar actions menu');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  for (const [item, dialogName] of [
    ['Rename', 'Rename calendar'],
    ['Change colour', 'Change calendar colour'],
    ['Delete calendar', 'Delete calendar'],
  ] as const) {
    await sidebar.getByRole('button', { name: 'More options for Personal' }).click();
    await page.getByRole('menuitem', { name: item }).click();
    const dialog = page.getByRole('dialog', { name: dialogName });
    await expect(dialog).toBeVisible();
    await expectNoBlockingViolations(page, `${dialogName} dialog`);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }

  await sidebar.getByRole('button', { name: 'Settings' }).click();
  const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(settingsDialog).toBeVisible();
  await expectNoBlockingViolations(page, 'Settings dialog');
  await page.keyboard.press('Escape');
  await expect(settingsDialog).toBeHidden();

  await page.keyboard.press('/');
  const searchDialog = page.getByRole('dialog', { name: 'Search events' });
  await expect(searchDialog).toBeVisible();
  await expectNoBlockingViolations(page, 'Search overlay with hints');
  await page.keyboard.type('Design');
  await expect(searchDialog.getByRole('option', { name: /Design review/ })).toBeVisible();
  await expectNoBlockingViolations(page, 'Search overlay with results');
  await page.keyboard.press('Escape');
  await expect(searchDialog).toBeHidden();

  await sidebar.getByRole('button', { name: 'Export', exact: true }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Export calendars' });
  await expect(exportDialog).toBeVisible();
  await expectNoBlockingViolations(page, 'Export dialog');
  await page.keyboard.press('Escape');
  await expect(exportDialog).toBeHidden();

  await sidebar.getByRole('button', { name: 'Import .ics' }).click();
  const importDialog = page.getByRole('dialog', { name: 'Import calendars' });
  await expect(importDialog).toBeVisible();
  await expectNoBlockingViolations(page, 'Import dialog');
  await importDialog.getByLabel('Files').setInputFiles(fixture('single.ics'));
  await expect(importDialog.getByText('single.ics', { exact: true })).toBeVisible();
  await expectNoBlockingViolations(page, 'Import dialog with a file');
  await importDialog.getByRole('button', { name: 'Import', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(importDialog.getByRole('heading', { name: 'Import report' })).toBeVisible();
  await expectNoBlockingViolations(page, 'Import report');
  await importDialog.getByRole('button', { name: 'Done' }).click();
  await expect(importDialog).toBeHidden();
});

test('the shell and all four views fit a 1024px wide window without sideways scrolling', async ({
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
  await page.setViewportSize({ width: 1024, height: 768 });
  await openWeek(page, server);
  await expectNoBlockingViolations(page, 'Week view at 1024px');

  for (const [key, pattern] of [
    ['1', /\/day\/2026-12-23$/],
    ['3', /\/month\/2026-12$/],
    ['4', /\/agenda\/2026-12-23$/],
    ['2', /\/week\/2026-12-23$/],
  ] as const) {
    await page.keyboard.press(key);
    await expect(page).toHaveURL(pattern);
    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflows).toBe(false);
  }

  await page.keyboard.press('c');
  await expect(page.getByRole('dialog', { name: 'New event' })).toBeVisible();
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflows).toBe(false);
});
