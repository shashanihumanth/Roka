import Fastify, { type FastifyInstance } from 'fastify';
import type { HealthResponse } from '@roka/core';
import type { BackupScheduler } from './backup.js';
import { getSchemaVersion, type Db } from './db.js';

export function buildApp(db: Db, backups?: BackupScheduler): FastifyInstance {
  const app = Fastify({ logger: false, forceCloseConnections: true });

  app.addHook('onClose', () => {
    backups?.stop();
    db.close();
  });

  app.get('/api/health', (): HealthResponse => ({
    status: 'ok',
    schemaVersion: getSchemaVersion(db),
  }));

  return app;
}
