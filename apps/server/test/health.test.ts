import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type TestServer } from './helpers/server.js';

let server: TestServer | undefined;

afterEach(async () => {
  await server?.stop();
  server = undefined;
});

describe('GET /api/health', () => {
  it('returns a successful JSON response on a fresh data directory', async () => {
    server = await startServer();

    const response = await fetch(`${server.baseUrl}/api/health`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body: unknown = await response.json();
    expect(body).toMatchObject({ status: 'ok' });
    expect(body).toHaveProperty('schemaVersion', expect.any(Number));
  });

  it('listens only on loopback by default', async () => {
    server = await startServer();
    const port = Number(new URL(server.baseUrl).port);
    expect(port).toBeGreaterThan(0);

    const reachableFromOutside = await Promise.all(
      nonLoopbackIPv4Addresses().map((address) => canConnect(address, port)),
    );
    expect(reachableFromOutside).not.toContain(true);
  });
});

function nonLoopbackIPv4Addresses(): string[] {
  const addresses: string[] = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const address of entries ?? []) {
      if (address.family === 'IPv4' && !address.internal) {
        addresses.push(address.address);
      }
    }
  }
  return addresses;
}

function canConnect(host: string, port: number): Promise<boolean> {
  return new Promise((resolvePromise) => {
    const socket = connect({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      resolvePromise(false);
    }, 500);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.end();
      resolvePromise(true);
    });
    socket.once('error', () => {
      clearTimeout(timer);
      resolvePromise(false);
    });
  });
}
