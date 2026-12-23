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
});

export { expect };
