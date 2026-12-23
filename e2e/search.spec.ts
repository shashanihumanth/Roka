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

async function createCalendar(
  server: TestServer,
  body: Record<string, unknown>,
): Promise<{ id: string; name: string }> {
  const response = await fetch(`${server.baseUrl}/api/calendars`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; name: string };
}

function timed(body: Record<string, unknown>): Record<string, unknown> {
  return {
    calendarId: 'personal',
    kind: 'timed',
    startUtc: '2099-05-01T10:00:00.000Z',
    endUtc: '2099-05-01T11:00:00.000Z',
    ...body,
  };
}

function formatTimedDate(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  }).format(new Date(iso));
}

test('opens from the top bar, searches every calendar including hidden ones, and Escape closes it', async ({
  page,
  server,
}) => {
  await createEvent(
    server,
    timed({
      title: 'Design review',
      location: 'Studio',
      description: 'Bring the sketches',
      startUtc: '2099-05-02T10:00:00.000Z',
      endUtc: '2099-05-02T11:00:00.000Z',
    }),
  );
  const archive = await createCalendar(server, {
    name: 'Archive',
    color: 'green',
    visible: false,
  });
  await createEvent(
    server,
    timed({
      calendarId: archive.id,
      title: 'Hidden planning',
      startUtc: '2099-05-01T10:00:00.000Z',
      endUtc: '2099-05-01T11:00:00.000Z',
    }),
  );

  await openWeek(page, server);
  const trigger = page.getByRole('button', { name: 'Search events' });
  await trigger.click();

  const dialog = page.getByRole('dialog', { name: 'Search events' });
  await expect(dialog).toBeVisible();
  const input = dialog.getByRole('combobox', { name: 'Search events' });
  await expect(input).toBeFocused();
  await expect(dialog.getByText('Search all calendars')).toBeVisible();

  await input.fill('hidden');
  const options = dialog.getByRole('option');
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText('Hidden planning');
  await expect(options.first()).toContainText('Archive');

  await input.fill('studio');
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText('Design review');
  await expect(options.first()).toContainText('Personal');

  await input.fill('sketches');
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText('Design review');

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('puts upcoming matches first and shows the calendar and date for each result', async ({
  page,
  server,
}) => {
  await createEvent(
    server,
    timed({
      title: 'Plan sooner',
      startUtc: '2099-05-01T10:00:00.000Z',
      endUtc: '2099-05-01T11:00:00.000Z',
    }),
  );
  await createEvent(
    server,
    timed({
      title: 'Plan later',
      startUtc: '2099-06-01T10:00:00.000Z',
      endUtc: '2099-06-01T11:00:00.000Z',
    }),
  );
  await createEvent(
    server,
    timed({
      title: 'Plan long ago',
      startUtc: '2000-01-01T10:00:00.000Z',
      endUtc: '2000-01-01T11:00:00.000Z',
    }),
  );
  await createEvent(
    server,
    timed({
      title: 'Plan ended',
      startUtc: '2000-02-01T10:00:00.000Z',
      endUtc: '2000-02-01T11:00:00.000Z',
      recurrence: { frequency: 'daily', interval: 1, end: { kind: 'until', date: '2000-02-05' } },
    }),
  );

  await openWeek(page, server);
  await page.getByRole('button', { name: 'Search events' }).click();
  const dialog = page.getByRole('dialog', { name: 'Search events' });
  await dialog.getByRole('combobox', { name: 'Search events' }).fill('plan');

  const options = dialog.getByRole('option');
  await expect(options).toHaveCount(4);
  await expect(options.nth(0)).toContainText('Plan sooner');
  await expect(options.nth(0)).toContainText('Personal');
  await expect(options.nth(0)).toContainText(formatTimedDate('2099-05-01T10:00:00.000Z'));
  await expect(options.nth(1)).toContainText('Plan later');
  await expect(options.nth(2)).toContainText('Plan long ago');
  await expect(options.nth(3)).toContainText('Plan ended');
  await expect(options.nth(3)).toContainText('No upcoming occurrences');
});

test('arrow keys move through results and Enter opens the selected one', async ({
  page,
  server,
}) => {
  await createEvent(
    server,
    timed({
      title: 'Alpha plan',
      startUtc: '2099-05-01T10:00:00.000Z',
      endUtc: '2099-05-01T11:00:00.000Z',
    }),
  );
  await createEvent(
    server,
    timed({
      title: 'Beta plan',
      startUtc: '2099-05-02T10:00:00.000Z',
      endUtc: '2099-05-02T11:00:00.000Z',
    }),
  );

  await openWeek(page, server);
  const trigger = page.getByRole('button', { name: 'Search events' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Search events' });
  const input = dialog.getByRole('combobox', { name: 'Search events' });
  await input.fill('plan');

  const options = dialog.getByRole('option');
  await expect(options).toHaveCount(2);
  await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');

  await page.keyboard.press('ArrowDown');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(options.nth(0)).toHaveAttribute('aria-selected', 'false');

  await page.keyboard.press('ArrowDown');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');

  await page.keyboard.press('ArrowUp');
  await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');

  await expect(dialog).toBeHidden();
  const editDialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(editDialog).toBeVisible();
  await expect(editDialog.getByLabel('Title', { exact: true })).toHaveValue('Beta plan');

  await page.keyboard.press('Escape');
  await expect(editDialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('a series appears once with its next occurrence and opens its edit dialog', async ({
  page,
  server,
}) => {
  await createEvent(
    server,
    timed({
      title: 'Team sync',
      startUtc: '2099-05-01T10:00:00.000Z',
      endUtc: '2099-05-01T11:00:00.000Z',
      recurrence: {
        frequency: 'weekly',
        interval: 1,
        weekdays: [5],
        end: { kind: 'never' },
      },
    }),
  );

  await openWeek(page, server);
  await page.getByRole('button', { name: 'Search events' }).click();
  const dialog = page.getByRole('dialog', { name: 'Search events' });
  await dialog.getByRole('combobox', { name: 'Search events' }).fill('team');

  const options = dialog.getByRole('option');
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText('Team sync');
  await expect(options.first()).toContainText('Next');
  await expect(options.first()).toContainText(formatTimedDate('2099-05-01T10:00:00.000Z'));

  await page.keyboard.press('Enter');
  const editDialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(editDialog).toBeVisible();
  await expect(editDialog.getByLabel('Title', { exact: true })).toHaveValue('Team sync');
  await expect(editDialog.getByLabel('Repeat', { exact: true })).toHaveValue('weekly');
});

test('states what to search for, reports no results clearly, and recovers when the query matches', async ({
  page,
  server,
}) => {
  await createEvent(server, timed({ title: 'Design review' }));

  await openWeek(page, server);
  await page.getByRole('button', { name: 'Search events' }).click();
  const dialog = page.getByRole('dialog', { name: 'Search events' });
  const input = dialog.getByRole('combobox', { name: 'Search events' });

  await expect(dialog.getByText('Search all calendars')).toBeVisible();
  await expect(
    dialog.getByText('Find events by title, location, or description, including hidden calendars.'),
  ).toBeVisible();

  await input.fill('nothing matches this');
  await expect(dialog.getByText(/No events match/)).toBeVisible();
  await expect(dialog.getByRole('option')).toHaveCount(0);

  await input.fill('location');
  await expect(dialog.getByText(/No events match/)).toBeVisible();

  await input.fill('design');
  await expect(dialog.getByRole('option')).toHaveCount(1);
  await expect(dialog.getByRole('option').first()).toContainText('Design review');
});

test('shows a recoverable error when the search request fails', async ({ page, server }) => {
  await createEvent(server, timed({ title: 'Design review' }));

  await openWeek(page, server);
  await page.getByRole('button', { name: 'Search events' }).click();
  const dialog = page.getByRole('dialog', { name: 'Search events' });

  let failNext = true;
  await page.route(
    (url) => url.pathname === '/api/events/search',
    async (route) => {
      if (failNext) {
        failNext = false;
        await route.abort();
        return;
      }
      await route.continue();
    },
  );

  const input = dialog.getByRole('combobox', { name: 'Search events' });
  await input.fill('design');
  await expect(dialog.getByRole('alert')).toContainText('Search could not be loaded');
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog.getByRole('option')).toHaveCount(1);
});

test('automated accessibility checks find no critical or serious issues', async ({
  page,
  server,
}) => {
  await createEvent(server, timed({ title: 'Design review', location: 'Studio' }));

  await openWeek(page, server);
  await page.getByRole('button', { name: 'Search events' }).click();
  const dialog = page.getByRole('dialog', { name: 'Search events' });
  const input = dialog.getByRole('combobox', { name: 'Search events' });
  await input.fill('design');
  await expect(dialog.getByRole('option')).toHaveCount(1);

  const resultsViolations = (await new AxeBuilder({ page }).analyze()).violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
  expect(resultsViolations).toEqual([]);

  await input.fill('nothing matches this');
  await expect(dialog.getByText(/No events match/)).toBeVisible();
  const noResultsViolations = (await new AxeBuilder({ page }).analyze()).violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
  expect(noResultsViolations).toEqual([]);
});
