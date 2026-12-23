import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import type { Download, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import type { TestServer } from './helpers/server';

const FIRST_RUN_TIME = new Date('2026-12-23T09:00:00Z');

async function openWeek(page: Page, server: TestServer): Promise<void> {
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/`);
  await expect(page).toHaveURL(/\/week\/2026-12-23$/);
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeVisible();
}

async function createCalendar(
  server: TestServer,
  body: { name: string; color: string; visible?: boolean },
): Promise<{ id: string; name: string }> {
  const response = await fetch(`${server.baseUrl}/api/calendars`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; name: string };
}

async function createEvent(server: TestServer, body: Record<string, unknown>): Promise<void> {
  const response = await fetch(`${server.baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
}

async function readDownload(download: Download): Promise<string> {
  const path = await download.path();
  expect(path).not.toBeNull();
  return readFile(path ?? '', 'utf8');
}

function blockingViolations(
  violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'],
): unknown[] {
  return violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
}

test('exports one calendar from its row menu with the keyboard and reports success', async ({
  page,
  server,
}) => {
  const work = await createCalendar(server, { name: 'Work', color: 'green' });
  await createEvent(server, {
    calendarId: work.id,
    title: 'Planning',
    kind: 'timed',
    startUtc: '2026-12-24T10:00:00.000Z',
    endUtc: '2026-12-24T11:00:00.000Z',
  });
  await openWeek(page, server);

  const trigger = page.getByRole('button', { name: 'More options for Work' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const exportItem = page.getByRole('menuitem', { name: 'Export' });
  await expect(exportItem).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(results.violations)).toEqual([]);

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(exportItem).toBeFocused();
  const downloadPromise = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('Work.ics');
  const text = await readDownload(download);
  expect(text).toContain('BEGIN:VCALENDAR');
  expect(text).toContain('X-WR-CALNAME:Work');
  expect(text).toContain('SUMMARY:Planning');
  await expect(menu).toBeHidden();
  await expect(page.locator('[aria-live="polite"]')).toHaveText('Exported Work as Work.ics.');
});

test('exports all calendars and one calendar from the sidebar dialog', async ({ page, server }) => {
  const work = await createCalendar(server, { name: 'Work', color: 'green' });
  await createEvent(server, {
    calendarId: work.id,
    title: 'Work item',
    kind: 'all_day',
    startDate: '2026-12-24',
    endDate: '2026-12-25',
  });
  await openWeek(page, server);

  const sidebar = page.getByRole('complementary', { name: 'Calendars and navigation' });
  const exportTrigger = sidebar.getByRole('button', { name: 'Export', exact: true });
  await exportTrigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Export calendars' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Export Personal' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Export Work' })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(results.violations)).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(exportTrigger).toBeFocused();

  await exportTrigger.click();
  const allPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export all (.zip)' }).click();
  const allDownload = await allPromise;
  expect(allDownload.suggestedFilename()).toBe('roka-calendars.zip');
  const zipPath = await allDownload.path();
  expect(zipPath).not.toBeNull();
  expect((await readFile(zipPath ?? '')).subarray(0, 2).toString()).toBe('PK');
  await expect(dialog).toBeHidden();
  await expect(page.locator('[aria-live="polite"]')).toHaveText(
    'Exported all calendars as roka-calendars.zip.',
  );

  await exportTrigger.click();
  const onePromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export Work' }).click();
  const oneDownload = await onePromise;
  expect(oneDownload.suggestedFilename()).toBe('Work.ics');
  const text = await readDownload(oneDownload);
  expect(text).toContain('X-WR-CALNAME:Work');
  expect(text).toContain('SUMMARY:Work item');
  await expect(dialog).toBeHidden();
  await expect(page.locator('[aria-live="polite"]')).toHaveText('Exported Work as Work.ics.');
});

test('reports export failures in the dialog and from the calendar menu', async ({
  page,
  server,
}) => {
  const work = await createCalendar(server, { name: 'Work', color: 'green' });
  await openWeek(page, server);
  await page.route(`**/api/calendars/${work.id}/export.ics`, (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        error: 'The calendar could not be exported.',
        code: 'export_failed',
      }),
    }),
  );
  await page.route('**/api/export.zip', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        error: 'The calendars could not be exported.',
        code: 'export_failed',
      }),
    }),
  );

  const sidebar = page.getByRole('complementary', { name: 'Calendars and navigation' });
  await sidebar.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export calendars' });
  await dialog.getByRole('button', { name: 'Export all (.zip)' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('The calendars could not be exported.');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'More options for Work' }).click();
  await page.getByRole('menuitem', { name: 'Export' }).click();
  await expect(page.locator('[aria-live="polite"]')).toHaveText(
    'The calendar could not be exported.',
  );
});
