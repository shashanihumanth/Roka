import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type TestServer } from './helpers/server.js';

const dataDirs: string[] = [];
const servers: TestServer[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.stop();
  }
  for (const dataDir of dataDirs.splice(0)) {
    await rm(dataDir, { recursive: true, force: true });
  }
});

describe('database migrations', () => {
  it('applies ordered migrations to a fresh data directory and records them once', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'roka-migrations-'));
    dataDirs.push(dataDir);

    const first = await startServer({ dataDir });
    servers.push(first);
    expect(existsSync(join(dataDir, 'roka.sqlite'))).toBe(true);
    const firstHealth = await getHealth(first.baseUrl);
    expect(firstHealth).toEqual({ status: 'ok', schemaVersion: 4 });
    await first.stop();
    servers.splice(servers.indexOf(first), 1);

    const second = await startServer({ dataDir });
    servers.push(second);
    const secondHealth = await getHealth(second.baseUrl);
    expect(secondHealth).toEqual(firstHealth);
  });
});

interface HealthBody {
  status: string;
  schemaVersion: number;
}

async function getHealth(baseUrl: string): Promise<HealthBody> {
  const response = await fetch(`${baseUrl}/api/health`);
  expect(response.status).toBe(200);
  return (await response.json()) as HealthBody;
}
