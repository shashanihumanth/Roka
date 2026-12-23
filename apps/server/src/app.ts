import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import {
  validateCalendarCreate,
  validateCalendarPatch,
  validateDateRange,
  validateEventCreate,
  validateEventUpdate,
  validateOccurrenceScope,
  validateSettingsPatch,
  type OccurrenceScope,
  type EventRecord,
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
  applyUndo,
  captureDeleteSnapshot,
  createEvent,
  deleteFollowing,
  detachOccurrence,
  excludeOccurrence,
  findOccurrenceTarget,
  followingRule,
  getEvent,
  listOccurrences,
  occurrenceEditBase,
  searchEvents,
  splitSeries,
  updateEvent,
  type OccurrenceTarget,
} from './events.js';
import { exportAllCalendarsFile, exportCalendarFile, type ExportFile } from './export.js';
import {
  importFiles,
  ImportRequestError,
  MAX_IMPORT_UPLOAD_BYTES,
  type ImportRequest,
  type ImportUploadFile,
} from './import.js';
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

type ScopeResolution =
  | { ok: false; status: number; code: string; message: string }
  | { ok: true; scope: 'all'; occurrenceStart: null; target: null }
  | {
      ok: true;
      scope: Exclude<OccurrenceScope, 'all'>;
      occurrenceStart: string;
      target: OccurrenceTarget;
    };

/**
 * Resolves the scope and occurrence identity shared by occurrence edits and
 * deletes, so both routes answer validation and conflict errors alike.
 */
function resolveOccurrenceScope(
  db: Db,
  existing: EventRecord,
  query: Record<string, unknown>,
): ScopeResolution {
  const scope = validateOccurrenceScope(query['scope'], query['occurrenceStart'], existing.kind);
  if (!scope.ok) {
    return { ok: false, status: 400, code: 'invalid_scope', message: scope.error };
  }
  if (scope.value.scope === 'all') {
    return { ok: true, scope: 'all', occurrenceStart: null, target: null };
  }
  if (existing.recurrence === null) {
    return {
      ok: false,
      status: 409,
      code: 'invalid_scope',
      message: 'Occurrence scopes apply only to a series.',
    };
  }
  const occurrenceStart = scope.value.occurrenceStart;
  if (occurrenceStart === null) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_scope',
      message: 'occurrenceStart is required for this scope.',
    };
  }
  const target = findOccurrenceTarget(db, existing, occurrenceStart);
  if (target === undefined || (scope.value.scope === 'this' && target.excluded)) {
    return {
      ok: false,
      status: 409,
      code: 'occurrence_not_found',
      message: 'That occurrence does not exist in the series.',
    };
  }
  return { ok: true, scope: scope.value.scope, occurrenceStart, target };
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

  app.get<{ Params: { id: string } }>('/api/calendars/:id/export.ics', (request, reply) => {
    const file = exportCalendarFile(db, request.params.id);
    if (file === undefined) {
      return reply.code(404).send(errorBody('calendar_not_found', 'That calendar does not exist.'));
    }
    return sendExport(reply, file);
  });

  app.get('/api/export.zip', (_request, reply) => sendExport(reply, exportAllCalendarsFile(db)));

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
    const query = request.query as Record<string, unknown>;
    const scope = resolveOccurrenceScope(db, existing, query);
    if (!scope.ok) {
      return reply.code(scope.status).send(errorBody(scope.code, scope.message));
    }
    if (scope.scope === 'all') {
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
    }

    const { occurrenceStart, target } = scope;
    const occurrenceDate = target.occurrenceDate;
    const base =
      scope.scope === 'this'
        ? occurrenceEditBase(existing, occurrenceDate, null)
        : occurrenceEditBase(
            existing,
            occurrenceDate,
            followingRule(
              existing.recurrence as NonNullable<EventRecord['recurrence']>,
              target.ordinal,
            ),
          );
    const result = validateEventUpdate(request.body, base, displayTimeZone());
    if (!result.ok) {
      return reply.code(400).send(errorBody('invalid_event', result.error));
    }
    if (scope.scope === 'this' && result.value.recurrence !== null) {
      return reply
        .code(400)
        .send(
          errorBody('invalid_event', 'A detached event is standalone; recurrence must be null.'),
        );
    }
    if (!calendarExists(db, result.value.calendarId)) {
      return reply
        .code(400)
        .send(errorBody('invalid_calendar', 'calendarId must name an existing calendar.'));
    }
    const saved =
      scope.scope === 'this'
        ? detachOccurrence(db, existing, occurrenceStart, result.value)
        : splitSeries(db, existing, occurrenceStart, occurrenceDate, target.ordinal, result.value);
    if (saved === undefined) {
      return reply
        .code(409)
        .send(errorBody('occurrence_not_found', 'That occurrence could not be changed.'));
    }
    return saved;
  });

  app.delete<{ Params: { id: string } }>('/api/events/:id', (request, reply) => {
    const existing = getEvent(db, request.params.id);
    if (existing === undefined) {
      return reply.code(404).send(errorBody('event_not_found', 'That event does not exist.'));
    }
    const query = request.query as Record<string, unknown>;
    const scope = resolveOccurrenceScope(db, existing, query);
    if (!scope.ok) {
      return reply.code(scope.status).send(errorBody(scope.code, scope.message));
    }
    let snapshot;
    if (scope.scope === 'all') {
      snapshot = captureDeleteSnapshot(db, existing.id);
    } else {
      const { occurrenceStart, target } = scope;
      snapshot =
        scope.scope === 'this'
          ? excludeOccurrence(db, existing.id, occurrenceStart)
          : deleteFollowing(db, existing, occurrenceStart, target.occurrenceDate, target.ordinal);
    }
    if (snapshot === undefined) {
      return reply.code(404).send(errorBody('event_not_found', 'That event does not exist.'));
    }
    const { token, expiresAt } = undoStore.remember(snapshot);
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
    if (result.snapshot.kind === 'event' && !calendarExists(db, result.snapshot.event.calendarId)) {
      return reply
        .code(409)
        .send(errorBody('calendar_missing', 'The event’s calendar no longer exists.'));
    }
    const applied = applyUndo(db, result.snapshot);
    if (!applied.ok) {
      if (applied.reason === 'calendar_missing') {
        return reply
          .code(409)
          .send(errorBody('calendar_missing', 'The event’s calendar no longer exists.'));
      }
      return reply
        .code(409)
        .send(errorBody('undo_conflict', 'The event could not be restored because it changed.'));
    }
    return applied.event;
  });

  registerImportRoute(app, db);
  registerWebApp(app, options.webDir);

  return app;
}

const MAX_IMPORT_FILES = 500;
const MAX_IMPORT_PARTS = 502;
const IMPORT_FIELDS = new Set(['calendarId']);

function multipartFailure(error: unknown): ImportRequestError | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  const code = String(error.code);
  if (code === 'FST_REQ_FILE_TOO_LARGE') {
    return new ImportRequestError(
      413,
      'upload_too_large',
      `Import uploads can be at most ${MAX_IMPORT_UPLOAD_BYTES / (1024 * 1024)} MiB.`,
    );
  }
  if (code.startsWith('FST_')) {
    return new ImportRequestError(400, 'invalid_import', 'The upload could not be read.');
  }
  return undefined;
}

async function readImportUpload(request: FastifyRequest): Promise<ImportRequest> {
  const files: ImportUploadFile[] = [];
  let targetCalendarId: string | null = null;
  let calendarFieldSeen = false;
  let totalBytes = 0;
  try {
    for await (const part of request.parts()) {
      if (part.type === 'file') {
        if (part.fieldname !== 'files') {
          part.file.resume();
          throw new ImportRequestError(
            400,
            'invalid_import',
            'Upload .ics and .zip files in fields named "files".',
          );
        }
        const data = await part.toBuffer();
        if (part.file.truncated) {
          throw new ImportRequestError(
            413,
            'upload_too_large',
            `Import uploads can be at most ${MAX_IMPORT_UPLOAD_BYTES / (1024 * 1024)} MiB.`,
          );
        }
        totalBytes += data.byteLength;
        if (totalBytes > MAX_IMPORT_UPLOAD_BYTES) {
          throw new ImportRequestError(
            413,
            'upload_too_large',
            `Import uploads can be at most ${MAX_IMPORT_UPLOAD_BYTES / (1024 * 1024)} MiB.`,
          );
        }
        files.push({ filename: part.filename, data });
        continue;
      }
      if (!IMPORT_FIELDS.has(part.fieldname)) {
        throw new ImportRequestError(
          400,
          'invalid_import',
          `Unknown import field "${part.fieldname}".`,
        );
      }
      if (calendarFieldSeen) {
        throw new ImportRequestError(
          400,
          'invalid_import',
          'The calendarId field was supplied more than once.',
        );
      }
      calendarFieldSeen = true;
      const value = typeof part.value === 'string' ? part.value.trim() : '';
      targetCalendarId = value.length > 0 ? value : null;
    }
  } catch (error) {
    if (error instanceof ImportRequestError) {
      throw error;
    }
    const mapped = multipartFailure(error);
    if (mapped !== undefined) {
      throw mapped;
    }
    throw error;
  }
  return { targetCalendarId, files };
}

function registerImportRoute(app: FastifyInstance, db: Db): void {
  void app.register(async (scope) => {
    await scope.register(multipart, {
      limits: {
        fieldNameSize: 100,
        fieldSize: 1024,
        fields: 4,
        fileSize: MAX_IMPORT_UPLOAD_BYTES,
        files: MAX_IMPORT_FILES,
        parts: MAX_IMPORT_PARTS,
      },
      throwFileSizeLimit: false,
    });
    scope.post(
      '/api/import',
      { config: { security: { allowNonJsonBody: true } } },
      async (request, reply) => {
        if (!request.isMultipart()) {
          return reply
            .code(415)
            .send(
              errorBody('unsupported_media_type', 'Import requests must use multipart/form-data.'),
            );
        }
        try {
          const upload = await readImportUpload(request);
          return importFiles(db, upload);
        } catch (error) {
          if (error instanceof ImportRequestError) {
            return reply.code(error.status).send(errorBody(error.code, error.message));
          }
          const mapped = multipartFailure(error);
          if (mapped !== undefined) {
            return reply.code(mapped.status).send(errorBody(mapped.code, mapped.message));
          }
          throw error;
        }
      },
    );
  });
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

function sendExport(reply: FastifyReply, file: ExportFile): FastifyReply {
  reply.header('Content-Disposition', `attachment; filename="${file.filename}"`);
  reply.header('Cache-Control', 'no-store');
  reply.type(file.contentType);
  return reply.send(file.body);
}
