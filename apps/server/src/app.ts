import Fastify, { type FastifyInstance } from 'fastify';
import type { HealthResponse } from '@roka/core';
import { getSchemaVersion, type Db } from './db.js';

export function buildApp(db: Db): FastifyInstance {
  const app = Fastify({ logger: false, forceCloseConnections: true });

  app.addHook('onClose', () => {
    db.close();
  });

  app.get('/api/health', (): HealthResponse => ({
    status: 'ok',
    schemaVersion: getSchemaVersion(db),
  }));

  return app;
}
