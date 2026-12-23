import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CalendarSummary, EventOccurrence, EventRecord } from '@roka/core';
import { startServer, type TestServer } from './helpers/server.js';

const servers: TestServer[] = [];
const dataDirs: string[] = [];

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
  const dataDir = await mkdtemp(join(tmpdir(), 'roka-events-'));
  dataDirs.push(dataDir);
  return dataDir;
}

async function setDisplayTimezone(server: TestServer, displayTimezone: string): Promise<void> {
  const response = await fetch(`${server.baseUrl}/api/settings`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify({ displayTimezone }),
  });
  expect(response.status).toBe(200);
}

function postEvent(server: TestServer, body: unknown): Promise<Response> {
  return fetch(`${server.baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
}

function patchEvent(server: TestServer, id: string, body: unknown): Promise<Response> {
  return fetch(`${server.baseUrl}/api/events/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
}

async function createEvent(server: TestServer, body: unknown): Promise<EventRecord> {
  const response = await postEvent(server, body);
  expect(response.status).toBe(201);
  return (await response.json()) as EventRecord;
}

function getEvent(server: TestServer, id: string): Promise<Response> {
  return fetch(`${server.baseUrl}/api/events/${id}`);
}

async function listOccurrences(
  server: TestServer,
  from: string,
  to: string,
): Promise<EventOccurrence[]> {
  const response = await fetch(
    `${server.baseUrl}/api/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as EventOccurrence[];
}

async function deleteEvent(
  server: TestServer,
  id: string,
): Promise<{ undoToken: string; expiresAt: string }> {
  const response = await fetch(`${server.baseUrl}/api/events/${id}`, {
    method: 'DELETE',
    headers: { origin: server.baseUrl },
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { undoToken: string; expiresAt: string };
}

function undo(server: TestServer, token: string): Promise<Response> {
  return fetch(`${server.baseUrl}/api/undo/${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { origin: server.baseUrl },
  });
}

describe('events API', () => {
  it('creates a timed event anchored to the display timezone and lists it as an occurrence', async () => {
    const server = await start();
    await setDisplayTimezone(server, 'Asia/Kolkata');

    const response = await postEvent(server, {
      calendarId: 'personal',
      title: 'Weekly planning',
      kind: 'timed',
      startUtc: '2026-12-23T09:00:00.000Z',
      endUtc: '2026-12-23T10:00:00.000Z',
      location: 'Kitchen',
      description: 'Plan the week',
    });

    expect(response.status).toBe(201);
    const created = (await response.json()) as EventRecord;
    expect(created).toMatchObject({
      calendarId: 'personal',
      title: 'Weekly planning',
      location: 'Kitchen',
      description: 'Plan the week',
      kind: 'timed',
      startUtc: '2026-12-23T09:00:00.000Z',
      endUtc: '2026-12-23T10:00:00.000Z',
      timezone: 'Asia/Kolkata',
      isSeries: false,
    });
    expect(typeof created.id).toBe('string');
    expect(typeof created.uid).toBe('string');

    const detail = await getEvent(server, created.id);
    expect(detail.status).toBe(200);
    await expect(detail.json()).resolves.toEqual(created);

    const occurrences = await listOccurrences(server, '2026-12-21', '2026-12-28');
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toMatchObject({
      eventId: created.id,
      occurrenceStart: '2026-12-23T09:00:00.000Z',
      calendarId: 'personal',
      title: 'Weekly planning',
      location: 'Kitchen',
      description: 'Plan the week',
      kind: 'timed',
      startUtc: '2026-12-23T09:00:00.000Z',
      endUtc: '2026-12-23T10:00:00.000Z',
      timezone: 'Asia/Kolkata',
      isSeries: false,
    });
  });

  it('creates an all-day event with an inclusive start and exclusive end, and matches by date overlap', async () => {
    const server = await start();

    const created = await createEvent(server, {
      calendarId: 'personal',
      title: 'Winter break',
      kind: 'all_day',
      startDate: '2026-12-24',
      endDate: '2026-12-27',
      location: '',
      description: '',
    });

    expect(created).toMatchObject({
      kind: 'all_day',
      startDate: '2026-12-24',
      endDate: '2026-12-27',
      isSeries: false,
    });
    const timedOccurrence = await listOccurrences(server, '2026-12-23', '2026-12-25');
    expect(timedOccurrence).toHaveLength(1);
    expect(timedOccurrence[0]).toMatchObject({
      eventId: created.id,
      occurrenceStart: '2026-12-24',
      kind: 'all_day',
      startDate: '2026-12-24',
      endDate: '2026-12-27',
    });

    expect(await listOccurrences(server, '2026-12-27', '2026-12-28')).toEqual([]);
    expect(await listOccurrences(server, '2026-12-26', '2026-12-28')).toHaveLength(1);
    expect(await listOccurrences(server, '2026-12-21', '2026-12-24')).toEqual([]);
  });

  it('matches timed events in the display timezone, including events that started before the range', async () => {
    const server = await start();
    await setDisplayTimezone(server, 'America/New_York');

    const created = await createEvent(server, {
      calendarId: 'personal',
      title: 'Late call',
      kind: 'timed',
      startUtc: '2026-12-23T02:00:00.000Z',
      endUtc: '2026-12-23T03:00:00.000Z',
    });

    expect(created).toMatchObject({ timezone: 'America/New_York' });
    expect(await listOccurrences(server, '2026-12-22', '2026-12-23')).toHaveLength(1);
    expect(await listOccurrences(server, '2026-12-23', '2026-12-24')).toEqual([]);
    expect(await listOccurrences(server, '2026-12-21', '2026-12-24')).toHaveLength(1);
  });

  it('lists occurrences in start order across calendars', async () => {
    const server = await start();
    await setDisplayTimezone(server, 'UTC');

    await createEvent(server, {
      calendarId: 'personal',
      title: 'Later',
      kind: 'timed',
      startUtc: '2026-12-23T15:00:00.000Z',
      endUtc: '2026-12-23T16:00:00.000Z',
    });
    await createEvent(server, {
      calendarId: 'personal',
      title: 'Earlier',
      kind: 'timed',
      startUtc: '2026-12-23T09:00:00.000Z',
      endUtc: '2026-12-23T10:00:00.000Z',
    });

    const occurrences = await listOccurrences(server, '2026-12-23', '2026-12-24');
    expect(occurrences.map((occurrence) => occurrence.title)).toEqual(['Earlier', 'Later']);
  });

  it('allows an empty title and stores location and description as plain text', async () => {
    const server = await start();

    const created = await createEvent(server, {
      calendarId: 'personal',
      title: '',
      kind: 'timed',
      startUtc: '2026-12-23T09:00:00.000Z',
      endUtc: '2026-12-23T10:00:00.000Z',
      location: '<script>alert(1)</script> & 2nd floor',
      description: 'Line one\nLine two <b>not bold</b>',
    });

    expect(created.title).toBe('');
    expect(created.location).toBe('<script>alert(1)</script> & 2nd floor');
    expect(created.description).toBe('Line one\nLine two <b>not bold</b>');
  });

  it('rejects invalid event bodies without storing anything', async () => {
    const server = await start();
    const validTimed = {
      calendarId: 'personal',
      title: 'Valid',
      kind: 'timed',
      startUtc: '2026-12-23T09:00:00.000Z',
      endUtc: '2026-12-23T10:00:00.000Z',
    };

    const invalidBodies: unknown[] = [
      [],
      'timed',
      {},
      { ...validTimed, calendarId: 'missing' },
      { ...validTimed, calendarId: 42 },
      { ...validTimed, kind: 'recurring' },
      { ...validTimed, startUtc: undefined },
      { ...validTimed, endUtc: undefined },
      { ...validTimed, startUtc: 'not-a-date' },
      { ...validTimed, startUtc: '2026-12-23' },
      { ...validTimed, endUtc: '2026-12-23T09:00:00.000Z' },
      { ...validTimed, endUtc: '2026-12-23T08:00:00.000Z' },
      { ...validTimed, timezone: 'Asia/Kolkata' },
      { ...validTimed, startDate: '2026-12-23' },
      { ...validTimed, unknownField: true },
      { ...validTimed, title: 12 },
      { ...validTimed, location: null },
      { ...validTimed, description: ['text'] },
      {
        calendarId: 'personal',
        title: 'All day',
        kind: 'all_day',
        startDate: '2026-12-23',
        endDate: '2026-12-23',
      },
      {
        calendarId: 'personal',
        title: 'All day',
        kind: 'all_day',
        startDate: '2026-02-30',
        endDate: '2026-03-01',
      },
      {
        calendarId: 'personal',
        title: 'All day',
        kind: 'all_day',
        startDate: '2026-12-23',
        endDate: '2026-12-24',
        startUtc: '2026-12-23T09:00:00.000Z',
      },
    ];

    for (const body of invalidBodies) {
      const response = await postEvent(server, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      const payload = (await response.json()) as { error?: unknown };
      expect(typeof payload.error, JSON.stringify(body)).toBe('string');
      expect((payload.error as string).length).toBeGreaterThan(0);
    }

    expect(await listOccurrences(server, '2026-12-01', '2027-01-01')).toEqual([]);
  });

  it('updates an event, keeps its event timezone, and can switch between timed and all-day', async () => {
    const server = await start();
    await setDisplayTimezone(server, 'Asia/Kolkata');
    const created = await createEvent(server, {
      calendarId: 'personal',
      title: 'Weekly planning',
      kind: 'timed',
      startUtc: '2026-12-23T09:00:00.000Z',
      endUtc: '2026-12-23T10:00:00.000Z',
    });

    const renamed = await patchEvent(server, created.id, {
      title: 'Planning',
      location: 'Office',
      description: 'Bring notes',
      startUtc: '2026-12-23T09:30:00.000Z',
      endUtc: '2026-12-23T11:00:00.000Z',
    });
    expect(renamed.status).toBe(200);
    await expect(renamed.json()).resolves.toMatchObject({
      id: created.id,
      title: 'Planning',
      location: 'Office',
      description: 'Bring notes',
      kind: 'timed',
      startUtc: '2026-12-23T09:30:00.000Z',
      endUtc: '2026-12-23T11:00:00.000Z',
      timezone: 'Asia/Kolkata',
    });

    const switched = await patchEvent(server, created.id, {
      kind: 'all_day',
      startDate: '2026-12-24',
      endDate: '2026-12-26',
    });
    expect(switched.status).toBe(200);
    const allDay = (await switched.json()) as EventRecord;
    expect(allDay).toMatchObject({
      kind: 'all_day',
      startDate: '2026-12-24',
      endDate: '2026-12-26',
    });
    expect(allDay).not.toHaveProperty('startUtc');
    expect(allDay).not.toHaveProperty('endUtc');
    expect(allDay).not.toHaveProperty('timezone');

    const invalid = await patchEvent(server, created.id, { title: 'x', timezone: 'UTC' });
    expect(invalid.status).toBe(400);
    const backwards = await patchEvent(server, created.id, {
      startDate: '2026-12-26',
      endDate: '2026-12-26',
    });
    expect(backwards.status).toBe(400);
    const empty = await patchEvent(server, created.id, {});
    expect(empty.status).toBe(400);
    expect((await patchEvent(server, 'missing', { title: 'x' })).status).toBe(404);
  });

  it('deletes an event with a five-second single-use undo token that restores it', async () => {
    const server = await start();
    await setDisplayTimezone(server, 'UTC');
    const created = await createEvent(server, {
      calendarId: 'personal',
      title: 'Grocery run',
      kind: 'timed',
      startUtc: '2026-12-23T13:00:00.000Z',
      endUtc: '2026-12-23T14:00:00.000Z',
    });

    const before = Date.now();
    const deletion = await deleteEvent(server, created.id);
    const expiresAt = new Date(deletion.expiresAt).getTime();
    expect(typeof deletion.undoToken).toBe('string');
    expect(deletion.undoToken.length).toBeGreaterThan(0);
    expect(expiresAt - before).toBeGreaterThan(3_500);
    expect(expiresAt - before).toBeLessThan(6_500);

    expect((await getEvent(server, created.id)).status).toBe(404);
    expect(await listOccurrences(server, '2026-12-23', '2026-12-24')).toEqual([]);

    const restored = await undo(server, deletion.undoToken);
    expect(restored.status).toBe(200);
    await expect(restored.json()).resolves.toMatchObject({ id: created.id, title: 'Grocery run' });
    await expect((await getEvent(server, created.id)).json()).resolves.toMatchObject({
      id: created.id,
      title: 'Grocery run',
    });
    expect(await listOccurrences(server, '2026-12-23', '2026-12-24')).toHaveLength(1);

    expect((await undo(server, deletion.undoToken)).status).toBe(404);
    expect((await undo(server, 'unknown-token')).status).toBe(404);
    expect(
      (
        await fetch(`${server.baseUrl}/api/events/missing`, {
          method: 'DELETE',
          headers: { origin: server.baseUrl },
        })
      ).status,
    ).toBe(404);
  });

  it('expires undo after five seconds and leaves the deletion in place', async () => {
    const server = await start();
    await setDisplayTimezone(server, 'UTC');
    const created = await createEvent(server, {
      calendarId: 'personal',
      title: 'Short lived',
      kind: 'timed',
      startUtc: '2026-12-23T13:00:00.000Z',
      endUtc: '2026-12-23T14:00:00.000Z',
    });
    const deletion = await deleteEvent(server, created.id);

    await new Promise((resolvePromise) => setTimeout(resolvePromise, 5_200));

    expect((await undo(server, deletion.undoToken)).status).toBe(410);
    expect((await getEvent(server, created.id)).status).toBe(404);
  });

  it('does not carry undo across a server restart', async () => {
    const dataDir = await freshDataDir();
    const first = await start(dataDir);
    await setDisplayTimezone(first, 'UTC');
    const created = await createEvent(first, {
      calendarId: 'personal',
      title: 'Restart proof',
      kind: 'timed',
      startUtc: '2026-12-23T13:00:00.000Z',
      endUtc: '2026-12-23T14:00:00.000Z',
    });
    const deletion = await deleteEvent(first, created.id);
    await first.stop();
    servers.splice(servers.indexOf(first), 1);

    const second = await start(dataDir);
    expect((await undo(second, deletion.undoToken)).status).toBe(404);
    expect((await getEvent(second, created.id)).status).toBe(404);
    expect(await listOccurrences(second, '2026-12-23', '2026-12-24')).toEqual([]);
  });

  it('counts stored events per calendar', async () => {
    const server = await start();
    const initial = (await (
      await fetch(`${server.baseUrl}/api/calendars`)
    ).json()) as CalendarSummary[];
    expect(initial[0]?.eventCount).toBe(0);

    const first = await createEvent(server, {
      calendarId: 'personal',
      title: 'One',
      kind: 'timed',
      startUtc: '2026-12-23T09:00:00.000Z',
      endUtc: '2026-12-23T10:00:00.000Z',
    });
    await createEvent(server, {
      calendarId: 'personal',
      title: 'Two',
      kind: 'all_day',
      startDate: '2026-12-24',
      endDate: '2026-12-25',
    });

    const withEvents = (await (
      await fetch(`${server.baseUrl}/api/calendars`)
    ).json()) as CalendarSummary[];
    expect(withEvents[0]?.eventCount).toBe(2);

    const deletion = await deleteEvent(server, first.id);
    expect((await undo(server, deletion.undoToken)).status).toBe(200);
    await fetch(`${server.baseUrl}/api/events/${first.id}`, {
      method: 'DELETE',
      headers: { origin: server.baseUrl },
    });
    const afterDelete = (await (
      await fetch(`${server.baseUrl}/api/calendars`)
    ).json()) as CalendarSummary[];
    expect(afterDelete[0]?.eventCount).toBe(1);
  });

  it('validates the occurrence date range query', async () => {
    const server = await start();
    const invalidQueries = [
      '',
      '?from=2026-12-21',
      '?to=2026-12-28',
      '?from=2026-12-21&to=2026-12-21',
      '?from=2026-12-28&to=2026-12-21',
      '?from=2026-02-30&to=2026-03-02',
      '?from=2026-12-21&to=not-a-date',
    ];

    for (const query of invalidQueries) {
      const response = await fetch(`${server.baseUrl}/api/events${query}`);
      expect(response.status, query).toBe(400);
      const payload = (await response.json()) as { error?: unknown };
      expect(typeof payload.error, query).toBe('string');
    }
  });
});
