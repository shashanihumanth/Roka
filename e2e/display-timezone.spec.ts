import { test, expect } from './fixtures';

const FIRST_RUN_TIME = new Date('2026-12-23T09:00:00Z');

test.describe('browser display timezone', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('stores the browser timezone on first load and shows it', async ({ page, server }) => {
    await page.clock.install({ time: FIRST_RUN_TIME });
    await page.goto(`${server.baseUrl}/`);

    await expect(page).toHaveURL(/\/week\/2026-12-23$/);
    await expect(page.getByText('America/New_York', { exact: true })).toBeVisible();

    const settings = (await (await fetch(`${server.baseUrl}/api/settings`)).json()) as {
      displayTimezone: string | null;
    };
    expect(settings.displayTimezone).toBe('America/New_York');

    await page.reload();
    await expect(page.getByText('America/New_York', { exact: true })).toBeVisible();
    const afterReload = (await (await fetch(`${server.baseUrl}/api/settings`)).json()) as {
      displayTimezone: string | null;
    };
    expect(afterReload.displayTimezone).toBe('America/New_York');
  });
});

test.describe('server timezone fallback', () => {
  test.use({ serverTZ: 'Asia/Tokyo' });

  test('falls back to the server timezone when the browser cannot report one', async ({
    page,
    server,
  }) => {
    await page.addInitScript(() => {
      // eslint-disable-next-line @typescript-eslint/unbound-method -- called with an explicit this below.
      const original = Intl.DateTimeFormat.prototype.resolvedOptions;
      Intl.DateTimeFormat.prototype.resolvedOptions = function (this: Intl.DateTimeFormat) {
        return { ...original.call(this), timeZone: '' };
      };
    });
    await page.clock.install({ time: FIRST_RUN_TIME });
    await page.goto(`${server.baseUrl}/`);

    await expect(page.getByText('Asia/Tokyo', { exact: true })).toBeVisible();
    const settings = (await (await fetch(`${server.baseUrl}/api/settings`)).json()) as {
      displayTimezone: string | null;
    };
    expect(settings.displayTimezone).toBe('Asia/Tokyo');
  });
});
