import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { validateSettingsPatch, type HealthResponse } from '@roka/core';
import type { BackupScheduler } from './backup.js';
import { listCalendars } from './calendars.js';
import { getSchemaVersion, type Db } from './db.js';
import { getSettings, updateSettings } from './settings.js';

export interface BuildAppOptions {
  webDir?: string;
  serverTimeZone?: string;
  backups?: BackupScheduler;
}

export function buildApp(db: Db, options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: false, forceCloseConnections: true });
  const serverTimeZone = resolveServerTimeZone(options.serverTimeZone);

  app.addHook('onClose', () => {
    options.backups?.stop();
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
      return reply.code(400).send({ error: result.error });
    }
    return updateSettings(db, result.value);
  });

  app.get('/api/calendars', () => listCalendars(db));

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
