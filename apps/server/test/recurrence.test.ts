import { afterEach, describe, expect, it } from 'vitest';
import type {
  AllDayEventOccurrence,
  EventOccurrence,
  EventRecord,
  TimedEventOccurrence,
} from '@roka/core';
import { startServer, type TestServer } from './helpers/server.js';

const servers: TestServer[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.stop();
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

function timedOnly(occurrences: EventOccurrence[]): TimedEventOccurrence[] {
  return occurrences.filter(
    (occurrence): occurrence is TimedEventOccurrence => occurrence.kind === 'timed',
  );
}

function allDayOnly(occurrences: EventOccurrence[]): AllDayEventOccurrence[] {
  return occurrences.filter(
    (occurrence): occurrence is AllDayEventOccurrence => occurrence.kind === 'all_day',
  );
}

function timedSeries(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    calendarId: 'personal',
    title: 'Team sync',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
    ...overrides,
  };
}

describe('recurrence API', () => {
  it('leaves standalone events unchanged when recurrence is absent', async () => {
    const server = await start();

    const created = await createEvent(server, timedSeries({ title: 'One-off' }));

    expect(created).toMatchObject({ isSeries: false, recurrence: null });
    const occurrences = await listOccurrences(server, '2026-12-21', '2027-01-10');
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toMatchObject({ isSeries: false, recurrence: null });
  });

  it('creates a daily series with an interval and expands it only within the requested range', async () => {
    const server = await start();

    const created = await createEvent(server, {
      ...timedSeries({ title: 'Standup' }),
      startUtc: '2026-12-21T09:00:00.000Z',
      endUtc: '2026-12-21T09:30:00.000Z',
      recurrence: { frequency: 'daily', interval: 2, end: { kind: 'never' } },
    });

    expect(created).toMatchObject({
      isSeries: true,
      startUtc: '2026-12-21T09:00:00.000Z',
      recurrence: {
        frequency: 'daily',
        interval: 2,
        weekdays: null,
        end: { kind: 'never' },
      },
    });
    await expect((await getEvent(server, created.id)).json()).resolves.toEqual(created);

    const firstWeek = await listOccurrences(server, '2026-12-21', '2026-12-28');
    expect(firstWeek.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-12-21T09:00:00.000Z',
      '2026-12-23T09:00:00.000Z',
      '2026-12-25T09:00:00.000Z',
      '2026-12-27T09:00:00.000Z',
    ]);
    expect(firstWeek.every((occurrence) => occurrence.eventId === created.id)).toBe(true);
    expect(firstWeek.every((occurrence) => occurrence.isSeries)).toBe(true);
    expect(firstWeek.every((occurrence) => occurrence.kind === 'timed')).toBe(true);
    expect(firstWeek[0]).toMatchObject({
      calendarId: 'personal',
      title: 'Standup',
      startUtc: '2026-12-21T09:00:00.000Z',
      endUtc: '2026-12-21T09:30:00.000Z',
      timezone: 'UTC',
    });

    const middle = await listOccurrences(server, '2026-12-22', '2026-12-26');
    expect(middle.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-12-23T09:00:00.000Z',
      '2026-12-25T09:00:00.000Z',
    ]);

    const later = await listOccurrences(server, '2026-12-28', '2027-01-05');
    expect(later.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-12-29T09:00:00.000Z',
      '2026-12-31T09:00:00.000Z',
      '2027-01-02T09:00:00.000Z',
      '2027-01-04T09:00:00.000Z',
    ]);
  });

  it('starts a weekly series on the first chosen weekday on or after the start date', async () => {
    const server = await start();

    const created = await createEvent(server, {
      ...timedSeries(),
      recurrence: {
        frequency: 'weekly',
        interval: 1,
        weekdays: [5, 1],
        end: { kind: 'never' },
      },
    });

    expect(created.recurrence).toEqual({
      frequency: 'weekly',
      interval: 1,
      weekdays: [1, 5],
      end: { kind: 'never' },
    });

    const occurrences = await listOccurrences(server, '2026-12-21', '2027-01-05');
    expect(occurrences.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-12-25T10:00:00.000Z',
      '2026-12-28T10:00:00.000Z',
      '2027-01-01T10:00:00.000Z',
      '2027-01-04T10:00:00.000Z',
    ]);
    expect(occurrences[0]).toMatchObject({
      occurrenceStart: '2026-12-25T10:00:00.000Z',
      startUtc: '2026-12-25T10:00:00.000Z',
      endUtc: '2026-12-25T11:00:00.000Z',
      timezone: 'UTC',
    });
  });

  it('steps weekly series by their interval in weeks and defaults weekdays to the start weekday', async () => {
    const server = await start();

    await createEvent(server, {
      ...timedSeries({ title: 'Biweekly' }),
      recurrence: {
        frequency: 'weekly',
        interval: 2,
        weekdays: [1, 5],
        end: { kind: 'never' },
      },
    });
    const defaulted = await createEvent(server, {
      ...timedSeries({ title: 'Wednesdays' }),
      recurrence: { frequency: 'weekly', interval: 1, end: { kind: 'never' } },
    });

    expect(defaulted.recurrence).toEqual({
      frequency: 'weekly',
      interval: 1,
      weekdays: [3],
      end: { kind: 'never' },
    });

    const biweekly = (await listOccurrences(server, '2026-12-21', '2027-01-13')).filter(
      (occurrence) => occurrence.title === 'Biweekly',
    );
    expect(biweekly.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-12-25T10:00:00.000Z',
      '2027-01-04T10:00:00.000Z',
      '2027-01-08T10:00:00.000Z',
    ]);

    const wednesdays = (await listOccurrences(server, '2026-12-21', '2027-01-10')).filter(
      (occurrence) => occurrence.title === 'Wednesdays',
    );
    expect(wednesdays.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-12-23T10:00:00.000Z',
      '2026-12-30T10:00:00.000Z',
      '2027-01-06T10:00:00.000Z',
    ]);
  });

  it('skips months without the monthly day and steps monthly series by their interval', async () => {
    const server = await start();

    await createEvent(server, {
      ...timedSeries({ title: 'Month end' }),
      startUtc: '2026-01-31T09:00:00.000Z',
      endUtc: '2026-01-31T10:00:00.000Z',
      recurrence: { frequency: 'monthly', interval: 1, end: { kind: 'never' } },
    });
    await createEvent(server, {
      ...timedSeries({ title: 'Every other month' }),
      startUtc: '2026-01-31T11:00:00.000Z',
      endUtc: '2026-01-31T12:00:00.000Z',
      recurrence: { frequency: 'monthly', interval: 2, end: { kind: 'never' } },
    });

    const occurrences = await listOccurrences(server, '2026-01-01', '2027-01-01');
    const monthEnd = occurrences.filter((occurrence) => occurrence.title === 'Month end');
    expect(monthEnd.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-01-31T09:00:00.000Z',
      '2026-03-31T09:00:00.000Z',
      '2026-05-31T09:00:00.000Z',
      '2026-07-31T09:00:00.000Z',
      '2026-08-31T09:00:00.000Z',
      '2026-10-31T09:00:00.000Z',
      '2026-12-31T09:00:00.000Z',
    ]);
    const everyOther = occurrences.filter((occurrence) => occurrence.title === 'Every other month');
    expect(everyOther.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-01-31T11:00:00.000Z',
      '2026-03-31T11:00:00.000Z',
      '2026-05-31T11:00:00.000Z',
      '2026-07-31T11:00:00.000Z',
    ]);
  });

  it('occurs on February 29 only in leap years and applies the yearly interval', async () => {
    const server = await start();

    await createEvent(server, {
      calendarId: 'personal',
      title: 'Leap day',
      kind: 'all_day',
      startDate: '2024-02-29',
      endDate: '2024-03-01',
      recurrence: { frequency: 'yearly', interval: 1, end: { kind: 'never' } },
    });
    await createEvent(server, {
      ...timedSeries({ title: 'Independence day' }),
      startUtc: '2026-07-04T15:00:00.000Z',
      endUtc: '2026-07-04T16:00:00.000Z',
      recurrence: { frequency: 'yearly', interval: 2, end: { kind: 'never' } },
    });

    const occurrences = await listOccurrences(server, '2024-01-01', '2035-01-01');
    const leapDay = allDayOnly(occurrences).filter((occurrence) => occurrence.title === 'Leap day');
    expect(leapDay.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2024-02-29',
      '2028-02-29',
      '2032-02-29',
    ]);
    expect(leapDay.map((occurrence) => occurrence.endDate)).toEqual([
      '2024-03-01',
      '2028-03-01',
      '2032-03-01',
    ]);
    expect(leapDay.every((occurrence) => occurrence.kind === 'all_day')).toBe(true);
    expect(leapDay[0]).not.toHaveProperty('timezone');
    expect(leapDay[0]).not.toHaveProperty('startUtc');

    const independenceDay = occurrences.filter(
      (occurrence) => occurrence.title === 'Independence day',
    );
    expect(independenceDay.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-07-04T15:00:00.000Z',
      '2028-07-04T15:00:00.000Z',
      '2030-07-04T15:00:00.000Z',
      '2032-07-04T15:00:00.000Z',
      '2034-07-04T15:00:00.000Z',
    ]);
  });

  it('ends a series on its date, inclusively', async () => {
    const server = await start();

    await createEvent(server, {
      ...timedSeries({ title: 'Until' }),
      startUtc: '2026-12-21T09:00:00.000Z',
      endUtc: '2026-12-21T09:30:00.000Z',
      recurrence: {
        frequency: 'daily',
        interval: 1,
        end: { kind: 'until', date: '2026-12-23' },
      },
    });

    const occurrences = await listOccurrences(server, '2026-12-20', '2026-12-30');
    expect(occurrences.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-12-21T09:00:00.000Z',
      '2026-12-22T09:00:00.000Z',
      '2026-12-23T09:00:00.000Z',
    ]);
    expect(await listOccurrences(server, '2026-12-24', '2026-12-30')).toEqual([]);
  });

  it('ends a series after a number of occurrences counted from the first occurrence', async () => {
    const server = await start();

    const created = await createEvent(server, {
      ...timedSeries({ title: 'Counted' }),
      startUtc: '2026-12-22T10:00:00.000Z',
      endUtc: '2026-12-22T11:00:00.000Z',
      recurrence: {
        frequency: 'weekly',
        interval: 1,
        weekdays: [1, 5],
        end: { kind: 'after', count: 3 },
      },
    });

    expect(created.recurrence).toEqual({
      frequency: 'weekly',
      interval: 1,
      weekdays: [1, 5],
      end: { kind: 'after', count: 3 },
    });

    const occurrences = await listOccurrences(server, '2026-12-21', '2027-01-15');
    expect(occurrences.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-12-25T10:00:00.000Z',
      '2026-12-28T10:00:00.000Z',
      '2027-01-01T10:00:00.000Z',
    ]);
    expect(await listOccurrences(server, '2027-01-02', '2027-01-15')).toEqual([]);
    expect(await listOccurrences(server, '2026-12-26', '2026-12-27')).toEqual([]);
  });

  it('repeats timed series at the same wall-clock time across spring DST changes', async () => {
    const server = await start('America/New_York');

    const created = await createEvent(server, {
      ...timedSeries({ title: 'Morning standup' }),
      startUtc: '2026-03-07T14:00:00.000Z',
      endUtc: '2026-03-07T14:30:00.000Z',
      recurrence: { frequency: 'daily', interval: 1, end: { kind: 'never' } },
    });
    expect(created).toMatchObject({ timezone: 'America/New_York', isSeries: true });

    await createEvent(server, {
      ...timedSeries({ title: 'Before the gap' }),
      startUtc: '2026-03-07T07:30:00.000Z',
      endUtc: '2026-03-07T08:00:00.000Z',
      recurrence: { frequency: 'daily', interval: 1, end: { kind: 'never' } },
    });
    await createEvent(server, {
      calendarId: 'personal',
      title: 'All-day stretch',
      kind: 'all_day',
      startDate: '2026-03-07',
      endDate: '2026-03-08',
      recurrence: { frequency: 'daily', interval: 1, end: { kind: 'never' } },
    });

    const occurrences = await listOccurrences(server, '2026-03-07', '2026-03-10');
    const standup = timedOnly(occurrences).filter(
      (occurrence) => occurrence.title === 'Morning standup',
    );
    expect(standup.map((occurrence) => occurrence.startUtc)).toEqual([
      '2026-03-07T14:00:00.000Z',
      '2026-03-08T13:00:00.000Z',
      '2026-03-09T13:00:00.000Z',
    ]);
    expect(standup.map((occurrence) => occurrence.endUtc)).toEqual([
      '2026-03-07T14:30:00.000Z',
      '2026-03-08T13:30:00.000Z',
      '2026-03-09T13:30:00.000Z',
    ]);

    const gap = timedOnly(occurrences).filter(
      (occurrence) => occurrence.title === 'Before the gap',
    );
    expect(gap.map((occurrence) => occurrence.startUtc)).toEqual([
      '2026-03-07T07:30:00.000Z',
      '2026-03-08T07:30:00.000Z',
      '2026-03-09T06:30:00.000Z',
    ]);
    expect(gap.map((occurrence) => occurrence.endUtc)).toEqual([
      '2026-03-07T08:00:00.000Z',
      '2026-03-08T08:00:00.000Z',
      '2026-03-09T07:00:00.000Z',
    ]);

    const allDay = allDayOnly(occurrences).filter(
      (occurrence) => occurrence.title === 'All-day stretch',
    );
    expect(allDay.map((occurrence) => occurrence.startDate)).toEqual([
      '2026-03-07',
      '2026-03-08',
      '2026-03-09',
    ]);
    expect(allDay.map((occurrence) => occurrence.endDate)).toEqual([
      '2026-03-08',
      '2026-03-09',
      '2026-03-10',
    ]);
    expect(allDay[0]).not.toHaveProperty('timezone');
  });

  it('uses the earlier instant for an ambiguous fall-back time', async () => {
    const server = await start('America/New_York');

    await createEvent(server, {
      ...timedSeries({ title: 'Ambiguous' }),
      startUtc: '2026-10-31T05:30:00.000Z',
      endUtc: '2026-10-31T06:00:00.000Z',
      recurrence: { frequency: 'daily', interval: 1, end: { kind: 'never' } },
    });

    const occurrences = timedOnly(await listOccurrences(server, '2026-10-31', '2026-11-03'));
    expect(occurrences.map((occurrence) => occurrence.startUtc)).toEqual([
      '2026-10-31T05:30:00.000Z',
      '2026-11-01T05:30:00.000Z',
      '2026-11-02T06:30:00.000Z',
    ]);
    expect(occurrences.map((occurrence) => occurrence.endUtc)).toEqual([
      '2026-10-31T06:00:00.000Z',
      '2026-11-01T06:00:00.000Z',
      '2026-11-02T07:00:00.000Z',
    ]);
  });

  it('updates the whole series from an occurrence, and can turn it back into a standalone event', async () => {
    const server = await start();
    const created = await createEvent(server, {
      ...timedSeries(),
      recurrence: {
        frequency: 'weekly',
        interval: 1,
        weekdays: [3],
        end: { kind: 'never' },
      },
    });

    const renamed = await patchEvent(server, created.id, {
      title: 'Team sync v2',
      recurrence: {
        frequency: 'weekly',
        interval: 2,
        weekdays: [1, 3],
        end: { kind: 'until', date: '2027-02-01' },
      },
    });
    expect(renamed.status).toBe(200);
    await expect(renamed.json()).resolves.toMatchObject({
      id: created.id,
      title: 'Team sync v2',
      isSeries: true,
      recurrence: {
        frequency: 'weekly',
        interval: 2,
        weekdays: [1, 3],
        end: { kind: 'until', date: '2027-02-01' },
      },
    });

    const updated = await listOccurrences(server, '2026-12-21', '2027-02-02');
    expect(updated.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-12-23T10:00:00.000Z',
      '2027-01-04T10:00:00.000Z',
      '2027-01-06T10:00:00.000Z',
      '2027-01-18T10:00:00.000Z',
      '2027-01-20T10:00:00.000Z',
      '2027-02-01T10:00:00.000Z',
    ]);
    expect(updated.every((occurrence) => occurrence.title === 'Team sync v2')).toBe(true);

    const invalid = await patchEvent(server, created.id, {
      recurrence: { frequency: 'daily', interval: 0, end: { kind: 'never' } },
    });
    expect(invalid.status).toBe(400);
    await expect((await getEvent(server, created.id)).json()).resolves.toMatchObject({
      title: 'Team sync v2',
      recurrence: { frequency: 'weekly', interval: 2, weekdays: [1, 3] },
    });

    const cleared = await patchEvent(server, created.id, { recurrence: null });
    expect(cleared.status).toBe(200);
    await expect(cleared.json()).resolves.toMatchObject({
      id: created.id,
      isSeries: false,
      recurrence: null,
      startUtc: '2026-12-23T10:00:00.000Z',
    });
    const standalone = await listOccurrences(server, '2026-12-21', '2027-02-02');
    expect(standalone.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-12-23T10:00:00.000Z',
    ]);
    expect(standalone[0]).toMatchObject({ isSeries: false, recurrence: null });
  });

  it('deletes all occurrences of a series and restores them with undo', async () => {
    const server = await start();
    const created = await createEvent(server, {
      ...timedSeries(),
      recurrence: {
        frequency: 'weekly',
        interval: 1,
        weekdays: [1, 3, 5],
        end: { kind: 'never' },
      },
    });

    const before = await listOccurrences(server, '2026-12-21', '2027-01-10');
    expect(before.map((occurrence) => occurrence.occurrenceStart)).toEqual([
      '2026-12-23T10:00:00.000Z',
      '2026-12-25T10:00:00.000Z',
      '2026-12-28T10:00:00.000Z',
      '2026-12-30T10:00:00.000Z',
      '2027-01-01T10:00:00.000Z',
      '2027-01-04T10:00:00.000Z',
      '2027-01-06T10:00:00.000Z',
      '2027-01-08T10:00:00.000Z',
    ]);

    const deletion = await deleteEvent(server, created.id);
    expect((await getEvent(server, created.id)).status).toBe(404);
    expect(await listOccurrences(server, '2026-12-21', '2027-01-10')).toEqual([]);

    const restored = await undo(server, deletion.undoToken);
    expect(restored.status).toBe(200);
    await expect(restored.json()).resolves.toMatchObject({
      id: created.id,
      isSeries: true,
      recurrence: {
        frequency: 'weekly',
        interval: 1,
        weekdays: [1, 3, 5],
        end: { kind: 'never' },
      },
    });
    const after = await listOccurrences(server, '2026-12-21', '2027-01-10');
    expect(after.map((occurrence) => occurrence.occurrenceStart)).toEqual(
      before.map((occurrence) => occurrence.occurrenceStart),
    );
  });

  it('rejects unsupported recurrence rules without storing anything', async () => {
    const server = await start();
    const base = timedSeries({ title: 'Series' });
    const validRule = {
      frequency: 'weekly',
      interval: 1,
      weekdays: [1, 3],
      end: { kind: 'never' },
    };

    const invalidRecurrences: unknown[] = [
      'weekly',
      42,
      [],
      {},
      { ...validRule, frequency: 'hourly' },
      { ...validRule, interval: 0 },
      { ...validRule, interval: -1 },
      { ...validRule, interval: 1.5 },
      { ...validRule, interval: '1' },
      { ...validRule, interval: undefined },
      { ...validRule, frequency: 'daily' },
      { ...validRule, frequency: 'monthly' },
      { ...validRule, frequency: 'yearly' },
      { ...validRule, weekdays: [] },
      { ...validRule, weekdays: [0] },
      { ...validRule, weekdays: [8] },
      { ...validRule, weekdays: [1.5] },
      { ...validRule, weekdays: ['1'] },
      { ...validRule, weekdays: [1, 1] },
      { ...validRule, weekdays: '1,3' },
      { ...validRule, unknownField: true },
      { ...validRule, end: undefined },
      { ...validRule, end: null },
      { ...validRule, end: 'never' },
      { ...validRule, end: { kind: 'sometimes' } },
      { ...validRule, end: { kind: 'until' } },
      { ...validRule, end: { kind: 'until', date: '2026-02-30' } },
      { ...validRule, end: { kind: 'until', date: '2026-12-22' } },
      { ...validRule, end: { kind: 'until', date: '2026-12-23', count: 2 } },
      { ...validRule, end: { kind: 'after' } },
      { ...validRule, end: { kind: 'after', count: 0 } },
      { ...validRule, end: { kind: 'after', count: -1 } },
      { ...validRule, end: { kind: 'after', count: 1.5 } },
      { ...validRule, end: { kind: 'after', count: '3' } },
      { ...validRule, end: { kind: 'never', date: '2026-12-23' } },
      { ...validRule, end: { kind: 'never', extra: true } },
    ];

    for (const recurrence of invalidRecurrences) {
      const response = await postEvent(server, { ...base, recurrence });
      expect(response.status, JSON.stringify(recurrence)).toBe(400);
      const payload = (await response.json()) as { error?: unknown };
      expect(typeof payload.error, JSON.stringify(recurrence)).toBe('string');
      expect((payload.error as string).length, JSON.stringify(recurrence)).toBeGreaterThan(0);
    }

    const allDay = {
      calendarId: 'personal',
      title: 'All day',
      kind: 'all_day',
      startDate: '2026-12-23',
      endDate: '2026-12-24',
    };
    const invalidAllDay = await postEvent(server, {
      ...allDay,
      recurrence: {
        frequency: 'daily',
        interval: 1,
        end: { kind: 'until', date: '2026-12-22' },
      },
    });
    expect(invalidAllDay.status).toBe(400);

    expect(await listOccurrences(server, '2026-12-01', '2027-01-01')).toEqual([]);
  });
});
