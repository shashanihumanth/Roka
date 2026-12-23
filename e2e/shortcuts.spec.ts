import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import type { TestServer } from './helpers/server';

const FIRST_RUN_TIME = new Date('2026-12-23T09:00:00Z');
const VIEWS = ['day', 'week', 'month', 'agenda'] as const;
type View = (typeof VIEWS)[number];

function viewPath(view: View, date: string): string {
  return `/${view}/${date}`;
}

async function openAt(page: Page, server: TestServer, url: string): Promise<void> {
  await page.goto(`${server.baseUrl}${url}`);
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeVisible();
}

test('c, t, / and 1-4 work from Day, Week, Month and Agenda views', async ({ page, server }) => {
  await page.clock.install({ time: FIRST_RUN_TIME });

  for (const view of VIEWS) {
    const away = view === 'month' ? viewPath(view, '2027-01') : viewPath(view, '2027-01-15');
    await page.goto(`${server.baseUrl}${away}`);
    await expect(page.getByRole('region', { name: /(Day|Week|Month|Agenda) view/ })).toBeVisible();

    await page.keyboard.press('c');
    const newEvent = page.getByRole('dialog', { name: 'New event' });
    await expect(newEvent).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(newEvent).toBeHidden();

    await page.keyboard.press('/');
    const search = page.getByRole('dialog', { name: 'Search events' });
    await expect(search).toBeVisible();
    await expect(search.getByRole('combobox', { name: 'Search events' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(search).toBeHidden();

    await page.keyboard.press('t');
    await expect(page).toHaveURL(
      view === 'month'
        ? `${server.baseUrl}/month/2026-12`
        : `${server.baseUrl}${viewPath(view, '2026-12-23')}`,
    );

    await page.keyboard.press('1');
    await expect(page).toHaveURL(`${server.baseUrl}/day/2026-12-23`);
    await page.keyboard.press('2');
    await expect(page).toHaveURL(`${server.baseUrl}/week/2026-12-23`);
    await page.keyboard.press('3');
    await expect(page).toHaveURL(`${server.baseUrl}/month/2026-12`);
    await page.keyboard.press('4');
    await expect(page).toHaveURL(`${server.baseUrl}/agenda/2026-12-23`);
  }
});

test('c and / put focus in the new dialog, and Escape returns it to the opener', async ({
  page,
  server,
}) => {
  await page.clock.install({ time: FIRST_RUN_TIME });
  await openAt(page, server, '/week/2026-12-23');

  await page.keyboard.press('c');
  const newEvent = page.getByRole('dialog', { name: 'New event' });
  await expect(newEvent).toBeVisible();
  await expect(newEvent.getByLabel('Title', { exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(newEvent).toBeHidden();
  await expect(page.getByRole('button', { name: 'New event' })).toBeFocused();

  await openAt(page, server, '/week/2026-12-23');
  await page.keyboard.press('/');
  const search = page.getByRole('dialog', { name: 'Search events' });
  await expect(search).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(search).toBeHidden();
  await expect(page.getByRole('button', { name: 'Search events' })).toBeFocused();
});

test('shortcuts do nothing while focus is in an editable field', async ({ page, server }) => {
  await page.clock.install({ time: FIRST_RUN_TIME });
  await openAt(page, server, '/week/2026-12-23');

  await page.getByRole('button', { name: 'New event' }).click();
  const dialog = page.getByRole('dialog', { name: 'New event' });
  const title = dialog.getByLabel('Title', { exact: true });
  await expect(title).toBeFocused();
  await page.keyboard.type('ct/1234');
  await expect(title).toHaveValue('ct/1234');
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(`${server.baseUrl}/week/2026-12-23`);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.keyboard.press('/');
  const search = page.getByRole('dialog', { name: 'Search events' });
  const input = search.getByRole('combobox', { name: 'Search events' });
  await page.keyboard.type('c1t/');
  await expect(input).toHaveValue('c1t/');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page).toHaveURL(`${server.baseUrl}/week/2026-12-23`);
});

test('shortcuts do nothing while a dialog is open, including non-editable controls', async ({
  page,
  server,
}) => {
  await page.clock.install({ time: FIRST_RUN_TIME });
  await openAt(page, server, '/week/2026-12-23');
  const sidebar = page.getByRole('complementary', { name: 'Calendars and navigation' });

  const dialogs = [
    {
      name: 'New event',
      open: async () => {
        await page.getByRole('button', { name: 'New event' }).click();
      },
    },
    {
      name: 'Search events',
      open: async () => {
        await page.getByRole('button', { name: 'Search events' }).click();
      },
    },
    {
      name: 'Settings',
      open: async () => {
        await sidebar.getByRole('button', { name: 'Settings' }).click();
      },
    },
    {
      name: 'Export calendars',
      open: async () => {
        await sidebar.getByRole('button', { name: 'Export', exact: true }).click();
      },
    },
    {
      name: 'Import calendars',
      open: async () => {
        await sidebar.getByRole('button', { name: 'Import .ics' }).click();
      },
    },
    {
      name: 'New calendar',
      open: async () => {
        await sidebar.getByRole('button', { name: 'New calendar' }).click();
      },
    },
  ];

  for (const entry of dialogs) {
    await entry.open();
    const dialog = page.getByRole('dialog', { name: entry.name });
    await expect(dialog).toBeVisible();
    const cancel =
      entry.name === 'New event'
        ? dialog.getByRole('button', { name: 'Cancel' })
        : entry.name === 'Search events'
          ? dialog.getByRole('combobox', { name: 'Search events' })
          : entry.name === 'Export calendars'
            ? dialog.getByRole('button', { name: 'Cancel' })
            : entry.name === 'Import calendars'
              ? dialog.getByRole('button', { name: 'Cancel' })
              : entry.name === 'New calendar'
                ? dialog.getByRole('button', { name: 'Cancel' })
                : dialog.getByRole('button', { name: 'Cancel' });
    await cancel.focus();
    for (const key of ['c', 't', '/', '1', '2', '3', '4']) {
      await page.keyboard.press(key);
    }
    await expect(page.getByRole('dialog', { name: entry.name })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(page).toHaveURL(`${server.baseUrl}/week/2026-12-23`);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
});
