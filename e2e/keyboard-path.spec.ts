import { fileURLToPath } from 'node:url';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import type { TestServer } from './helpers/server';

const FIRST_RUN_TIME = new Date('2026-12-23T09:00:00Z');
const FIXTURES = fileURLToPath(new URL('../fixtures/icalendar', import.meta.url));

function fixture(name: string): string {
  return `${FIXTURES}/${name}`;
}

function liveRegion(page: Page) {
  return page.locator('p.sr-only[aria-live="polite"]');
}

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
  return ((await response.json()) as { id: string }).id;
}

async function tabTo(page: Page, target: Locator, maxTabs = 40): Promise<void> {
  for (let index = 0; index < maxTabs; index += 1) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
  }
  throw new Error('Keyboard focus did not reach the target control.');
}

async function expectFocusTrapped(page: Page, tabs = 8): Promise<void> {
  for (let index = 0; index < tabs; index += 1) {
    await page.keyboard.press('Tab');
    const insideDialog = await page.evaluate(
      () => document.activeElement?.closest('[role="dialog"]') !== null,
    );
    expect(insideDialog).toBe(true);
  }
}

async function expectVisibleFocus(target: Locator): Promise<void> {
  await expect(target).toBeFocused();
  const outline = await target.evaluate((element) => {
    const style = getComputedStyle(element);
    return { style: style.outlineStyle, width: style.outlineWidth };
  });
  expect(outline.style).toBe('solid');
  expect(Number.parseFloat(outline.width)).toBeGreaterThanOrEqual(2);
}

interface OccurrenceBody {
  title: string;
  occurrenceStart: string;
}

test('a keyboard user creates, edits, deletes, undoes, and dismisses the undo toast', async ({
  page,
  server,
}) => {
  await createEvent(server, {
    calendarId: 'personal',
    title: 'Keyboard second',
    kind: 'timed',
    startUtc: '2026-12-23T14:00:00.000Z',
    endUtc: '2026-12-23T15:00:00.000Z',
  });
  await openWeek(page, server);

  const newEventButton = page.getByRole('button', { name: 'New event' });
  await newEventButton.focus();
  await page.keyboard.press('Enter');
  const createDialog = page.getByRole('dialog', { name: 'New event' });
  await expect(createDialog).toBeVisible();
  const titleField = createDialog.getByLabel('Title', { exact: true });
  await expect(titleField).toBeFocused();
  await page.keyboard.type('Keyboard planning');
  await tabTo(page, createDialog.locator('#event-save'));
  await page.keyboard.press('Enter');
  await expect(createDialog).toBeHidden();
  await expect(liveRegion(page)).toHaveText('Event created.');
  await expect(newEventButton).toBeFocused();
  const createdButton = page.getByRole('button', { name: /Keyboard planning 10:00 – 11:00/ });
  await expect(createdButton).toBeVisible();

  const editDialog = page.getByRole('dialog', { name: 'Edit event' });
  await createdButton.focus();
  await page.keyboard.press('Enter');
  await expect(editDialog).toBeVisible();
  const editTitle = editDialog.getByLabel('Title', { exact: true });
  await expect(editTitle).toBeFocused();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Keyboard planning updated');
  await tabTo(page, editDialog.locator('#event-save'));
  await page.keyboard.press('Enter');
  await expect(editDialog).toBeHidden();
  await expect(liveRegion(page)).toHaveText('Event saved.');
  const updatedButton = page.getByRole('button', {
    name: /Keyboard planning updated 10:00 – 11:00/,
  });
  await expect(updatedButton).toBeVisible();
  await expect(updatedButton).toBeFocused();

  const grid = page.getByRole('region', { name: 'Week time grid' });
  const toast = page.getByRole('status').filter({ hasText: 'Event deleted' });
  await updatedButton.focus();
  await page.keyboard.press('Enter');
  await expect(editDialog).toBeVisible();
  await tabTo(page, editDialog.locator('#event-delete'));
  await page.keyboard.press('Enter');
  await expect(editDialog).toBeHidden();
  await expect(liveRegion(page)).toHaveText('Event deleted. Undo is available for five seconds.');
  await expect(toast).toBeVisible();
  await expect(grid).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toast).toBeHidden();
  await expect(grid).toBeFocused();
  await expect(updatedButton).toHaveCount(0);

  const secondButton = page.getByRole('button', { name: /Keyboard second/ });
  await secondButton.focus();
  await page.keyboard.press('Enter');
  await expect(editDialog).toBeVisible();
  await tabTo(page, editDialog.locator('#event-delete'));
  await page.keyboard.press('Enter');
  await expect(editDialog).toBeHidden();
  await expect(toast).toBeVisible();
  await toast.getByRole('button', { name: 'Undo' }).focus();
  await page.keyboard.press('Enter');
  await expect(toast).toBeHidden();
  await expect(liveRegion(page)).toHaveText('Event restored.');
  await expect(secondButton).toBeVisible();
  await expect(grid).toBeFocused();
});

test('a keyboard user chooses all three occurrences scopes', async ({ page, server }) => {
  const cases = [
    {
      scope: 'this',
      original: 'Scope this original',
      changed: 'Scope this changed',
      expected: { current: 'Scope this changed', next: 'Scope this original' },
    },
    {
      scope: 'following',
      original: 'Scope following original',
      changed: 'Scope following changed',
      expected: { current: 'Scope following changed', next: 'Scope following changed' },
    },
    {
      scope: 'all',
      original: 'Scope all original',
      changed: 'Scope all changed',
      expected: { current: 'Scope all changed', next: 'Scope all changed' },
    },
  ] as const;

  for (const entry of cases) {
    const response = await fetch(`${server.baseUrl}/api/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: server.baseUrl },
      body: JSON.stringify({
        calendarId: 'personal',
        title: entry.original,
        kind: 'timed',
        startUtc: '2026-12-23T10:00:00.000Z',
        endUtc: '2026-12-23T11:00:00.000Z',
        recurrence: {
          frequency: 'weekly',
          interval: 1,
          weekdays: [3],
          end: { kind: 'never' },
        },
      }),
    });
    expect(response.status).toBe(201);
  }
  await openWeek(page, server);
  const editDialog = page.getByRole('dialog', { name: 'Edit event' });

  for (const entry of cases) {
    const occurrence = page.getByRole('button', { name: new RegExp(entry.original) });
    await expect(occurrence).toHaveCount(1);
    await occurrence.focus();
    await page.keyboard.press('Enter');
    await expect(editDialog).toBeVisible();
    const title = editDialog.getByLabel('Title', { exact: true });
    await expect(title).toBeFocused();
    await page.keyboard.press('Control+A');
    await page.keyboard.type(entry.changed);
    await tabTo(page, editDialog.locator('#event-save'));
    await page.keyboard.press('Enter');

    const prompt = page.getByRole('dialog', { name: 'Apply changes to repeating events' });
    await expect(prompt).toBeVisible();
    await expect(prompt.getByRole('button', { name: 'This event', exact: true })).toBeFocused();
    await expectFocusTrapped(page, 8);
    if (entry.scope === 'this') {
      await page.keyboard.press('Enter');
    } else if (entry.scope === 'following') {
      await page.keyboard.press('Tab');
      await expect(prompt.getByRole('button', { name: 'This and following events' })).toBeFocused();
      await page.keyboard.press('Enter');
    } else {
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(prompt.getByRole('button', { name: 'All events' })).toBeFocused();
      await page.keyboard.press('Enter');
    }

    await expect(prompt).toBeHidden();
    await expect(liveRegion(page)).toHaveText('Event saved.');
    await expect
      .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('.week-view'))))
      .toBe(true);

    const response = await fetch(`${server.baseUrl}/api/events?from=2026-12-23&to=2026-12-31`);
    expect(response.status).toBe(200);
    const bodies = (await response.json()) as OccurrenceBody[];
    const relevant = bodies.filter(
      (body) =>
        (body.occurrenceStart.startsWith('2026-12-23') ||
          body.occurrenceStart.startsWith('2026-12-30')) &&
        (body.title === entry.original || body.title === entry.changed),
    );
    const current = relevant.find((body) => body.occurrenceStart.startsWith('2026-12-23'));
    const next = relevant.find((body) => body.occurrenceStart.startsWith('2026-12-30'));
    expect(current?.title).toBe(entry.expected.current);
    expect(next?.title).toBe(entry.expected.next);
  }
});

test('a keyboard user manages calendars, settings, search, import, and export', async ({
  page,
  server,
}) => {
  await createEvent(server, {
    calendarId: 'personal',
    title: 'Search target',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await openWeek(page, server);
  const sidebar = page.getByRole('complementary', { name: 'Calendars and navigation' });

  const newCalendar = sidebar.getByRole('button', { name: 'New calendar' });
  await newCalendar.focus();
  await page.keyboard.press('Enter');
  const createCalendarDialog = page.getByRole('dialog', { name: 'New calendar' });
  await expect(createCalendarDialog).toBeVisible();
  const nameField = createCalendarDialog.getByLabel('Name');
  await expect(nameField).toBeFocused();
  await page.keyboard.type('Keyboard calendar');
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  await tabTo(page, createCalendarDialog.getByRole('button', { name: 'Create calendar' }));
  await page.keyboard.press('Enter');
  await expect(createCalendarDialog).toBeHidden();
  await expect(liveRegion(page)).toHaveText('Calendar created.');
  await expect(newCalendar).toBeFocused();
  const createdRow = sidebar.locator('.calendar-row').filter({ hasText: 'Keyboard calendar' });
  await expect(createdRow).toBeVisible();
  await expect(createdRow.locator('.calendar-dot')).toHaveAttribute('data-color', 'amber');

  const menuTrigger = sidebar.getByRole('button', { name: 'More options for Keyboard calendar' });
  await menuTrigger.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
  await page.keyboard.press('Enter');
  const renameDialog = page.getByRole('dialog', { name: 'Rename calendar' });
  await expect(renameDialog).toBeVisible();
  const renameField = renameDialog.getByLabel('Name');
  await expect(renameField).toBeFocused();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Keyboard calendar renamed');
  await tabTo(page, renameDialog.getByRole('button', { name: 'Save' }));
  await page.keyboard.press('Enter');
  await expect(renameDialog).toBeHidden();
  await expect(liveRegion(page)).toHaveText('Calendar renamed.');
  const renamedRow = sidebar
    .locator('.calendar-row')
    .filter({ hasText: 'Keyboard calendar renamed' });
  await expect(renamedRow).toBeVisible();
  await expect(
    sidebar.getByRole('button', { name: 'More options for Keyboard calendar renamed' }),
  ).toBeFocused();

  const hideButton = sidebar.getByRole('button', {
    name: 'Hide calendar Keyboard calendar renamed',
  });
  await hideButton.focus();
  await page.keyboard.press('Enter');
  await expect(liveRegion(page)).toHaveText('Calendar Keyboard calendar renamed hidden.');
  const showButton = sidebar.getByRole('button', {
    name: 'Show calendar Keyboard calendar renamed',
  });
  await expect(showButton).toBeVisible();
  await showButton.focus();
  await page.keyboard.press('Enter');
  await expect(liveRegion(page)).toHaveText('Calendar Keyboard calendar renamed shown.');
  await expect(
    sidebar.getByRole('button', { name: 'Hide calendar Keyboard calendar renamed' }),
  ).toBeVisible();

  const deleteTrigger = sidebar.getByRole('button', {
    name: 'More options for Keyboard calendar renamed',
  });
  await deleteTrigger.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Delete calendar' })).toBeFocused();
  await page.keyboard.press('Enter');
  const deleteCalendarDialog = page.getByRole('dialog', { name: 'Delete calendar' });
  await expect(deleteCalendarDialog).toBeVisible();
  await tabTo(page, deleteCalendarDialog.getByRole('button', { name: 'Delete calendar' }));
  await page.keyboard.press('Enter');
  await expect(deleteCalendarDialog).toBeHidden();
  await expect(liveRegion(page)).toHaveText('Calendar deleted.');
  await expect(
    sidebar.locator('.calendar-row').filter({ hasText: 'Keyboard calendar' }),
  ).toHaveCount(0);
  await expect(sidebar.getByRole('button', { name: 'New calendar' })).toBeFocused();

  const settingsButton = sidebar.getByRole('button', { name: 'Settings' });
  await settingsButton.focus();
  await page.keyboard.press('Enter');
  const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(settingsDialog).toBeVisible();
  await expectFocusTrapped(page, 12);
  await page.keyboard.press('Escape');
  await expect(settingsDialog).toBeHidden();
  await expect(settingsButton).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(settingsDialog).toBeVisible();
  const defaultView = settingsDialog.getByLabel('Default view');
  await defaultView.focus();
  await page.keyboard.press('ArrowUp');
  await expect(defaultView).toHaveValue('day');
  await tabTo(page, settingsDialog.getByRole('button', { name: 'Save' }));
  await page.keyboard.press('Enter');
  await expect(settingsDialog).toBeHidden();
  await expect(liveRegion(page)).toHaveText('Settings saved.');
  await expect(settingsButton).toBeFocused();

  await page.keyboard.press('/');
  const searchDialog = page.getByRole('dialog', { name: 'Search events' });
  await expect(searchDialog).toBeVisible();
  const searchInput = searchDialog.getByRole('combobox', { name: 'Search events' });
  await expect(searchInput).toBeFocused();
  await page.keyboard.type('Search target');
  await expect(searchDialog.getByRole('option', { name: /Search target/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(searchDialog).toBeHidden();
  const eventDialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(eventDialog).toBeVisible();
  await expect(eventDialog.getByLabel('Title', { exact: true })).toHaveValue('Search target');
  await page.keyboard.press('Escape');
  await expect(eventDialog).toBeHidden();
  await expect(settingsButton).toBeFocused();

  await page.keyboard.press('/');
  await expect(searchDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(searchDialog).toBeHidden();
  await expect(settingsButton).toBeFocused();

  const importButton = sidebar.getByRole('button', { name: 'Import .ics' });
  await importButton.focus();
  await page.keyboard.press('Enter');
  const importDialog = page.getByRole('dialog', { name: 'Import calendars' });
  await expect(importDialog).toBeVisible();
  await expectFocusTrapped(page, 6);
  await importDialog.getByLabel('Files').setInputFiles(fixture('single.ics'));
  await expect(importDialog.getByText('single.ics', { exact: true })).toBeVisible();
  await tabTo(page, importDialog.getByRole('button', { name: 'Import', exact: true }));
  await page.keyboard.press('Enter');
  const reportHeading = importDialog.getByRole('heading', { name: 'Import report' });
  await expect(reportHeading).toBeVisible();
  await expect(reportHeading).toBeFocused();
  await tabTo(page, importDialog.getByRole('button', { name: 'Done' }));
  await page.keyboard.press('Enter');
  await expect(importDialog).toBeHidden();
  await expect(importButton).toBeFocused();
  await expect(liveRegion(page)).toHaveText(
    'Import finished: 2 created, 0 skipped, 0 unsupported.',
  );

  const exportButton = sidebar.getByRole('button', { name: 'Export', exact: true });
  await exportButton.focus();
  await page.keyboard.press('Enter');
  const exportDialog = page.getByRole('dialog', { name: 'Export calendars' });
  await expect(exportDialog).toBeVisible();
  await expectFocusTrapped(page, 12);
  await page.keyboard.press('Escape');
  await expect(exportDialog).toBeHidden();
  await expect(exportButton).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(exportDialog).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await exportDialog.getByRole('button', { name: 'Export all (.zip)' }).focus();
  await page.keyboard.press('Enter');
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('roka-calendars.zip');
  await expect(exportDialog).toBeHidden();
  await expect(liveRegion(page)).toHaveText('Exported all calendars as roka-calendars.zip.');
  await expect(exportButton).toBeFocused();
});

test('keyboard focus is visible on the skip link, top bar, and dialog fields', async ({
  page,
  server,
}) => {
  await openWeek(page, server);

  await page.keyboard.press('Tab');
  const skipLink = page.getByRole('link', { name: 'Skip to calendar' });
  await expectVisibleFocus(skipLink);

  await page.keyboard.press('Tab');
  const searchTrigger = page.getByRole('button', { name: 'Search events' });
  await expectVisibleFocus(searchTrigger);

  await page.keyboard.press('Tab');
  const newEvent = page.getByRole('button', { name: 'New event' });
  await expectVisibleFocus(newEvent);

  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New event' });
  await expect(dialog).toBeVisible();
  await expectVisibleFocus(dialog.getByLabel('Title', { exact: true }));
});
