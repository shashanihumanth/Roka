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

function sidebar(page: Page) {
  return page.getByRole('complementary', { name: 'Calendars and navigation' });
}

function importDialog(page: Page) {
  return page.getByRole('dialog', { name: 'Import calendars' });
}

async function openImport(page: Page): Promise<ReturnType<typeof importDialog>> {
  const trigger = sidebar(page).getByRole('button', { name: 'Import .ics' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = importDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

async function importedEvents(server: TestServer, from: string, to: string): Promise<string[]> {
  const response = await fetch(
    `${server.baseUrl}/api/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  const events = (await response.json()) as { title: string }[];
  return events.map((event) => event.title).sort();
}

test('imports a single .ics into a new calendar from the sidebar and reports the result', async ({
  page,
  server,
}) => {
  await openWeek(page, server);

  const dialog = await openImport(page);
  await expect(dialog.getByRole('button', { name: 'Import', exact: true })).toBeDisabled();
  const results = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(results.violations)).toEqual([]);

  await dialog.getByLabel('Files').setInputFiles(fixture('single.ics'));
  const target = dialog.getByLabel('Import into');
  await expect(target).toBeVisible();
  await expect(target.getByRole('option', { name: 'Personal' })).toHaveCount(1);
  await expect(target).toHaveValue('');
  await expect(dialog.getByText('single.ics', { exact: true })).toBeVisible();

  const importButton = dialog.getByRole('button', { name: 'Import', exact: true });
  await importButton.focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('heading', { name: 'Import report' })).toBeVisible();
  await expect(
    dialog.getByText('2 events created, 0 skipped, 0 unsupported, 1 calendar added.'),
  ).toBeVisible();
  await expect(dialog.getByText('Created calendar Travel 2026')).toBeVisible();
  await expect(dialog.getByText('2 created, 0 skipped, 0 unsupported')).toBeVisible();
  await expect(dialog.getByText(/Ignored 1 VALARM, 1 ATTENDEE, and 1 ATTACH\./)).toBeVisible();

  const reportResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(reportResults.violations)).toEqual([]);

  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  await expect(sidebar(page).getByRole('button', { name: 'Import .ics' })).toBeFocused();
  await expect(sidebar(page).getByText('Travel 2026')).toBeVisible();
  await expect(page.locator('[aria-live="polite"]')).toHaveText(
    'Import finished: 2 created, 0 skipped, 0 unsupported.',
  );
  await expect(page.getByText('Train to Lyon', { exact: true })).toBeVisible();
  await expect(page.getByText('Winter break', { exact: true })).toBeVisible();
});

test('imports several .ics files as one new calendar each', async ({ page, server }) => {
  await openWeek(page, server);
  const dialog = await openImport(page);

  await dialog.getByLabel('Files').setInputFiles([fixture('work.ics'), fixture('home.ics')]);
  await expect(dialog.getByLabel('Import into')).toHaveCount(0);
  await expect(dialog.getByText('Each file will be imported into a new calendar.')).toBeVisible();
  await expect(dialog.getByText('work.ics', { exact: true })).toBeVisible();
  await expect(dialog.getByText('home.ics', { exact: true })).toBeVisible();

  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Import report' })).toBeVisible();
  await expect(
    dialog.getByText('3 events created, 0 skipped, 0 unsupported, 2 calendars added.'),
  ).toBeVisible();
  await expect(dialog.getByText('Created calendar Work')).toBeVisible();
  await expect(dialog.getByText('Created calendar home')).toBeVisible();

  const results = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(results.violations)).toEqual([]);

  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  await expect(sidebar(page).getByText('Work')).toBeVisible();
  await expect(sidebar(page).getByText('home')).toBeVisible();
  expect(await importedEvents(server, '2026-12-22', '2026-12-27')).toEqual([
    'Design review',
    'Family dinner',
    'Team standup',
  ]);
});

test('imports a .zip of .ics files as new calendars', async ({ page, server }) => {
  await openWeek(page, server);
  const dialog = await openImport(page);

  await dialog.getByLabel('Files').setInputFiles(fixture('bundle.zip'));
  await expect(dialog.getByLabel('Import into')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Import report' })).toBeVisible();
  await expect(
    dialog.getByText('3 events created, 0 skipped, 0 unsupported, 2 calendars added.'),
  ).toBeVisible();
  await expect(dialog.getByText('Created calendar Work')).toBeVisible();
  await expect(dialog.getByText('Created calendar home')).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  await expect(sidebar(page).getByText('Work')).toBeVisible();
  await expect(sidebar(page).getByText('home')).toBeVisible();
  expect(await importedEvents(server, '2026-12-22', '2026-12-27')).toEqual([
    'Design review',
    'Family dinner',
    'Team standup',
  ]);
});

test('skips duplicate UIDs when importing into an existing calendar again', async ({
  page,
  server,
}) => {
  await openWeek(page, server);

  let dialog = await openImport(page);
  await dialog.getByLabel('Files').setInputFiles(fixture('single.ics'));
  await dialog.getByLabel('Import into').selectOption({ label: 'Personal' });
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Import report' })).toBeVisible();
  await expect(dialog.getByText('Imported into Personal')).toBeVisible();
  await expect(dialog.getByText('2 created, 0 skipped, 0 unsupported')).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  expect(await importedEvents(server, '2026-12-24', '2026-12-28')).toEqual([
    'Train to Lyon',
    'Winter break',
  ]);
  await expect(sidebar(page).getByText('Travel 2026')).toHaveCount(0);

  dialog = await openImport(page);
  await dialog.getByLabel('Files').setInputFiles(fixture('single.ics'));
  await dialog.getByLabel('Import into').selectOption({ label: 'Personal' });
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Import report' })).toBeVisible();
  await expect(dialog.getByText('0 events created, 2 skipped, 0 unsupported.')).toBeVisible();
  await expect(dialog.getByText('0 created, 2 skipped, 0 unsupported')).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(results.violations)).toEqual([]);
  await dialog.getByRole('button', { name: 'Done' }).click();
  expect(await importedEvents(server, '2026-12-24', '2026-12-28')).toEqual([
    'Train to Lyon',
    'Winter break',
  ]);
});

test('reports a file that is not iCalendar without importing anything', async ({
  page,
  server,
}) => {
  await openWeek(page, server);
  const dialog = await openImport(page);

  await dialog.getByLabel('Files').setInputFiles(fixture('broken.ics'));
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Import report' })).toBeVisible();
  await expect(dialog.getByText('1 file failed')).toBeVisible();
  await expect(dialog.getByRole('alert')).toContainText('The file could not be read as iCalendar.');
  await expect(dialog.getByText('Created calendar', { exact: false })).toHaveCount(0);

  const results = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(results.violations)).toEqual([]);

  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  expect(await importedEvents(server, '2026-12-01', '2027-01-31')).toEqual([]);
  await expect(sidebar(page).getByText('broken')).toHaveCount(0);
});

test('shows a request error in the dialog and lets the user try again', async ({
  page,
  server,
}) => {
  await openWeek(page, server);
  await page.route('**/api/import', (route) =>
    route.fulfill({
      status: 413,
      contentType: 'application/json',
      body: JSON.stringify({
        error: 'Import uploads can be at most 20 MiB.',
        code: 'upload_too_large',
      }),
    }),
  );

  const dialog = await openImport(page);
  await dialog.getByLabel('Files').setInputFiles(fixture('single.ics'));
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Import uploads can be at most 20 MiB.');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Files')).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'Import', exact: true })).toBeEnabled();
  await expect(sidebar(page).getByText('Travel 2026')).toHaveCount(0);

  await page.unroute('**/api/import');
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Import report' })).toBeVisible();
  await expect(dialog.getByText('Created calendar Travel 2026')).toBeVisible();
});

test('shows progress while an import is running', async ({ page, server }) => {
  await openWeek(page, server);

  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/import', async (route) => {
    await gate;
    await route.continue();
  });

  const dialog = await openImport(page);
  await dialog.getByLabel('Files').setInputFiles(fixture('single.ics'));
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('progressbar', { name: 'Import progress' })).toBeVisible();
  await expect(dialog.locator('.import-dialog__progress')).toContainText(/Uploading|Importing/);
  await expect(dialog.getByRole('button', { name: 'Importing…' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();

  release?.();
  await expect(dialog.getByRole('heading', { name: 'Import report' })).toBeVisible();
  await page.unroute('**/api/import');
});
