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

test('creates a weekly series from the event dialog and shows its occurrences across weeks', async ({
  page,
  server,
}) => {
  await openWeek(page, server);

  await page.getByRole('button', { name: 'New event' }).click();
  const dialog = page.getByRole('dialog', { name: 'New event' });
  await dialog.getByLabel('Title', { exact: true }).fill('Team sync');
  await dialog.getByLabel('Start date', { exact: true }).fill('2026-12-23');
  await dialog.getByLabel('Start time', { exact: true }).fill('10:00');
  await dialog.getByLabel('End date', { exact: true }).fill('2026-12-23');
  await dialog.getByLabel('End time', { exact: true }).fill('11:00');
  await dialog.getByLabel('Repeat', { exact: true }).selectOption('weekly');
  await expect(dialog.getByRole('checkbox', { name: 'Wednesday' })).toBeChecked();
  await dialog.getByRole('checkbox', { name: 'Monday' }).check();
  await dialog.getByRole('checkbox', { name: 'Friday' }).check();
  await dialog.getByLabel('Every', { exact: true }).fill('1');
  await dialog.getByLabel('Ends', { exact: true }).selectOption('never');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  const columns = page.locator('.week-column');
  await expect(columns.nth(2).getByRole('button', { name: /Team sync/ })).toHaveCount(1);
  await expect(columns.nth(4).getByRole('button', { name: /Team sync/ })).toHaveCount(1);
  await expect(columns.nth(0).getByRole('button', { name: /Team sync/ })).toHaveCount(0);
  await expect(page.locator('.week-column').getByRole('button', { name: /Team sync/ })).toHaveCount(
    2,
  );

  const response = await fetch(`${server.baseUrl}/api/events?from=2026-12-21&to=2027-01-11`);
  expect(response.status).toBe(200);
  const occurrences = (await response.json()) as Array<{
    occurrenceStart: string;
    isSeries: boolean;
    recurrence: { frequency: string; interval: number; weekdays: number[]; end: { kind: string } };
  }>;
  expect(occurrences.map((occurrence) => occurrence.occurrenceStart)).toEqual([
    '2026-12-23T10:00:00.000Z',
    '2026-12-25T10:00:00.000Z',
    '2026-12-28T10:00:00.000Z',
    '2026-12-30T10:00:00.000Z',
    '2027-01-01T10:00:00.000Z',
    '2027-01-04T10:00:00.000Z',
    '2027-01-06T10:00:00.000Z',
    '2027-01-08T10:00:00.000Z',
  ]);
  expect(occurrences.every((occurrence) => occurrence.isSeries)).toBe(true);
  expect(occurrences[0]?.recurrence).toEqual({
    frequency: 'weekly',
    interval: 1,
    weekdays: [1, 3, 5],
    end: { kind: 'never' },
  });

  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page).toHaveURL(/\/week\/2026-12-30$/);
  await expect(page.locator('.week-column').getByRole('button', { name: /Team sync/ })).toHaveCount(
    3,
  );
  await expect(columns.nth(0).getByRole('button', { name: /Team sync/ })).toHaveCount(1);
  await expect(columns.nth(2).getByRole('button', { name: /Team sync/ })).toHaveCount(1);
  await expect(columns.nth(4).getByRole('button', { name: /Team sync/ })).toHaveCount(1);
});

test('edits and deletes all occurrences of a series, then removes the repeat', async ({
  page,
  server,
}) => {
  await createEvent(server, {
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
  });
  await openWeek(page, server);

  const seriesButtons = page.locator('.week-column').getByRole('button', { name: /Team sync/ });
  await expect(seriesButtons).toHaveCount(2);

  await seriesButtons.first().click();
  const editDialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(editDialog).toBeVisible();
  await expect(editDialog.getByLabel('Repeat', { exact: true })).toHaveValue('weekly');
  await expect(editDialog.getByLabel('Every', { exact: true })).toHaveValue('1');
  await expect(editDialog.getByRole('checkbox', { name: 'Monday' })).toBeChecked();
  await expect(editDialog.getByRole('checkbox', { name: 'Wednesday' })).toBeChecked();
  await expect(editDialog.getByRole('checkbox', { name: 'Friday' })).toBeChecked();
  await expect(editDialog.getByLabel('Ends', { exact: true })).toHaveValue('never');
  await expect(
    editDialog.getByText('Changes to a repeating event apply to all of its occurrences.'),
  ).toBeVisible();

  await editDialog.getByLabel('Title', { exact: true }).fill('Team sync updated');
  await editDialog.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'All events', exact: true }).click();
  await expect(editDialog).toBeHidden();
  await expect(
    page.locator('.week-column').getByRole('button', { name: /Team sync updated/ }),
  ).toHaveCount(2);
  await expect(page.getByRole('button', { name: /Team sync 10:00/ })).toHaveCount(0);

  await page
    .locator('.week-column')
    .getByRole('button', { name: /Team sync updated/ })
    .first()
    .click();
  const deleteDialog = page.getByRole('dialog', { name: 'Edit event' });
  await deleteDialog.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'All events', exact: true }).click();
  await expect(deleteDialog).toBeHidden();
  const toast = page.getByRole('status').filter({ hasText: 'Event deleted' });
  await expect(toast).toBeVisible();
  await expect(
    page.locator('.week-column').getByRole('button', { name: /Team sync updated/ }),
  ).toHaveCount(0);

  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(toast).toBeHidden();
  await expect(
    page.locator('.week-column').getByRole('button', { name: /Team sync updated/ }),
  ).toHaveCount(2);

  await page
    .locator('.week-column')
    .getByRole('button', { name: /Team sync updated/ })
    .first()
    .click();
  const clearDialog = page.getByRole('dialog', { name: 'Edit event' });
  await clearDialog.getByLabel('Repeat', { exact: true }).selectOption('never');
  await clearDialog.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'All events', exact: true }).click();
  await expect(clearDialog).toBeHidden();
  await expect(
    page.locator('.week-column').getByRole('button', { name: /Team sync updated/ }),
  ).toHaveCount(1);

  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page).toHaveURL(/\/week\/2026-12-30$/);
  await expect(
    page.locator('.week-column').getByRole('button', { name: /Team sync updated/ }),
  ).toHaveCount(0);
  await expect(page.getByText('No events this week')).toBeVisible();
});

test('validates the repeat rule and ends a series after a number of occurrences', async ({
  page,
  server,
}) => {
  await openWeek(page, server);

  await page.getByRole('button', { name: 'New event' }).click();
  const dialog = page.getByRole('dialog', { name: 'New event' });
  await dialog.getByLabel('Title', { exact: true }).fill('Counted');
  await dialog.getByLabel('Repeat', { exact: true }).selectOption('daily');
  await dialog.getByLabel('Every', { exact: true }).fill('0');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('alert')).toContainText('Enter a whole number of at least 1.');
  await expect(dialog.getByLabel('Every', { exact: true })).toBeFocused();

  await dialog.getByLabel('Every', { exact: true }).fill('1');
  await dialog.getByLabel('Ends', { exact: true }).selectOption('after');
  await dialog.getByLabel('After', { exact: true }).fill('2');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  const columns = page.locator('.week-column');
  await expect(columns.nth(2).getByRole('button', { name: /Counted/ })).toHaveCount(1);
  await expect(columns.nth(3).getByRole('button', { name: /Counted/ })).toHaveCount(1);
  await expect(page.locator('.week-column').getByRole('button', { name: /Counted/ })).toHaveCount(
    2,
  );

  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.locator('.week-column').getByRole('button', { name: /Counted/ })).toHaveCount(
    0,
  );
});

test('automated accessibility checks find no critical or serious issues in the repeat controls', async ({
  page,
  server,
}) => {
  await createEvent(server, {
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
  });
  await openWeek(page, server);
  await expect(page.getByRole('button', { name: /Team sync/ }).first()).toBeVisible();

  const viewResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(viewResults.violations)).toEqual([]);

  await page.getByRole('button', { name: 'New event' }).click();
  const dialog = page.getByRole('dialog', { name: 'New event' });
  await dialog.getByLabel('Repeat', { exact: true }).selectOption('weekly');
  await dialog.getByLabel('Ends', { exact: true }).selectOption('after');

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
