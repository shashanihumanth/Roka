import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { EventOccurrence, EventRecord } from '@roka/core';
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

async function start(displayTimezone = 'UTC'): Promise<TestServer> {
  const server = await startServer();
  servers.push(server);
  const response = await fetch(`${server.baseUrl}/api/settings`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify({ displayTimezone }),
  });
  expect(response.status).toBe(200);
  return server;
}

function postEvent(server: TestServer, body: unknown): Promise<Response> {
  return fetch(`${server.baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
}

function patchEvent(server: TestServer, id: string, body: unknown, query = ''): Promise<Response> {
  return fetch(`${server.baseUrl}/api/events/${id}${query}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
}

function deleteEvent(server: TestServer, id: string, query = ''): Promise<Response> {
  return fetch(`${server.baseUrl}/api/events/${id}${query}`, {
    method: 'DELETE',
    headers: { origin: server.baseUrl },
  });
}

function undo(server: TestServer, token: string): Promise<Response> {
  return fetch(`${server.baseUrl}/api/undo/${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { origin: server.baseUrl },
  });
}

async function createEvent(server: TestServer, body: unknown): Promise<EventRecord> {
  const response = await postEvent(server, body);
  expect(response.status).toBe(201);
  return (await response.json()) as EventRecord;
}

async function getEvent(server: TestServer, id: string): Promise<EventRecord> {
  const response = await fetch(`${server.baseUrl}/api/events/${id}`);
  expect(response.status).toBe(200);
  return (await response.json()) as EventRecord;
}

async function listOccurrences(
  server: TestServer,
  from = '2026-12-21',
  to = '2027-01-10',
): Promise<EventOccurrence[]> {
  const response = await fetch(
    `${server.baseUrl}/api/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as EventOccurrence[];
}

function weeklySeries(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    calendarId: 'personal',
    title: 'Team sync',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
    recurrence: {
      frequency: 'weekly',
      interval: 1,
      weekdays: [1, 3, 5],
      end: { kind: 'never' },
    },
    ...overrides,
  };
}

function dailyCounted(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    calendarId: 'personal',
    title: 'Counted',
    kind: 'timed',
    startUtc: '2026-12-21T09:00:00.000Z',
    endUtc: '2026-12-21T10:00:00.000Z',
    recurrence: { frequency: 'daily', interval: 1, end: { kind: 'after', count: 6 } },
    ...overrides,
  };
}

function starts(occurrences: EventOccurrence[]): string[] {
  return occurrences.map((occurrence) => occurrence.occurrenceStart);
}

describe('occurrence scope API', () => {
  it('detaches one occurrence with This event and records its origin in the series detail', async () => {
    const server = await start();
    const series = await createEvent(server, weeklySeries());

    const response = await patchEvent(
      server,
      series.id,
      { title: 'Team sync moved', location: 'Room 2' },
      '?scope=this&occurrenceStart=2026-12-25T10:00:00.000Z',
    );
    expect(response.status).toBe(200);
    const { event: detached, series: updatedSeries } = (await response.json()) as {
      event: EventRecord;
      series: EventRecord;
    };
    expect(detached).toMatchObject({
      title: 'Team sync moved',
      location: 'Room 2',
      kind: 'timed',
      startUtc: '2026-12-25T10:00:00.000Z',
      endUtc: '2026-12-25T11:00:00.000Z',
      isSeries: false,
      recurrence: null,
    });
    expect(detached.id).not.toBe(series.id);
    expect(detached.uid).not.toBe(series.uid);

    expect(updatedSeries).toMatchObject({
      id: series.id,
      title: 'Team sync',
      isSeries: true,
      detachedEventCount: 1,
      recurrence: { frequency: 'weekly', interval: 1, weekdays: [1, 3, 5] },
    });
    expect(updatedSeries).toMatchObject({ startUtc: '2026-12-23T10:00:00.000Z' });

    const occurrences = await listOccurrences(server);
    expect(starts(occurrences)).toEqual([
      '2026-12-23T10:00:00.000Z',
      '2026-12-25T10:00:00.000Z',
      '2026-12-28T10:00:00.000Z',
      '2026-12-30T10:00:00.000Z',
      '2027-01-01T10:00:00.000Z',
      '2027-01-04T10:00:00.000Z',
      '2027-01-06T10:00:00.000Z',
      '2027-01-08T10:00:00.000Z',
    ]);
    const detachedCards = occurrences.filter((occurrence) => occurrence.eventId === detached.id);
    expect(detachedCards).toHaveLength(1);
    expect(detachedCards[0]).toMatchObject({
      title: 'Team sync moved',
      isSeries: false,
      recurrence: null,
    });
    const seriesCards = occurrences.filter((occurrence) => occurrence.eventId === series.id);
    expect(seriesCards.map((occurrence) => occurrence.title)).toEqual(
      Array.from({ length: 7 }, () => 'Team sync'),
    );
  });

  it('keeps the detached event unchanged when All events edits the series master', async () => {
    const server = await start();
    const series = await createEvent(server, weeklySeries());
    const detachedResponse = await patchEvent(
      server,
      series.id,
      { title: 'Detached one' },
      '?scope=this&occurrenceStart=2026-12-23T10:00:00.000Z',
    );
    expect(detachedResponse.status).toBe(200);
    const { event: detached } = (await detachedResponse.json()) as { event: EventRecord };

    const response = await patchEvent(
      server,
      series.id,
      {
        title: 'Team sync v2',
        recurrence: { frequency: 'daily', interval: 1, end: { kind: 'never' } },
      },
      '?scope=all',
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      id: series.id,
      title: 'Team sync v2',
      detachedEventCount: 1,
      recurrence: { frequency: 'daily', interval: 1, end: { kind: 'never' } },
    });
    await expect(getEvent(server, detached.id)).resolves.toMatchObject({
      title: 'Detached one',
      isSeries: false,
      recurrence: null,
    });

    const occurrences = await listOccurrences(server, '2026-12-23', '2026-12-27');
    expect(
      occurrences.map((occurrence) => `${occurrence.title}@${occurrence.occurrenceStart}`),
    ).toEqual([
      'Detached one@2026-12-23T10:00:00.000Z',
      'Team sync v2@2026-12-24T10:00:00.000Z',
      'Team sync v2@2026-12-25T10:00:00.000Z',
      'Team sync v2@2026-12-26T10:00:00.000Z',
    ]);
  });

  it('splits a counted series with This and following events and moves later exclusions and detached links', async () => {
    const server = await start();
    const series = await createEvent(server, dailyCounted());

    const excludedBefore = await deleteEvent(
      server,
      series.id,
      '?scope=this&occurrenceStart=2026-12-22T09:00:00.000Z',
    );
    expect(excludedBefore.status).toBe(200);
    const detachedResponse = await patchEvent(
      server,
      series.id,
      { title: 'Detached fourth' },
      '?scope=this&occurrenceStart=2026-12-24T09:00:00.000Z',
    );
    expect(detachedResponse.status).toBe(200);
    const { event: detached } = (await detachedResponse.json()) as { event: EventRecord };

    const response = await patchEvent(
      server,
      series.id,
      { title: 'Counted rest' },
      '?scope=following&occurrenceStart=2026-12-23T09:00:00.000Z',
    );
    expect(response.status).toBe(200);
    const { event: rest, series: originalFromResponse } = (await response.json()) as {
      event: EventRecord;
      series: EventRecord;
    };
    expect(rest.id).not.toBe(series.id);
    expect(rest.uid).not.toBe(series.uid);
    expect(rest).toMatchObject({
      title: 'Counted rest',
      startUtc: '2026-12-23T09:00:00.000Z',
      endUtc: '2026-12-23T10:00:00.000Z',
    });
    expect(rest.recurrence).toEqual({
      frequency: 'daily',
      interval: 1,
      weekdays: null,
      end: { kind: 'after', count: 4 },
    });
    expect(rest.detachedEventCount).toBe(1);

    const original = originalFromResponse;
    expect(original.title).toBe('Counted');
    expect(original.recurrence).toEqual({
      frequency: 'daily',
      interval: 1,
      weekdays: null,
      end: { kind: 'after', count: 2 },
    });
    expect(original.detachedEventCount).toBe(0);

    const occurrences = await listOccurrences(server, '2026-12-21', '2027-01-02');
    expect(
      occurrences.map(
        (occurrence) =>
          `${occurrence.eventId === series.id ? 'old' : occurrence.eventId === rest.id ? 'new' : 'detached'}:${occurrence.occurrenceStart.slice(0, 10)}:${occurrence.title}`,
      ),
    ).toEqual([
      `old:2026-12-21:Counted`,
      `new:2026-12-23:Counted rest`,
      `detached:2026-12-24:Detached fourth`,
      `new:2026-12-25:Counted rest`,
      `new:2026-12-26:Counted rest`,
    ]);
    expect(
      occurrences.some((occurrence) => occurrence.occurrenceStart.startsWith('2026-12-22')),
    ).toBe(false);
    expect(occurrences.filter((occurrence) => occurrence.eventId === detached.id)).toHaveLength(1);
  });

  it('moves exclusions at or after the split to the new series and keeps earlier ones on the original', async () => {
    const server = await start();
    const series = await createEvent(server, weeklySeries());

    await deleteEvent(server, series.id, '?scope=this&occurrenceStart=2026-12-23T10:00:00.000Z');
    await deleteEvent(server, series.id, '?scope=this&occurrenceStart=2027-01-01T10:00:00.000Z');

    const response = await patchEvent(
      server,
      series.id,
      { title: 'Later sync' },
      '?scope=following&occurrenceStart=2026-12-28T10:00:00.000Z',
    );
    expect(response.status).toBe(200);
    const { event: rest } = (await response.json()) as { event: EventRecord };
    expect(rest.recurrence).toEqual({
      frequency: 'weekly',
      interval: 1,
      weekdays: [1, 3, 5],
      end: { kind: 'never' },
    });

    const all = await listOccurrences(server);
    expect(
      all.map(
        (occurrence) =>
          `${occurrence.eventId === series.id ? 'old' : 'new'}:${occurrence.occurrenceStart.slice(0, 10)}`,
      ),
    ).toEqual([
      'old:2026-12-25',
      'new:2026-12-28',
      'new:2026-12-30',
      'new:2027-01-04',
      'new:2027-01-06',
      'new:2027-01-08',
    ]);
    await expect(getEvent(server, series.id)).resolves.toMatchObject({
      recurrence: { end: { kind: 'until', date: '2026-12-27' } },
    });
    await expect(listOccurrences(server, '2027-01-01', '2027-01-02')).resolves.toEqual([]);
  });

  it('excludes one occurrence on This event delete and restores it with undo', async () => {
    const server = await start();
    const series = await createEvent(server, weeklySeries());

    const deletion = await deleteEvent(
      server,
      series.id,
      '?scope=this&occurrenceStart=2026-12-25T10:00:00.000Z',
    );
    expect(deletion.status).toBe(200);
    const { undoToken } = (await deletion.json()) as { undoToken: string };
    await expect(getEvent(server, series.id)).resolves.toMatchObject({
      isSeries: true,
      detachedEventCount: 0,
    });
    const afterDelete = await listOccurrences(server);
    expect(afterDelete.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-12-23T10:00:00.000Z',
      '2026-12-28T10:00:00.000Z',
      '2026-12-30T10:00:00.000Z',
      '2027-01-01T10:00:00.000Z',
      '2027-01-04T10:00:00.000Z',
      '2027-01-06T10:00:00.000Z',
      '2027-01-08T10:00:00.000Z',
    ]);

    const restored = await undo(server, undoToken);
    expect(restored.status).toBe(200);
    await expect(restored.json()).resolves.toMatchObject({ id: series.id, isSeries: true });
    const afterUndo = await listOccurrences(server);
    expect(afterUndo).toHaveLength(8);
    expect(afterUndo.map((occurrence) => occurrence.occurrenceStart)).toContain(
      '2026-12-25T10:00:00.000Z',
    );
    expect((await undo(server, undoToken)).status).toBe(404);
  });

  it('ends a series before an occurrence on This and following delete, keeps detached events, and undo restores exclusions', async () => {
    const server = await start();
    const series = await createEvent(server, dailyCounted());
    await deleteEvent(server, series.id, '?scope=this&occurrenceStart=2026-12-22T09:00:00.000Z');
    const detachedResponse = await patchEvent(
      server,
      series.id,
      { title: 'Detached fourth' },
      '?scope=this&occurrenceStart=2026-12-24T09:00:00.000Z',
    );
    expect(detachedResponse.status).toBe(200);
    const { event: detached } = (await detachedResponse.json()) as { event: EventRecord };

    const deletion = await deleteEvent(
      server,
      series.id,
      '?scope=following&occurrenceStart=2026-12-23T09:00:00.000Z',
    );
    expect(deletion.status).toBe(200);
    const { undoToken } = (await deletion.json()) as { undoToken: string };

    await expect(getEvent(server, series.id)).resolves.toMatchObject({
      recurrence: {
        frequency: 'daily',
        interval: 1,
        end: { kind: 'after', count: 2 },
      },
      detachedEventCount: 0,
    });
    await expect(getEvent(server, detached.id)).resolves.toMatchObject({
      title: 'Detached fourth',
    });
    const afterDelete = await listOccurrences(server, '2026-12-21', '2027-01-02');
    expect(
      afterDelete.map(
        (occurrence) =>
          `${occurrence.eventId === detached.id ? 'detached' : 'series'}:${occurrence.occurrenceStart.slice(0, 10)}`,
      ),
    ).toEqual(['series:2026-12-21', 'detached:2026-12-24']);

    const restored = await undo(server, undoToken);
    expect(restored.status).toBe(200);
    await expect(getEvent(server, series.id)).resolves.toMatchObject({
      recurrence: { end: { kind: 'after', count: 6 } },
      detachedEventCount: 1,
    });
    const afterUndo = await listOccurrences(server, '2026-12-21', '2027-01-02');
    expect(
      afterUndo.map(
        (occurrence) =>
          `${occurrence.eventId === detached.id ? 'detached' : 'series'}:${occurrence.occurrenceStart.slice(0, 10)}`,
      ),
    ).toEqual([
      'series:2026-12-21',
      'series:2026-12-23',
      'detached:2026-12-24',
      'series:2026-12-25',
      'series:2026-12-26',
    ]);
  });

  it('removes the series and its exclusions on All events delete, keeps detached events, and undo restores the links', async () => {
    const server = await start();
    const series = await createEvent(server, dailyCounted());
    const detachedResponse = await patchEvent(
      server,
      series.id,
      { title: 'Detached fourth' },
      '?scope=this&occurrenceStart=2026-12-24T09:00:00.000Z',
    );
    expect(detachedResponse.status).toBe(200);
    const { event: detached } = (await detachedResponse.json()) as { event: EventRecord };

    const deletion = await deleteEvent(server, series.id, '?scope=all');
    expect(deletion.status).toBe(200);
    const { undoToken } = (await deletion.json()) as { undoToken: string };

    expect((await fetch(`${server.baseUrl}/api/events/${series.id}`)).status).toBe(404);
    await expect(getEvent(server, detached.id)).resolves.toMatchObject({
      title: 'Detached fourth',
      isSeries: false,
    });
    await expect(listOccurrences(server, '2026-12-21', '2027-01-02')).resolves.toMatchObject([
      { eventId: detached.id, occurrenceStart: '2026-12-24T09:00:00.000Z' },
    ]);

    const restored = await undo(server, undoToken);
    expect(restored.status).toBe(200);
    await expect(restored.json()).resolves.toMatchObject({
      id: series.id,
      isSeries: true,
      detachedEventCount: 1,
      recurrence: { end: { kind: 'after', count: 6 } },
    });
    const afterUndo = await listOccurrences(server, '2026-12-21', '2027-01-02');
    expect(afterUndo.map((occurrence) => occurrence.occurrenceStart.slice(0, 10))).toEqual([
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
    ]);
    expect((await undo(server, undoToken)).status).toBe(404);
  });

  it('keeps an excluded detached occurrence when its detached event is deleted and relinks it on undo', async () => {
    const server = await start();
    const series = await createEvent(server, dailyCounted());
    const detachedResponse = await patchEvent(
      server,
      series.id,
      { title: 'Detached fourth' },
      '?scope=this&occurrenceStart=2026-12-24T09:00:00.000Z',
    );
    expect(detachedResponse.status).toBe(200);
    const { event: detached } = (await detachedResponse.json()) as { event: EventRecord };
    await expect(getEvent(server, series.id)).resolves.toMatchObject({ detachedEventCount: 1 });

    const deletion = await deleteEvent(server, detached.id);
    expect(deletion.status).toBe(200);
    const { undoToken } = (await deletion.json()) as { undoToken: string };
    await expect(getEvent(server, series.id)).resolves.toMatchObject({ detachedEventCount: 0 });
    const afterDelete = await listOccurrences(server, '2026-12-21', '2027-01-02');
    expect(afterDelete.map((occurrence) => occurrence.occurrenceStart.slice(0, 10))).toEqual([
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-25',
      '2026-12-26',
    ]);

    const restored = await undo(server, undoToken);
    expect(restored.status).toBe(200);
    await expect(restored.json()).resolves.toMatchObject({
      id: detached.id,
      title: 'Detached fourth',
    });
    await expect(getEvent(server, series.id)).resolves.toMatchObject({ detachedEventCount: 1 });
    const afterUndo = await listOccurrences(server, '2026-12-21', '2027-01-02');
    expect(afterUndo.filter((occurrence) => occurrence.eventId === detached.id)).toHaveLength(1);
  });

  it('rejects invalid scopes, missing or excluded occurrences, and occurrence scopes on standalone events', async () => {
    const server = await start();
    const series = await createEvent(server, weeklySeries());
    const standalone = await createEvent(server, {
      calendarId: 'personal',
      title: 'Standalone',
      kind: 'timed',
      startUtc: '2026-12-23T12:00:00.000Z',
      endUtc: '2026-12-23T13:00:00.000Z',
    });

    const responses: [Response, number][] = [
      [
        await patchEvent(
          server,
          series.id,
          { title: 'x' },
          '?scope=bogus&occurrenceStart=2026-12-25T10:00:00.000Z',
        ),
        400,
      ],
      [await patchEvent(server, series.id, { title: 'x' }, '?scope=this'), 400],
      [
        await patchEvent(
          server,
          series.id,
          { title: 'x' },
          '?scope=this&occurrenceStart=2026-12-24T10:00:00.000Z',
        ),
        409,
      ],
      [
        await patchEvent(
          server,
          series.id,
          { recurrence: { frequency: 'daily', interval: 1, end: { kind: 'never' } } },
          '?scope=this&occurrenceStart=2026-12-25T10:00:00.000Z',
        ),
        400,
      ],
      [
        await patchEvent(
          server,
          standalone.id,
          { title: 'x' },
          '?scope=this&occurrenceStart=2026-12-23T12:00:00.000Z',
        ),
        409,
      ],
      [
        await deleteEvent(
          server,
          series.id,
          '?scope=this&occurrenceStart=2026-12-24T10:00:00.000Z',
        ),
        409,
      ],
      [
        await deleteEvent(
          server,
          series.id,
          '?scope=following&occurrenceStart=2026-12-24T10:00:00.000Z',
        ),
        409,
      ],
      [
        await deleteEvent(
          server,
          standalone.id,
          '?scope=following&occurrenceStart=2026-12-23T12:00:00.000Z',
        ),
        409,
      ],
    ];
    for (const [response, status] of responses) {
      expect(response.status).toBe(status);
      const payload = (await response.json()) as { error?: unknown };
      expect(typeof payload.error).toBe('string');
    }

    await deleteEvent(server, series.id, '?scope=this&occurrenceStart=2026-12-25T10:00:00.000Z');
    const repeat = await patchEvent(
      server,
      series.id,
      { title: 'x' },
      '?scope=this&occurrenceStart=2026-12-25T10:00:00.000Z',
    );
    expect(repeat.status).toBe(409);
    await expect(getEvent(server, series.id)).resolves.toMatchObject({
      title: 'Team sync',
      detachedEventCount: 0,
    });
    await expect(getEvent(server, standalone.id)).resolves.toMatchObject({
      title: 'Standalone',
    });
  });

  it('splits at the first occurrence into a new series and moves every exclusion with it', async () => {
    const server = await start();
    const series = await createEvent(server, weeklySeries());
    const detachedResponse = await patchEvent(
      server,
      series.id,
      { title: 'Detached Friday' },
      '?scope=this&occurrenceStart=2026-12-25T10:00:00.000Z',
    );
    expect(detachedResponse.status).toBe(200);
    const { event: detached } = (await detachedResponse.json()) as { event: EventRecord };

    const response = await patchEvent(
      server,
      series.id,
      { title: 'Whole series rest' },
      '?scope=following&occurrenceStart=2026-12-23T10:00:00.000Z',
    );
    expect(response.status).toBe(200);
    const { event: rest, series: originalSeries } = (await response.json()) as {
      event: EventRecord;
      series: EventRecord | null;
    };
    expect(originalSeries).toBeNull();
    expect(rest.id).not.toBe(series.id);
    expect(rest.uid).not.toBe(series.uid);
    expect(rest).toMatchObject({
      title: 'Whole series rest',
      detachedEventCount: 1,
      recurrence: { frequency: 'weekly', interval: 1, weekdays: [1, 3, 5], end: { kind: 'never' } },
    });
    expect((await fetch(`${server.baseUrl}/api/events/${series.id}`)).status).toBe(404);

    const occurrences = await listOccurrences(server);
    expect(
      occurrences.map(
        (occurrence) =>
          `${occurrence.eventId === detached.id ? 'detached' : 'rest'}:${occurrence.occurrenceStart.slice(0, 10)}`,
      ),
    ).toEqual([
      'rest:2026-12-23',
      'detached:2026-12-25',
      'rest:2026-12-28',
      'rest:2026-12-30',
      'rest:2027-01-01',
      'rest:2027-01-04',
      'rest:2027-01-06',
      'rest:2027-01-08',
    ]);
  });

  it('detaches an all-day occurrence as a standalone all-day event', async () => {
    const server = await start();
    const series = await createEvent(server, {
      calendarId: 'personal',
      title: 'All-day series',
      kind: 'all_day',
      startDate: '2026-12-23',
      endDate: '2026-12-24',
      recurrence: { frequency: 'weekly', interval: 1, weekdays: [3], end: { kind: 'never' } },
    });

    const response = await patchEvent(
      server,
      series.id,
      { title: 'Detached day', location: 'Home' },
      '?scope=this&occurrenceStart=2026-12-30',
    );
    expect(response.status).toBe(200);
    const { event: detached } = (await response.json()) as { event: EventRecord };
    expect(detached).toMatchObject({
      title: 'Detached day',
      location: 'Home',
      kind: 'all_day',
      startDate: '2026-12-30',
      endDate: '2026-12-31',
      isSeries: false,
      recurrence: null,
    });

    const occurrences = await listOccurrences(server, '2026-12-21', '2027-01-10');
    expect(
      occurrences.map(
        (occurrence) =>
          `${occurrence.eventId === detached.id ? 'detached' : 'series'}:${occurrence.occurrenceStart}`,
      ),
    ).toEqual(
      ['series:2026-12-23', 'series:2027-01-06', 'detached:2026-12-30'].sort((left, right) =>
        left.slice(left.indexOf(':') + 1).localeCompare(right.slice(right.indexOf(':') + 1)),
      ),
    );
  });

  it('does not carry occurrence undo across a server restart', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'roka-scope-restart-'));
    dataDirs.push(dataDir);
    const first = await startServer({ dataDir });
    servers.push(first);
    const settings = await fetch(`${first.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: first.baseUrl },
      body: JSON.stringify({ displayTimezone: 'UTC' }),
    });
    expect(settings.status).toBe(200);
    const series = await createEvent(first, weeklySeries());
    const deletion = await deleteEvent(
      first,
      series.id,
      '?scope=this&occurrenceStart=2026-12-25T10:00:00.000Z',
    );
    expect(deletion.status).toBe(200);
    const { undoToken } = (await deletion.json()) as { undoToken: string };
    await first.stop();
    servers.splice(servers.indexOf(first), 1);

    const second = await startServer({ dataDir });
    servers.push(second);
    expect((await undo(second, undoToken)).status).toBe(404);
    const occurrences = await listOccurrences(second);
    expect(occurrences.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-12-23T10:00:00.000Z',
      '2026-12-28T10:00:00.000Z',
      '2026-12-30T10:00:00.000Z',
      '2027-01-01T10:00:00.000Z',
      '2027-01-04T10:00:00.000Z',
      '2027-01-06T10:00:00.000Z',
      '2027-01-08T10:00:00.000Z',
    ]);
  });

  it('expires occurrence undo after five seconds', async () => {
    const server = await start();
    const series = await createEvent(server, weeklySeries());
    const deletion = await deleteEvent(
      server,
      series.id,
      '?scope=this&occurrenceStart=2026-12-25T10:00:00.000Z',
    );
    expect(deletion.status).toBe(200);
    const { undoToken } = (await deletion.json()) as { undoToken: string };

    await new Promise((resolvePromise) => setTimeout(resolvePromise, 5_200));

    expect((await undo(server, undoToken)).status).toBe(410);
    const occurrences = await listOccurrences(server);
    expect(
      occurrences.some((occurrence) => occurrence.occurrenceStart === '2026-12-25T10:00:00.000Z'),
    ).toBe(false);
  });
});
