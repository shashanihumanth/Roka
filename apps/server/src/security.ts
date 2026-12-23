import type { FastifyInstance, FastifyRequest } from 'fastify';

/**
 * Per-route request-security options. Routes opt out of the JSON body check
 * only when they intentionally accept another media type, such as multipart
 * import. Host and Origin validation always apply.
 */
export interface SecurityRouteConfig {
  allowNonJsonBody?: boolean;
}

interface RouteConfig {
  security?: SecurityRouteConfig;
}

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-XSS-Protection': '0',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy':
    'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()',
};

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const JSON_CONTENT_TYPE = /^application\/(?:json|[a-z0-9.+-]+\+json)$/;

function parseHost(hostHeader: string | undefined): URL | undefined {
  if (hostHeader === undefined || hostHeader.length === 0) {
    return undefined;
  }
  try {
    const url = new URL(`http://${hostHeader}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      return undefined;
    }
    return url;
  } catch {
    return undefined;
  }
}

export function isAllowedHost(hostHeader: string | undefined): boolean {
  const url = parseHost(hostHeader);
  if (url === undefined) {
    return false;
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  return LOOPBACK_HOSTNAMES.has(hostname);
}

export function isSameOriginOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined,
): boolean {
  if (originHeader === undefined || originHeader === 'null') {
    return false;
  }
  const hostUrl = parseHost(hostHeader);
  if (hostUrl === undefined) {
    return false;
  }
  try {
    const originUrl = new URL(originHeader);
    if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') {
      return false;
    }
    if (
      originUrl.username ||
      originUrl.password ||
      originUrl.pathname !== '/' ||
      originUrl.search ||
      originUrl.hash
    ) {
      return false;
    }
    return originUrl.origin === hostUrl.origin;
  } catch {
    return false;
  }
}

function isJsonContentType(contentType: string | undefined): boolean {
  if (contentType === undefined) {
    return false;
  }
  const mediaType = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return JSON_CONTENT_TYPE.test(mediaType);
}

function requestHasBody(request: FastifyRequest): boolean {
  const contentLength = request.headers['content-length'];
  if (contentLength !== undefined) {
    return contentLength !== '0';
  }
  return request.headers['transfer-encoding'] !== undefined;
}

function allowsNonJsonBody(request: FastifyRequest): boolean {
  const config = request.routeOptions?.config as RouteConfig | undefined;
  return config?.security?.allowNonJsonBody === true;
}

function securityError(code: string, message: string) {
  return { error: message, code };
}

/**
 * Registers the global request guard and response headers. The hooks are
 * installed on the Fastify instance before routes, so they cover every
 * mutating route, including routes registered after the app is built.
 */
export function registerRequestSecurity(app: FastifyInstance): void {
  app.addHook('onRequest', async (request, reply) => {
    if (!isAllowedHost(request.headers.host)) {
      return reply
        .code(403)
        .type('application/json; charset=utf-8')
        .send(
          securityError(
            'forbidden_host',
            'Roka only accepts requests addressed to a local loopback host.',
          ),
        );
    }

    if (!MUTATING_METHODS.has(request.method.toUpperCase())) {
      return;
    }

    if (!isSameOriginOrigin(request.headers.origin, request.headers.host)) {
      return reply
        .code(403)
        .type('application/json; charset=utf-8')
        .send(
          securityError(
            'forbidden_origin',
            'Mutating requests must come from the Roka page on this host.',
          ),
        );
    }

    if (allowsNonJsonBody(request)) {
      return;
    }

    const contentType = request.headers['content-type'];
    const hasUnsupportedType = contentType !== undefined && !isJsonContentType(contentType);
    const hasUnannouncedBody = contentType === undefined && requestHasBody(request);
    if (hasUnsupportedType || hasUnannouncedBody) {
      return reply
        .code(415)
        .type('application/json; charset=utf-8')
        .send(
          securityError(
            'unsupported_media_type',
            'Mutating requests with a body must use application/json.',
          ),
        );
    }
  });

  app.addHook('onSend', async (_request, reply, payload) => {
    reply.headers(SECURITY_HEADERS);
    return payload;
  });
}
