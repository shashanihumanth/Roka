import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CalendarSummary, Settings } from '@roka/core';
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

async function start(dataDir?: string): Promise<TestServer> {
  const server = await startServer(dataDir === undefined ? {} : { dataDir });
  servers.push(server);
  return server;
}

async function freshDataDir(): Promise<string> {
  const dataDir = await mkdtemp(join(tmpdir(), 'roka-settings-'));
  dataDirs.push(dataDir);
  return dataDir;
}

describe('GET /api/settings', () => {
  it('returns the first-run settings with an unset display timezone', async () => {
    const server = await start();

    const response = await fetch(`${server.baseUrl}/api/settings`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.get('x-roka-server-timezone')).toBeTruthy();
    await expect(response.json()).resolves.toEqual({
      displayTimezone: null,
      weekStart: 'monday',
      timeFormat: '24h',
      defaultView: 'week',
    });
  });
});

describe('GET /api/calendars', () => {
  it('returns one visible Personal calendar with a palette colour', async () => {
    const server = await start();

    const response = await fetch(`${server.baseUrl}/api/calendars`);

    expect(response.status).toBe(200);
    const calendars = (await response.json()) as CalendarSummary[];
    expect(calendars).toHaveLength(1);
    expect(calendars[0]).toMatchObject({
      name: 'Personal',
      color: 'blue',
      visible: true,
      eventCount: 0,
    });
    expect(typeof calendars[0]?.id).toBe('string');
  });
});

describe('PATCH /api/settings', () => {
  it('updates the supplied fields and still returns every setting', async () => {
    const server = await start();

    const response = await fetch(`${server.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: server.baseUrl },
      body: JSON.stringify({
        displayTimezone: 'Asia/Kolkata',
        weekStart: 'sunday',
        timeFormat: '12h',
        defaultView: 'day',
      }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      displayTimezone: 'Asia/Kolkata',
      weekStart: 'sunday',
      timeFormat: '12h',
      defaultView: 'day',
    });

    const readBack = await fetch(`${server.baseUrl}/api/settings`);
    await expect(readBack.json()).resolves.toEqual({
      displayTimezone: 'Asia/Kolkata',
      weekStart: 'sunday',
      timeFormat: '12h',
      defaultView: 'day',
    });
  });

  it('persists the stored display timezone across a restart', async () => {
    const dataDir = await freshDataDir();
    const first = await start(dataDir);

    const patch = await fetch(`${first.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: first.baseUrl },
      body: JSON.stringify({ displayTimezone: 'America/New_York' }),
    });
    expect(patch.status).toBe(200);
    await first.stop();
    servers.splice(servers.indexOf(first), 1);

    const second = await start(dataDir);
    const response = await fetch(`${second.baseUrl}/api/settings`);
    const settings = (await response.json()) as Settings;
    expect(settings.displayTimezone).toBe('America/New_York');
    expect(settings.weekStart).toBe('monday');

    const calendars = (await (
      await fetch(`${second.baseUrl}/api/calendars`)
    ).json()) as CalendarSummary[];
    expect(calendars).toHaveLength(1);
    expect(calendars[0]?.name).toBe('Personal');
  });

  it('rejects invalid values and unknown fields without changing the row', async () => {
    const server = await start();
    const invalidBodies: unknown[] = [
      { displayTimezone: 'Not/AZone' },
      { displayTimezone: '' },
      { displayTimezone: 42 },
      { weekStart: 'friday' },
      { timeFormat: '36h' },
      { defaultView: 'year' },
      { unknownSetting: true },
      {},
      [],
      'monday',
    ];

    for (const body of invalidBodies) {
      const response = await patchSettings(server, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      const payload = (await response.json()) as { error?: string };
      expect(payload.error, JSON.stringify(body)).toBeTruthy();
    }

    const response = await fetch(`${server.baseUrl}/api/settings`);
    await expect(response.json()).resolves.toEqual({
      displayTimezone: null,
      weekStart: 'monday',
      timeFormat: '24h',
      defaultView: 'week',
    });
  });
});

function patchSettings(server: TestServer, body: unknown): Promise<Response> {
  return fetch(`${server.baseUrl}/api/settings`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
}
