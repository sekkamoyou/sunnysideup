// SPDX-License-Identifier: MPL-2.0
/**
 * Synchronous pending-commit persistence across localStorage and
 * sessionStorage, separated per connection source so mock activity never
 * clears a real-hardware pending record.
 */
import { t } from './i18n.js';
import { getLocalStorage, getSessionStorage, type StorageLike } from './storage.js';

export const PENDING_COMMIT_KEYS = {
  webhid: 'sunnysideup:pending-commit:webhid',
  mock: 'sunnysideup:pending-commit:mock',
} as const;

export type PendingCommitSource = keyof typeof PENDING_COMMIT_KEYS;

export const PENDING_COMMIT_SOURCES: readonly PendingCommitSource[] = ['webhid', 'mock'];

export interface PendingCommitView {
  readonly operation: string;
  readonly source: string;
  readonly generation: number;
  readonly startedAt: number;
}

export interface PendingWriteResult {
  readonly ok: boolean;
  readonly failedStores: number;
  readonly error: unknown;
}

export function pendingCommitKey(source: string): string | null {
  if (source === 'webhid' || source === 'mock') return PENDING_COMMIT_KEYS[source];
  return null;
}

export function defaultPendingStorages(): readonly StorageLike[] {
  const out: StorageLike[] = [];
  const local = getLocalStorage();
  const session = getSessionStorage();
  if (local) out.push(local);
  if (session) out.push(session);
  return out;
}

export function persistPendingCommit(
  record: PendingCommitView,
  storages: readonly StorageLike[] = defaultPendingStorages(),
): PendingWriteResult {
  const key = pendingCommitKey(record.source);
  if (!key) {
    return {
      ok: false,
      failedStores: Math.max(1, storages.length),
      error: new Error(t('pending.unsupportedSource', { source: record.source })),
    };
  }
  if (storages.length === 0) {
    return {
      ok: false,
      failedStores: 1,
      error: new Error(t('pending.noStorage')),
    };
  }
  const text = JSON.stringify(record);
  let failedStores = 0;
  let firstError: unknown = null;
  for (const storage of storages) {
    try {
      storage.setItem(key, text);
    } catch (error) {
      failedStores += 1;
      if (firstError === null) firstError = error;
    }
  }
  return { ok: failedStores === 0, failedStores, error: firstError };
}

export function clearPendingCommit(
  sourceOrStorages: PendingCommitSource | readonly StorageLike[] = defaultPendingStorages(),
  maybeStorages?: readonly StorageLike[],
): void {
  let sources: readonly PendingCommitSource[];
  let storages: readonly StorageLike[];
  if (typeof sourceOrStorages === 'string') {
    sources = [sourceOrStorages];
    storages = maybeStorages ?? defaultPendingStorages();
  } else {
    sources = PENDING_COMMIT_SOURCES;
    storages = sourceOrStorages;
  }
  for (const source of sources) {
    const key = PENDING_COMMIT_KEYS[source];
    for (const storage of storages) {
      try {
        storage.removeItem(key);
      } catch {
        // Ignore storage removal failures (private mode / quota).
      }
    }
  }
}

function parseRecord(text: string | null): PendingCommitView | null {
  if (!text) return null;
  try {
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const obj = raw as Record<string, unknown>;
    if (typeof obj['operation'] !== 'string' || typeof obj['source'] !== 'string') return null;
    if (typeof obj['generation'] !== 'number' || typeof obj['startedAt'] !== 'number') return null;
    return {
      operation: obj['operation'],
      source: obj['source'],
      generation: obj['generation'],
      startedAt: obj['startedAt'],
    };
  } catch {
    return null;
  }
}

export function readPendingCommit(
  sourceOrStorages?: PendingCommitSource | readonly StorageLike[],
  maybeStorages?: readonly StorageLike[],
): PendingCommitView | null {
  let sources: readonly PendingCommitSource[];
  let storages: readonly StorageLike[];
  if (typeof sourceOrStorages === 'string') {
    sources = [sourceOrStorages];
    storages = maybeStorages ?? defaultPendingStorages();
  } else {
    sources = PENDING_COMMIT_SOURCES;
    storages = sourceOrStorages ?? defaultPendingStorages();
  }
  for (const source of sources) {
    const key = PENDING_COMMIT_KEYS[source];
    for (const storage of storages) {
      try {
        const parsed = parseRecord(storage.getItem(key));
        if (parsed) return parsed;
      } catch {
        // Continue to the next storage.
      }
    }
  }
  return null;
}
