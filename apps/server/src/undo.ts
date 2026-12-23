import { randomUUID } from 'node:crypto';
import type { EventRecord } from '@roka/core';

interface UndoEntry {
  event: EventRecord;
  expiresAt: number;
}

export type TakeUndoResult =
  { ok: true; event: EventRecord } | { ok: false; reason: 'missing' | 'expired' };

/** In-memory five-second single-use undo snapshots. Nothing survives a restart. */
export class UndoStore {
  private readonly entries = new Map<string, UndoEntry>();

  constructor(
    private readonly lifetimeMs = 5_000,
    private readonly now: () => number = Date.now,
  ) {}

  remember(event: EventRecord): { token: string; expiresAt: string } {
    this.prune();
    const token = randomUUID();
    const expiresAt = this.now() + this.lifetimeMs;
    this.entries.set(token, { event, expiresAt });
    return { token, expiresAt: new Date(expiresAt).toISOString() };
  }

  take(token: string): TakeUndoResult {
    const entry = this.entries.get(token);
    if (entry === undefined) {
      return { ok: false, reason: 'missing' };
    }
    this.entries.delete(token);
    if (this.now() > entry.expiresAt) {
      return { ok: false, reason: 'expired' };
    }
    return { ok: true, event: entry.event };
  }

  clear(): void {
    this.entries.clear();
  }

  private prune(): void {
    const now = this.now();
    for (const [token, entry] of this.entries) {
      if (now > entry.expiresAt) {
        this.entries.delete(token);
      }
    }
  }
}
