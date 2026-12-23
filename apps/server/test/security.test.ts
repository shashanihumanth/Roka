import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { openDatabase } from '../src/db.js';
import { startServer, type TestServer } from './helpers/server.js';

const servers: TestServer[] = [];
const directories: string[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.stop();
  }
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

interface RawResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}

function rawRequest(
  baseUrl: string,
  path: string,
  options: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<RawResponse> {
  const target = new URL(baseUrl);
  return new Promise((resolvePromise, rejectPromise) => {
    const request = httpRequest(
      {
        hostname: target.hostname,
        port: Number(target.port),
        path,
        method: options.method ?? 'GET',
        headers: options.headers,
      },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          body += chunk;
        });
        response.on('end', () => {
          resolvePromise({ status: response.statusCode ?? 0, headers: response.headers, body });
        });
      },
    );
    request.on('error', rejectPromise);
    if (options.body !== undefined) {
      request.write(options.body);
    }
    request.end();
  });
}

function sameOriginHeaders(server: TestServer, extra: Record<string, string> = {}) {
  return { origin: new URL(server.baseUrl).origin, ...extra };
}

async function start(): Promise<TestServer> {
  const server = await startServer();
  servers.push(server);
  return server;
}

describe('request security guard', () => {
  it('accepts a same-origin JSON mutation and sends no CORS headers', async () => {
    const server = await start();

    const response = await fetch(`${server.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: sameOriginHeaders(server, { 'content-type': 'application/json' }),
      body: JSON.stringify({ timeFormat: '12h' }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
    await expect(response.json()).resolves.toMatchObject({ timeFormat: '12h' });
  });

  it('rejects a mutation whose content type is not JSON', async () => {
    const server = await start();

    const formResponse = await fetch(`${server.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: sameOriginHeaders(server, { 'content-type': 'application/x-www-form-urlencoded' }),
      body: 'timeFormat=12h',
    });
    expect(formResponse.status).toBe(415);
    expect(formResponse.headers.get('access-control-allow-origin')).toBeNull();

    const body = JSON.stringify({ timeFormat: '12h' });
    const missingType = await rawRequest(server.baseUrl, '/api/settings', {
      method: 'PATCH',
      headers: sameOriginHeaders(server, {
        host: new URL(server.baseUrl).host,
        'content-length': String(Buffer.byteLength(body)),
      }),
      body,
    });
    expect(missingType.status).toBe(415);

    const settings = await fetch(`${server.baseUrl}/api/settings`);
    await expect(settings.json()).resolves.toMatchObject({ timeFormat: '24h' });
  });

  it('rejects mutations with a mismatched, missing, or null Origin', async () => {
    const server = await start();
    const port = Number(new URL(server.baseUrl).port);
    const body = JSON.stringify({ timeFormat: '12h' });

    const mismatched = await fetch(`${server.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: 'http://attacker.example' },
      body,
    });
    expect(mismatched.status).toBe(403);
    expect(mismatched.headers.get('access-control-allow-origin')).toBeNull();

    const otherPort = await fetch(`${server.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${port + 1}` },
      body,
    });
    expect(otherPort.status).toBe(403);

    const missing = await fetch(`${server.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body,
    });
    expect(missing.status).toBe(403);

    const nullOrigin = await fetch(`${server.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: 'null' },
      body,
    });
    expect(nullOrigin.status).toBe(403);

    const settings = await fetch(`${server.baseUrl}/api/settings`);
    await expect(settings.json()).resolves.toMatchObject({ timeFormat: '24h' });
  });

  it('accepts mutating requests without a body and without a content type', async () => {
    const server = await start();

    const created = await fetch(`${server.baseUrl}/api/events`, {
      method: 'POST',
      headers: sameOriginHeaders(server, { 'content-type': 'application/json' }),
      body: JSON.stringify({
        calendarId: 'personal',
        title: 'Standalone event',
        kind: 'timed',
        startUtc: '2026-12-23T09:00:00.000Z',
        endUtc: '2026-12-23T10:00:00.000Z',
      }),
    });
    expect(created.status).toBe(201);
    const event = (await created.json()) as { id: string };

    const deleted = await fetch(`${server.baseUrl}/api/events/${event.id}`, {
      method: 'DELETE',
      headers: sameOriginHeaders(server),
    });
    expect(deleted.status).toBe(200);
    const { undoToken } = (await deleted.json()) as { undoToken: string };

    const restored = await fetch(`${server.baseUrl}/api/undo/${undoToken}`, {
      method: 'POST',
      headers: sameOriginHeaders(server),
    });
    expect(restored.status).toBe(200);
  });

  it('rejects unknown Host headers while allowing the loopback hosts and ports in use', async () => {
    const server = await start();
    const port = new URL(server.baseUrl).port;

    const unknownHost = await rawRequest(server.baseUrl, '/api/health', {
      headers: { host: 'attacker.example' },
    });
    expect(unknownHost.status).toBe(403);
    expect(unknownHost.headers['access-control-allow-origin']).toBeUndefined();

    const unknownHostMutation = await rawRequest(server.baseUrl, '/api/settings', {
      method: 'PATCH',
      headers: {
        host: 'attacker.example',
        origin: `http://attacker.example:${port}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ timeFormat: '12h' }),
    });
    expect(unknownHostMutation.status).toBe(403);

    for (const host of [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]) {
      const response = await rawRequest(server.baseUrl, '/api/health', { headers: { host } });
      expect(response.status, `Host ${host}`).toBe(200);
    }

    const localhostMutation = await rawRequest(server.baseUrl, '/api/settings', {
      method: 'PATCH',
      headers: {
        host: `localhost:${port}`,
        origin: `http://localhost:${port}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ timeFormat: '12h' }),
    });
    expect(localhostMutation.status).toBe(200);
  });

  it('sends no CORS headers on preflight-like requests', async () => {
    const server = await start();

    const response = await rawRequest(server.baseUrl, '/api/settings', {
      method: 'OPTIONS',
      headers: {
        host: new URL(server.baseUrl).host,
        origin: 'http://attacker.example',
        'access-control-request-method': 'PATCH',
      },
    });

    expect(response.status).toBeGreaterThanOrEqual(400);
    for (const header of Object.keys(response.headers)) {
      expect(header.toLowerCase().startsWith('access-control-')).toBe(false);
    }
  });

  it('applies the guard to mutating routes registered after the app is built', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'roka-security-'));
    directories.push(dataDir);
    const db = openDatabase(dataDir, resolve(import.meta.dirname, '../migrations'));
    const app = buildApp(db);
    app.post('/api/later', () => ({ ok: true }));
    app.addContentTypeParser(
      'multipart/form-data',
      { parseAs: 'string' },
      (_request, body, done) => {
        done(null, body);
      },
    );
    app.post(
      '/api/later-import',
      { config: { security: { allowNonJsonBody: true } } },
      () => ({ ok: true }),
    );

    try {
      const host = '127.0.0.1:3000';
      const origin = `http://${host}`;
      const headers = { host, origin, 'content-type': 'application/json' };

      const rejected = await app.inject({
        method: 'POST',
        url: '/api/later',
        headers: { host, 'content-type': 'application/json' },
        payload: {},
      });
      expect(rejected.statusCode).toBe(403);

      const accepted = await app.inject({
        method: 'POST',
        url: '/api/later',
        headers,
        payload: {},
      });
      expect(accepted.statusCode).toBe(200);
      expect(accepted.json()).toEqual({ ok: true });

      const multipart = 'multipart/form-data; boundary=----roka';
      const uploadRejected = await app.inject({
        method: 'POST',
        url: '/api/later-import',
        headers: { host, 'content-type': multipart },
        payload: '------roka--',
      });
      expect(uploadRejected.statusCode).toBe(403);

      const uploadAccepted = await app.inject({
        method: 'POST',
        url: '/api/later-import',
        headers: { host, origin, 'content-type': multipart },
        payload: '------roka--',
      });
      expect(uploadAccepted.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it('does not log request bodies, event titles, descriptions, or locations', async () => {
    const server = await start();
    const title = 'Private dental appointment';
    const description = 'Bring the insurance letter';
    const location = 'Corner of Maple and Third';

    const created = await fetch(`${server.baseUrl}/api/events`, {
      method: 'POST',
      headers: sameOriginHeaders(server, { 'content-type': 'application/json' }),
      body: JSON.stringify({
        calendarId: 'personal',
        title,
        description,
        location,
        kind: 'timed',
        startUtc: '2026-12-23T09:00:00.000Z',
        endUtc: '2026-12-23T10:00:00.000Z',
      }),
    });
    expect(created.status).toBe(201);
    const event = (await created.json()) as { id: string };

    await fetch(`${server.baseUrl}/api/events/${event.id}`, {
      method: 'PATCH',
      headers: sameOriginHeaders(server, { 'content-type': 'application/json' }),
      body: JSON.stringify({
        calendarId: 'personal',
        title,
        description,
        location,
        kind: 'timed',
        startUtc: '2026-12-23T09:00:00.000Z',
        endUtc: '2026-12-23T10:00:00.000Z',
      }),
    });
    await fetch(`${server.baseUrl}/api/events/${event.id}`, {
      method: 'DELETE',
      headers: sameOriginHeaders(server),
    });

    const logs = server.output();
    expect(logs).not.toContain(title);
    expect(logs).not.toContain(description);
    expect(logs).not.toContain(location);
    expect(logs).not.toContain('"title"');
  });
});

describe('served app security headers', () => {
  async function buildWebDir(): Promise<string> {
    const webDir = await mkdtemp(join(tmpdir(), 'roka-security-web-'));
    directories.push(webDir);
    await writeFile(
      join(webDir, 'index.html'),
      '<!doctype html><html lang="en"><head><title>Roka</title></head><body><div id="root">Roka shell</div></body></html>',
    );
    return webDir;
  }

  it('sends a self-only CSP and safety headers on the app and the API, with no CORS headers', async () => {
    const webDir = await buildWebDir();
    const server = await startServer({ env: { ROKA_WEB_DIR: webDir } });
    servers.push(server);

    const page = await fetch(`${server.baseUrl}/`, { headers: { accept: 'text/html' } });
    expect(page.status).toBe(200);
    const csp = page.headers.get('content-security-policy');
    expect(csp).not.toBeNull();
    const policy = csp ?? '';
    expect(policy).not.toMatch(/https?:\/\//);
    expect(policy).not.toMatch(/unsafe-inline|unsafe-eval|\*/);
    const directives = new Map(
      policy.split(';').map((part) => {
        const [name, ...values] = part.trim().split(/\s+/);
        return [name, values.join(' ')];
      }),
    );
    expect(directives.get('default-src')).toBe("'self'");
    expect(directives.get('script-src')).toBe("'self'");
    expect(directives.get('style-src')).toBe("'self'");
    expect(directives.get('img-src')).toBe("'self'");
    expect(directives.get('font-src')).toBe("'self'");
    expect(directives.get('connect-src')).toBe("'self'");
    expect(directives.get('object-src')).toBe("'none'");
    expect(directives.get('base-uri')).toBe("'self'");
    expect(directives.get('frame-ancestors')).toBe("'none'");
    expect(directives.get('form-action')).toBe("'self'");

    for (const response of [page, await fetch(`${server.baseUrl}/api/health`)]) {
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('x-frame-options')).toBe('DENY');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      expect(response.headers.get('cross-origin-opener-policy')).toBe('same-origin');
      expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
      expect(response.headers.get('permissions-policy')).toContain('camera=()');
      expect(response.headers.get('permissions-policy')).toContain('geolocation=()');
      expect(response.headers.get('permissions-policy')).toContain('microphone=()');
      expect(response.headers.get('access-control-allow-origin')).toBeNull();
    }

    const missing = await fetch(`${server.baseUrl}/api/does-not-exist`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get('content-security-policy')).toBe(policy);
    expect(missing.headers.get('x-content-type-options')).toBe('nosniff');
  });
});
