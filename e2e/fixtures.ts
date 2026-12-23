import { test as base, expect } from '@playwright/test';
import { startServer, type TestServer } from './helpers/server';

interface Fixtures {
  serverTZ: string;
  server: TestServer;
}

export const test = base.extend<Fixtures>({
  serverTZ: ['UTC', { option: true }],
  server: async ({ serverTZ }, use) => {
    const server = await startServer({ env: { TZ: serverTZ } });
    await use(server);
    await server.stop();
  },
  page: async ({ page, server }, use) => {
    const appOrigin = new URL(server.baseUrl).origin;
    const offOriginRequests: string[] = [];

    await page.route('**/*', async (route) => {
      const url = route.request().url();
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        await route.continue();
        return;
      }
      if (
        (parsed.protocol === 'http:' ||
          parsed.protocol === 'https:' ||
          parsed.protocol === 'ws:' ||
          parsed.protocol === 'wss:') &&
        parsed.origin !== appOrigin
      ) {
        offOriginRequests.push(url);
        await route.abort('blockedbyclient');
        return;
      }
      await route.continue();
    });
    page.on('websocket', (socket) => {
      const parsed = new URL(socket.url());
      if (parsed.origin !== appOrigin) {
        offOriginRequests.push(socket.url());
      }
    });

    await use(page);
    expect(offOriginRequests, `Requests outside the app origin ${appOrigin}`).toEqual([]);
  },
});

export { expect };
