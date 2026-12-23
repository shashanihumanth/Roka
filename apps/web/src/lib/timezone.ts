import { isValidTimeZone } from '@roka/core';

/** The timezone the browser reports, or undefined when it cannot report a valid one. */
export function browserTimeZone(): string | undefined {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone !== undefined && zone.length > 0 && isValidTimeZone(zone) ? zone : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Resolves an unset display timezone. The browser's zone wins; the server's
 * zone, passed from the settings response, is the fallback.
 */
export function resolveDisplayTimeZone(serverTimeZone: string | null): string {
  const browser = browserTimeZone();
  if (browser !== undefined) {
    return browser;
  }
  if (serverTimeZone !== null && isValidTimeZone(serverTimeZone)) {
    return serverTimeZone;
  }
  return 'UTC';
}
