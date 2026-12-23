import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type TestServer } from './helpers/server.js';

const directories: string[] = [];
const servers: TestServer[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.stop();
  }
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

async function buildWebDir(): Promise<string> {
  const webDir = await mkdtemp(join(tmpdir(), 'roka-web-'));
  directories.push(webDir);
  await writeFile(
    join(webDir, 'index.html'),
    '<!doctype html><html lang="en"><head><title>Roka</title></head><body><div id="root">Roka shell</div></body></html>',
  );
  await writeFile(join(webDir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  return webDir;
}

describe('built web app serving', () => {
  it('serves the shell for the root and for deep links, and serves the API from the same process', async () => {
    const webDir = await buildWebDir();
    const server = await startServer({ env: { ROKA_WEB_DIR: webDir } });
    servers.push(server);

    const root = await fetch(`${server.baseUrl}/`, { headers: { accept: 'text/html' } });
    expect(root.status).toBe(200);
    expect(root.headers.get('content-type')).toContain('text/html');
    expect(await root.text()).toContain('Roka shell');

    const deepLink = await fetch(`${server.baseUrl}/week/2026-12-23`, {
      headers: { accept: 'text/html' },
    });
    expect(deepLink.status).toBe(200);
    expect(await deepLink.text()).toContain('Roka shell');

    const asset = await fetch(`${server.baseUrl}/favicon.svg`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get('content-type')).toContain('image/svg+xml');

    const health = await fetch(`${server.baseUrl}/api/health`);
    expect(health.status).toBe(200);
    await expect(health.json()).resolves.toMatchObject({ status: 'ok', schemaVersion: 4 });

    const missingApi = await fetch(`${server.baseUrl}/api/does-not-exist`);
    expect(missingApi.status).toBe(404);
    await expect(missingApi.json()).resolves.toEqual({ error: 'Not found' });
  });

  it('explains how to build the web app when no build output is present', async () => {
    const server = await startServer({
      env: { ROKA_WEB_DIR: join(tmpdir(), 'roka-web-missing-directory') },
    });
    servers.push(server);

    const response = await fetch(`${server.baseUrl}/`, { headers: { accept: 'text/html' } });

    expect(response.status).toBe(503);
    expect(response.headers.get('content-type')).toContain('text/plain');
    expect(await response.text()).toContain('pnpm build');
  });
});
