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

async function createSeries(
  server: TestServer,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; uid: string }> {
  const response = await fetch(`${server.baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify({
      calendarId: 'personal',
      title: 'Team sync',
      kind: 'timed',
      startUtc: '2026-12-23T10:00:00.000Z',
      endUtc: '2026-12-23T11:00:00.000Z',
      recurrence: {
        frequency: 'weekly',
        interval: 1,
        weekdays: [1, 3, 5],
        end: { kind: 'never' },
      },
      ...overrides,
    }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; uid: string };
}

function detach(
  server: TestServer,
  id: string,
  occurrence: string,
  title: string,
): Promise<Response> {
  return fetch(`${server.baseUrl}/api/events/${id}?scope=this&occurrenceStart=${occurrence}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify({ title }),
  });
}

interface OccurrenceBody {
  eventId: string;
  occurrenceStart: string;
  title: string;
}

async function occurrences(
  server: TestServer,
  from: string,
  to: string,
): Promise<OccurrenceBody[]> {
  const response = await fetch(
    `${server.baseUrl}/api/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as OccurrenceBody[];
}

test('detaches one occurrence and splits the series from the scope prompt', async ({
  page,
  server,
}) => {
  const series = await createSeries(server);
  await openWeek(page, server);
  const columns = page.locator('.week-column');
  await expect(columns.getByRole('button', { name: /Team sync/ })).toHaveCount(2);

  await columns
    .nth(2)
    .getByRole('button', { name: /Team sync/ })
    .click();
  const editDialog = page.getByRole('dialog', { name: 'Edit event' });
  await editDialog.getByLabel('Title', { exact: true }).fill('Detached sync');
  await editDialog.getByRole('button', { name: 'Save' }).click();
  const prompt = page.getByRole('dialog', { name: 'Apply changes to repeating events' });
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: 'This event', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  await expect(columns.nth(2).getByRole('button', { name: /Detached sync/ })).toHaveCount(1);
  await expect(columns.nth(2).getByRole('button', { name: /Team sync/ })).toHaveCount(0);
  await expect(columns.nth(4).getByRole('button', { name: /Team sync/ })).toHaveCount(1);
  const detail = (await (await fetch(`${server.baseUrl}/api/events/${series.id}`)).json()) as {
    detachedEventCount: number;
    recurrence: unknown;
  };
  expect(detail.detachedEventCount).toBe(1);

  await columns
    .nth(4)
    .getByRole('button', { name: /Team sync/ })
    .click();
  const splitDialog = page.getByRole('dialog', { name: 'Edit event' });
  await splitDialog.getByLabel('Title', { exact: true }).fill('Team sync later');
  await splitDialog.getByRole('button', { name: 'Save' }).click();
  const splitPrompt = page.getByRole('dialog', { name: 'Apply changes to repeating events' });
  await expect(splitPrompt).toBeVisible();
  await splitPrompt.getByRole('button', { name: 'This and following events' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  const after = await occurrences(server, '2026-12-21', '2027-01-11');
  const later = after.filter((occurrence) => occurrence.title === 'Team sync later');
  expect(later.map((occurrence) => occurrence.occurrenceStart)).toEqual([
    '2026-12-25T10:00:00.000Z',
    '2026-12-28T10:00:00.000Z',
    '2026-12-30T10:00:00.000Z',
    '2027-01-01T10:00:00.000Z',
    '2027-01-04T10:00:00.000Z',
    '2027-01-06T10:00:00.000Z',
    '2027-01-08T10:00:00.000Z',
  ]);
  const newSeriesId = later[0]?.eventId;
  expect(newSeriesId).toBeDefined();
  expect(newSeriesId).not.toBe(series.id);
  const newSeries = (await (await fetch(`${server.baseUrl}/api/events/${newSeriesId}`)).json()) as {
    uid: string;
    recurrence: { end: { kind: string } };
  };
  expect(newSeries.uid).not.toBe(series.uid);
  expect(newSeries.recurrence.end).toEqual({ kind: 'never' });
  const oldSeries = (await (await fetch(`${server.baseUrl}/api/events/${series.id}`)).json()) as {
    recurrence: { end: { kind: string; date?: string } };
  };
  expect(oldSeries.recurrence.end).toEqual({ kind: 'until', date: '2026-12-24' });
});

test('edits all events from a later occurrence without moving the series start', async ({
  page,
  server,
}) => {
  const series = await createSeries(server);
  await openWeek(page, server);
  const columns = page.locator('.week-column');
  await columns
    .nth(4)
    .getByRole('button', { name: /Team sync/ })
    .click();
  const editDialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(editDialog.getByLabel('Start date', { exact: true })).toHaveValue('2026-12-25');
  await expect(editDialog.getByLabel('Start time', { exact: true })).toHaveValue('10:00');
  await editDialog.getByLabel('Start time', { exact: true }).fill('11:00');
  await editDialog.getByLabel('End time', { exact: true }).fill('12:00');
  await editDialog.getByRole('button', { name: 'Save' }).click();
  const prompt = page.getByRole('dialog', { name: 'Apply changes to repeating events' });
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: 'All events', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  const detail = (await (await fetch(`${server.baseUrl}/api/events/${series.id}`)).json()) as {
    startUtc: string;
    endUtc: string;
  };
  expect(detail).toMatchObject({
    startUtc: '2026-12-23T11:00:00.000Z',
    endUtc: '2026-12-23T12:00:00.000Z',
  });
  const after = await occurrences(server, '2026-12-21', '2027-01-02');
  expect(after.map((occurrence) => occurrence.occurrenceStart)).toEqual([
    '2026-12-23T11:00:00.000Z',
    '2026-12-25T11:00:00.000Z',
    '2026-12-28T11:00:00.000Z',
    '2026-12-30T11:00:00.000Z',
    '2027-01-01T11:00:00.000Z',
  ]);
});

test('shows how many detached events are unaffected and deletes the whole series with undo', async ({
  page,
  server,
}) => {
  const series = await createSeries(server);
  expect((await detach(server, series.id, '2026-12-23T10:00:00.000Z', 'Detached A')).status).toBe(
    200,
  );
  expect((await detach(server, series.id, '2026-12-28T10:00:00.000Z', 'Detached B')).status).toBe(
    200,
  );
  await openWeek(page, server);
  const columns = page.locator('.week-column');
  await expect(columns.getByRole('button', { name: /Team sync/ })).toHaveCount(1);

  await columns
    .nth(4)
    .getByRole('button', { name: /Team sync/ })
    .click();
  const editDialog = page.getByRole('dialog', { name: 'Edit event' });
  await editDialog.getByRole('button', { name: 'Save' }).click();
  const prompt = page.getByRole('dialog', { name: 'Apply changes to repeating events' });
  await expect(prompt).toBeVisible();
  await expect(prompt.getByText('2 detached events are not affected.')).toBeVisible();
  await prompt.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(editDialog).toBeVisible();

  await editDialog.getByRole('button', { name: 'Delete' }).click();
  const deletePrompt = page.getByRole('dialog', { name: 'Delete repeating event' });
  await expect(deletePrompt).toBeVisible();
  await expect(deletePrompt.getByText('2 detached events are not affected.')).toBeVisible();
  await deletePrompt.getByRole('button', { name: 'All events', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  const toast = page.getByRole('status').filter({ hasText: 'Event deleted' });
  await expect(toast).toBeVisible();
  expect((await fetch(`${server.baseUrl}/api/events/${series.id}`)).status).toBe(404);
  const remaining = await occurrences(server, '2026-12-21', '2027-01-04');
  expect(
    remaining.map((occurrence) => `${occurrence.title}@${occurrence.occurrenceStart.slice(0, 10)}`),
  ).toEqual(['Detached A@2026-12-23', 'Detached B@2026-12-28']);

  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(toast).toBeHidden();
  await expect(page.locator('.week-column').getByRole('button', { name: /Team sync/ })).toHaveCount(
    1,
  );
  const restored = (await (await fetch(`${server.baseUrl}/api/events/${series.id}`)).json()) as {
    detachedEventCount: number;
  };
  expect(restored.detachedEventCount).toBe(2);
  const restoredOccurrences = await occurrences(server, '2026-12-21', '2027-01-04');
  expect(
    restoredOccurrences
      .filter((occurrence) => occurrence.eventId === series.id)
      .map((occurrence) => occurrence.occurrenceStart.slice(0, 10)),
  ).toEqual(['2026-12-25', '2026-12-30', '2027-01-01']);
});

test('deletes this and following events, then restores the series with undo', async ({
  page,
  server,
}) => {
  const series = await createSeries(server);
  await openWeek(page, server);
  const columns = page.locator('.week-column');
  await expect(columns.getByRole('button', { name: /Team sync/ })).toHaveCount(2);

  await columns
    .nth(2)
    .getByRole('button', { name: /Team sync/ })
    .click();
  const editDialog = page.getByRole('dialog', { name: 'Edit event' });
  await editDialog.getByRole('button', { name: 'Delete' }).click();
  const prompt = page.getByRole('dialog', { name: 'Delete repeating event' });
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: 'This and following events' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  const toast = page.getByRole('status').filter({ hasText: 'Event deleted' });
  await expect(toast).toBeVisible();
  await expect(columns.getByRole('button', { name: /Team sync/ })).toHaveCount(0);
  expect((await fetch(`${server.baseUrl}/api/events/${series.id}`)).status).toBe(404);

  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(toast).toBeHidden();
  await expect(columns.getByRole('button', { name: /Team sync/ })).toHaveCount(2);
});

test('automated accessibility checks find no critical or serious issues in the scope prompt', async ({
  page,
  server,
}) => {
  const series = await createSeries(server);
  expect((await detach(server, series.id, '2026-12-23T10:00:00.000Z', 'Detached A')).status).toBe(
    200,
  );
  await openWeek(page, server);
  await page
    .locator('.week-column')
    .nth(4)
    .getByRole('button', { name: /Team sync/ })
    .click();
  const editDialog = page.getByRole('dialog', { name: 'Edit event' });
  await editDialog.getByRole('button', { name: 'Save' }).click();
  const prompt = page.getByRole('dialog', { name: 'Apply changes to repeating events' });
  await expect(prompt).toBeVisible();
  await expect(prompt.getByText('1 detached event is not affected.')).toBeVisible();
  await expect(prompt.getByRole('button', { name: 'This event', exact: true })).toBeFocused();

  const results = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(results.violations)).toEqual([]);

  await prompt.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(editDialog).toBeVisible();
  await editDialog.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('dialog', { name: 'Delete repeating event' })).toBeVisible();
  const deleteResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(deleteResults.violations)).toEqual([]);
});

function blockingViolations(
  violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'],
): unknown[] {
  return violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
}
