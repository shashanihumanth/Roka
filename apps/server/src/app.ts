import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import {
  validateCalendarCreate,
  validateCalendarPatch,
  validateDateRange,
  validateEventCreate,
  validateEventUpdate,
  validateSettingsPatch,
  type HealthResponse,
} from '@roka/core';
import type { BackupScheduler } from './backup.js';
import {
  calendarExists,
  createCalendar,
  deleteCalendar,
  listCalendars,
  updateCalendar,
} from './calendars.js';
import { getSchemaVersion, type Db } from './db.js';
import {
  createEvent,
  deleteEvent,
  getEvent,
  listOccurrences,
  restoreEvent,
  searchEvents,
  updateEvent,
} from './events.js';
import { registerRequestSecurity } from './security.js';
import { getSettings, updateSettings } from './settings.js';
import { UndoStore } from './undo.js';

interface ErrorBody {
  error: string;
  code: string;
}

function errorBody(code: string, message: string): ErrorBody {
  return { error: message, code };
}

export interface BuildAppOptions {
  webDir?: string;
  serverTimeZone?: string;
  backups?: BackupScheduler;
}

export function buildApp(db: Db, options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: false, forceCloseConnections: true });
  registerRequestSecurity(app);
  const serverTimeZone = resolveServerTimeZone(options.serverTimeZone);
  const undoStore = new UndoStore();

  const displayTimeZone = (): string => getSettings(db).displayTimezone ?? serverTimeZone;

  app.addHook('onClose', () => {
    options.backups?.stop();
    undoStore.clear();
    db.close();
  });

  app.get('/api/health', (): HealthResponse => ({
    status: 'ok',
    schemaVersion: getSchemaVersion(db),
  }));

  app.get('/api/settings', (_request, reply) => {
    reply.header('X-Roka-Server-Timezone', serverTimeZone);
    return getSettings(db);
  });

  app.patch('/api/settings', (request, reply) => {
    const result = validateSettingsPatch(request.body);
    if (!result.ok) {
      return reply.code(400).send(errorBody('invalid_settings', result.error));
    }
    return updateSettings(db, result.value);
  });

  app.get('/api/calendars', () => listCalendars(db));

  app.post('/api/calendars', (request, reply) => {
    const result = validateCalendarCreate(request.body);
    if (!result.ok) {
      return reply.code(400).send(errorBody('invalid_calendar', result.error));
    }
    return reply.code(201).send(createCalendar(db, result.value));
  });

  app.patch<{ Params: { id: string } }>('/api/calendars/:id', (request, reply) => {
    const result = validateCalendarPatch(request.body);
    if (!result.ok) {
      return reply.code(400).send(errorBody('invalid_calendar', result.error));
    }
    const updated = updateCalendar(db, request.params.id, result.value);
    if (updated === undefined) {
      return reply.code(404).send(errorBody('calendar_not_found', 'That calendar does not exist.'));
    }
    return updated;
  });

  app.delete<{ Params: { id: string } }>('/api/calendars/:id', (request, reply) => {
    const result = deleteCalendar(db, request.params.id);
    if (!result.ok) {
      if (result.reason === 'last_calendar') {
        return reply
          .code(409)
          .send(
            errorBody(
              'last_calendar',
              'Roka needs at least one calendar. Create another calendar before deleting this one.',
            ),
          );
      }
      return reply.code(404).send(errorBody('calendar_not_found', 'That calendar does not exist.'));
    }
    return { removedEvents: result.removedEvents };
  });

  app.get('/api/events', (request, reply) => {
    const query = request.query as Record<string, unknown>;
    const range = validateDateRange(query['from'], query['to']);
    if (!range.ok) {
      return reply.code(400).send(errorBody('invalid_date_range', range.error));
    }
    return listOccurrences(db, range.value.from, range.value.to, displayTimeZone());
  });

  app.get('/api/events/search', (request) => {
    const query = request.query as Record<string, unknown>;
    const term = typeof query['q'] === 'string' ? query['q'] : '';
    return searchEvents(db, term, displayTimeZone());
  });

  app.get<{ Params: { id: string } }>('/api/events/:id', (request, reply) => {
    const event = getEvent(db, request.params.id);
    if (event === undefined) {
      return reply.code(404).send(errorBody('event_not_found', 'That event does not exist.'));
    }
    return event;
  });

  app.post('/api/events', (request, reply) => {
    const result = validateEventCreate(request.body, displayTimeZone());
    if (!result.ok) {
      return reply.code(400).send(errorBody('invalid_event', result.error));
    }
    if (!calendarExists(db, result.value.calendarId)) {
      return reply
        .code(400)
        .send(errorBody('invalid_calendar', 'calendarId must name an existing calendar.'));
    }
    return reply.code(201).send(createEvent(db, result.value));
  });

  app.patch<{ Params: { id: string } }>('/api/events/:id', (request, reply) => {
    const existing = getEvent(db, request.params.id);
    if (existing === undefined) {
      return reply.code(404).send(errorBody('event_not_found', 'That event does not exist.'));
    }
    const result = validateEventUpdate(request.body, existing, displayTimeZone());
    if (!result.ok) {
      return reply.code(400).send(errorBody('invalid_event', result.error));
    }
    if (!calendarExists(db, result.value.calendarId)) {
      return reply
        .code(400)
        .send(errorBody('invalid_calendar', 'calendarId must name an existing calendar.'));
    }
    const updated = updateEvent(db, existing.id, result.value);
    if (updated === undefined) {
      return reply.code(404).send(errorBody('event_not_found', 'That event does not exist.'));
    }
    return updated;
  });

  app.delete<{ Params: { id: string } }>('/api/events/:id', (request, reply) => {
    const deleted = deleteEvent(db, request.params.id);
    if (deleted === undefined) {
      return reply.code(404).send(errorBody('event_not_found', 'That event does not exist.'));
    }
    const { token, expiresAt } = undoStore.remember(deleted);
    return { undoToken: token, expiresAt };
  });

  app.post<{ Params: { token: string } }>('/api/undo/:token', (request, reply) => {
    const result = undoStore.take(request.params.token);
    if (!result.ok) {
      if (result.reason === 'expired') {
        return reply
          .code(410)
          .send(errorBody('undo_expired', 'The five-second undo window has passed.'));
      }
      return reply.code(404).send(errorBody('undo_not_found', 'That undo is no longer available.'));
    }
    if (!calendarExists(db, result.event.calendarId)) {
      return reply
        .code(409)
        .send(errorBody('calendar_missing', 'The event’s calendar no longer exists.'));
    }
    try {
      return restoreEvent(db, result.event);
    } catch {
      return reply
        .code(409)
        .send(
          errorBody('undo_conflict', 'The event could not be restored because its id is in use.'),
        );
    }
  });

  registerWebApp(app, options.webDir);

  return app;
}

function resolveServerTimeZone(configured: string | undefined): string {
  if (configured !== undefined && configured.length > 0) {
    return configured;
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function registerWebApp(app: FastifyInstance, webDir: string | undefined): void {
  const indexFile = webDir === undefined ? undefined : join(webDir, 'index.html');
  if (webDir !== undefined && indexFile !== undefined && existsSync(indexFile)) {
    app.register(fastifyStatic, { root: webDir, prefix: '/', wildcard: false });
    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && !isApiUrl(request.url) && wantsHtml(request)) {
        return reply.type('text/html; charset=utf-8').send(readFileSync(indexFile, 'utf8'));
      }
      return reply.code(404).send({ error: 'Not found' });
    });
    return;
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.method === 'GET' && request.url === '/') {
      return reply
        .code(503)
        .type('text/plain; charset=utf-8')
        .send(
          'The Roka web interface has not been built. Run "pnpm build" and start the server again.',
        );
    }
    return reply.code(404).send({ error: 'Not found' });
  });
}

function isApiUrl(url: string): boolean {
  return url === '/api' || url.startsWith('/api/');
}

function wantsHtml(request: FastifyRequest): boolean {
  const accept = request.headers.accept ?? '';
  return accept.includes('text/html') || accept.includes('*/*');
}
