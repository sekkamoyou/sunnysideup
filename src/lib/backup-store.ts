// SPDX-License-Identifier: MPL-2.0
/**
 * Local storage lists for RawBackupV1 and MouseProfileV1 with strict parsing
 * and safe quota/quota-like error reporting.
 */
import {
  createRawBackup,
  parseMouseProfile,
  parseRawBackup,
  type MouseProfileV1,
  type RawBackupV1,
} from 'libyolk';
import { t } from './i18n.js';
import { getLocalStorage, type StorageLike } from './storage.js';

export const RAW_BACKUPS_KEY = 'sunnysideup:raw-backups';
export const RAW_BACKUPS_CORRUPT_KEY = 'sunnysideup:raw-backups:corrupt';
export const RAW_BACKUPS_LOCK_NAME = 'sunnysideup:raw-backups';
export const PROFILES_KEY = 'sunnysideup:profiles';
export const MAX_RAW_BACKUPS = 20;

// Only use the synchronous fallback when Web Locks is unavailable. A failed
// lock request must propagate without attempting an unlocked write.
async function withStorageLock<T>(name: string, operation: () => T | Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (typeof locks?.request !== 'function') return operation();
  // Convert synchronous storage exceptions to rejections so the lock is released.
  return locks.request(name, { mode: 'exclusive' }, async () => operation());
}

export function withRawBackupStorageLock<T>(operation: () => T | Promise<T>): Promise<T> {
  return withStorageLock(RAW_BACKUPS_LOCK_NAME, operation);
}

export interface ListReadResult<T> {
  readonly items: readonly T[];
  readonly error: string | null;
}

export interface RawBackupListReadResult extends ListReadResult<RawBackupV1> {
  /** Raw entries that failed parse; re-written unchanged so they are never silently dropped. */
  readonly unparsedEntries: readonly unknown[];
  /** Original stored text when it was invalid JSON or not an array. */
  readonly corruptedRawText: string | null;
  /** True only when storage.getItem() itself threw; the stored list is unknown/untouched. */
  readonly readFailed: boolean;
}

export interface ListWriteResult {
  readonly ok: boolean;
  readonly error: string | null;
}

export function describeStorageError(error: unknown): string {
  if (error instanceof Error && error.name === 'QuotaExceededError') {
    return t('backup.quota');
  }
  return error instanceof Error ? error.message : String(error);
}

interface ParsedStoredRawBackups {
  readonly items: readonly RawBackupV1[];
  readonly unparsedEntries: readonly unknown[];
  readonly corruptedRawText: string | null;
}

function parseStoredRawBackupsText(existingText: string | null): ParsedStoredRawBackups {
  if (!existingText) return { items: [], unparsedEntries: [], corruptedRawText: null };
  try {
    const parsed: unknown = JSON.parse(existingText);
    if (!Array.isArray(parsed)) {
      return { items: [], unparsedEntries: [], corruptedRawText: existingText };
    }
    const items: RawBackupV1[] = [];
    const unparsedEntries: unknown[] = [];
    for (const entry of parsed) {
      try {
        items.push(parseRawBackup(entry).backup);
      } catch {
        unparsedEntries.push(entry);
      }
    }
    return { items, unparsedEntries, corruptedRawText: null };
  } catch {
    return { items: [], unparsedEntries: [], corruptedRawText: existingText };
  }
}

export function readRawBackupList(
  storage: StorageLike | null = getLocalStorage(),
): RawBackupListReadResult {
  if (!storage) {
    return {
      items: [],
      error: null,
      unparsedEntries: [],
      corruptedRawText: null,
      readFailed: false,
    };
  }
  let text: string | null;
  try {
    text = storage.getItem(RAW_BACKUPS_KEY);
  } catch (error) {
    return {
      items: [],
      error: describeStorageError(error),
      unparsedEntries: [],
      corruptedRawText: null,
      readFailed: true,
    };
  }
  const parsed = parseStoredRawBackupsText(text);
  if (parsed.corruptedRawText !== null) {
    let error: string;
    try {
      JSON.parse(parsed.corruptedRawText);
      error = t('backup.invalidBackupList');
    } catch (parseError) {
      error = t('backup.readBackupsFailed', { error: describeStorageError(parseError) });
    }
    return {
      items: [],
      error,
      unparsedEntries: [],
      corruptedRawText: parsed.corruptedRawText,
      readFailed: false,
    };
  }
  return {
    items: parsed.items,
    error:
      parsed.unparsedEntries.length > 0
        ? t('backup.skippedBackups', { count: parsed.unparsedEntries.length })
        : null,
    unparsedEntries: parsed.unparsedEntries,
    corruptedRawText: null,
    readFailed: false,
  };
}

function backupCreatedAt(backup: RawBackupV1): number {
  return typeof backup.createdAt === 'number' && Number.isFinite(backup.createdAt)
    ? backup.createdAt
    : 0;
}

function backupGroupKey(backup: RawBackupV1): string {
  return `${backup.source ?? 'unknown'}:${backup.firmwareRaw}`;
}

export interface RawBackupProtectMatch {
  readonly source: 'webhid';
  readonly firmwareRaw: number;
  readonly sha256: string;
}

export interface PruneRawBackupsOptions {
  /** Explicit backup ids that must not be evicted before older protected entries. */
  readonly protectIds?: readonly string[];
  /** The newly added candidate; kept as long as the limit permits at least one item. */
  readonly pinned?: RawBackupV1;
  /** Current live hardware session original; protected above normal group items. */
  readonly protectMatch?: RawBackupProtectMatch;
}

function matchesProtectMatch(backup: RawBackupV1, match: RawBackupProtectMatch): boolean {
  return (
    backup.source === match.source &&
    backup.firmwareRaw === match.firmwareRaw &&
    backup.sha256 === match.sha256
  );
}

/**
 * Keeps the list strictly within `limit` while preferring to preserve the
 * oldest initial original of every (source, firmwareRaw) group. If protected
 * entries alone exceed the limit, the oldest protected entries are removed
 * after non-protected ones, and the pinned new candidate is kept last.
 */
export function pruneRawBackups(
  backups: readonly RawBackupV1[],
  limit: number = MAX_RAW_BACKUPS,
  options: PruneRawBackupsOptions = {},
): readonly RawBackupV1[] {
  const boundedLimit = Math.max(0, Math.floor(limit));
  if (backups.length <= boundedLimit) return backups;

  const earliestByGroup = new Map<string, number>();
  for (let index = 0; index < backups.length; index += 1) {
    const backup = backups[index] as RawBackupV1;
    const group = backupGroupKey(backup);
    const current = earliestByGroup.get(group);
    if (
      current === undefined ||
      backupCreatedAt(backup) < backupCreatedAt(backups[current] as RawBackupV1)
    ) {
      earliestByGroup.set(group, index);
    }
  }
  const groupProtected = new Set(earliestByGroup.values());
  const pinnedIndex = options.pinned ? backups.indexOf(options.pinned) : -1;
  const protectedPriority = new Set<number>();
  const sessionProtected = new Set<number>();
  if (options.protectIds && options.protectIds.length > 0) {
    const ids = new Set(options.protectIds);
    for (let index = 0; index < backups.length; index += 1) {
      const id = (backups[index] as RawBackupV1).id;
      if (id !== undefined && ids.has(id)) protectedPriority.add(index);
    }
  }
  if (options.protectMatch) {
    for (let index = 0; index < backups.length; index += 1) {
      if (matchesProtectMatch(backups[index] as RawBackupV1, options.protectMatch)) {
        protectedPriority.add(index);
        sessionProtected.add(index);
      }
    }
  }
  if (pinnedIndex >= 0) protectedPriority.add(pinnedIndex);

  const byAge = (indexes: number[]): number[] =>
    indexes.sort(
      (a, b) =>
        backupCreatedAt(backups[a] as RawBackupV1) -
          backupCreatedAt(backups[b] as RawBackupV1) || a - b,
    );
  const allIndexes = backups.map((_, index) => index);
  const pass1 = byAge(
    allIndexes.filter((index) => !groupProtected.has(index) && !protectedPriority.has(index)),
  );
  const pass2 = byAge(
    allIndexes.filter((index) => groupProtected.has(index) && !protectedPriority.has(index)),
  );
  const pass3 = byAge(
    allIndexes.filter(
      (index) =>
        protectedPriority.has(index) &&
        index !== pinnedIndex &&
        !sessionProtected.has(index),
    ),
  );
  const pass4 = pinnedIndex >= 0 ? [pinnedIndex] : [];
  const pass5 = byAge(
    allIndexes.filter((index) => sessionProtected.has(index) && index !== pinnedIndex),
  );
  const removeCount = backups.length - boundedLimit;
  const removedIndexes = new Set(
    [...pass1, ...pass2, ...pass3, ...pass4, ...pass5].slice(0, removeCount),
  );
  return backups.filter((_, index) => !removedIndexes.has(index));
}

export interface CorruptRawBackupEntry {
  readonly timestamp: number;
  readonly raw: string;
}

export const MAX_CORRUPT_BACKUPS = 20;

function readCorruptEntries(
  storage: StorageLike,
): { readonly ok: true; readonly entries: readonly unknown[] } | { readonly ok: false; readonly error: string } {
  let text: string | null;
  try {
    text = storage.getItem(RAW_BACKUPS_CORRUPT_KEY);
  } catch (error) {
    return { ok: false, error: describeStorageError(error) };
  }
  if (!text) return { ok: true, entries: [] };
  try {
    const parsed: unknown = JSON.parse(text);
    if (Array.isArray(parsed)) {
      return { ok: true, entries: parsed.slice(-MAX_CORRUPT_BACKUPS) };
    }
    // Legacy single string/object value stays as the first array element.
    return { ok: true, entries: [parsed] };
  } catch {
    // Legacy raw non-JSON string stays verbatim as the first array element.
    return { ok: true, entries: [text] };
  }
}

function appendCorruptEntry(
  storage: StorageLike,
  corruptText: string,
  now: number = Date.now(),
): { readonly ok: true } | { readonly ok: false; readonly error: string } {
  const existing = readCorruptEntries(storage);
  if (!existing.ok) return existing;
  const entry: CorruptRawBackupEntry = { timestamp: now, raw: corruptText };
  const bounded = [...existing.entries, entry].slice(-MAX_CORRUPT_BACKUPS);
  try {
    storage.setItem(RAW_BACKUPS_CORRUPT_KEY, JSON.stringify(bounded));
    return { ok: true };
  } catch (error) {
    return { ok: false, error: describeStorageError(error) };
  }
}

export interface RawBackupMutationPlan {
  readonly write: boolean;
  readonly backups: readonly RawBackupV1[];
}

export interface RawBackupMutationResult {
  readonly ok: boolean;
  readonly error: string | null;
  readonly backups: readonly RawBackupV1[];
  readonly changed: boolean;
}

/**
 * Single-read atomic storage mutation: reads RAW_BACKUPS_KEY exactly once,
 * parses valid items + unparsed entries + corrupted raw text together, applies
 * `mutator`, writes once, and quarantines corrupt raw text only after the main
 * write succeeds (rolling the main key back on quarantine failure).
 * If getItem() throws, no write is attempted and stored data stays untouched.
 */
export function mutateRawBackupList(
  storage: StorageLike | null,
  mutator: (items: readonly RawBackupV1[]) => RawBackupMutationPlan,
): RawBackupMutationResult {
  if (!storage) return { ok: false, error: t('backup.unavailable'), backups: [], changed: false };
  let existingText: string | null;
  try {
    existingText = storage.getItem(RAW_BACKUPS_KEY);
  } catch (error) {
    return { ok: false, error: describeStorageError(error), backups: [], changed: false };
  }
  const parsed = parseStoredRawBackupsText(existingText);
  const plan = mutator(parsed.items);
  if (!plan.write) {
    return { ok: true, error: null, backups: plan.backups, changed: false };
  }
  const bounded = pruneRawBackups(plan.backups);
  try {
    storage.setItem(RAW_BACKUPS_KEY, JSON.stringify([...bounded, ...parsed.unparsedEntries]));
  } catch (error) {
    // Main write failed first, so the :corrupt quarantine key is untouched.
    return { ok: false, error: describeStorageError(error), backups: parsed.items, changed: false };
  }
  if (parsed.corruptedRawText !== null) {
    const appended = appendCorruptEntry(storage, parsed.corruptedRawText);
    if (!appended.ok) {
      try {
        storage.setItem(RAW_BACKUPS_KEY, parsed.corruptedRawText);
      } catch {
        // Rollback is best-effort; the main error is reported below.
      }
      return { ok: false, error: appended.error, backups: parsed.items, changed: false };
    }
  }
  return { ok: true, error: null, backups: bounded, changed: true };
}

export function writeRawBackupList(
  backups: readonly RawBackupV1[],
  storage: StorageLike | null = getLocalStorage(),
): ListWriteResult {
  if (!storage) return { ok: false, error: t('backup.unavailable') };
  const result = mutateRawBackupList(storage, () => ({ write: true, backups }));
  return { ok: result.ok, error: result.error };
}

function sameBackupIdentity(a: RawBackupV1, b: RawBackupV1): boolean {
  if (
    a.id !== undefined &&
    b.id !== undefined &&
    a.source === b.source &&
    a.id === b.id
  ) {
    return true;
  }
  return (
    a.source === b.source &&
    a.firmwareRaw === b.firmwareRaw &&
    a.sha256 === b.sha256
  );
}

export interface AddBackupResult {
  readonly backups: readonly RawBackupV1[];
  readonly added: boolean;
  readonly ok: boolean;
  readonly error: string | null;
}

export interface AddBackupOptions {
  /** Current live hardware session original; never evicted by automatic pruning. */
  readonly protectMatch?: RawBackupProtectMatch;
}

function isStorageLike(value: unknown): value is StorageLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as StorageLike).getItem === 'function' &&
    typeof (value as StorageLike).setItem === 'function'
  );
}

/**
 * Adds when source+firmwareRaw+sha256 (or id) is not already present.
 * With storage, the latest stored list is read once and merged atomically.
 */
export function addBackupIfMissing(
  backups: readonly RawBackupV1[],
  candidate: RawBackupV1,
  storageOrOptions?: StorageLike | null | AddBackupOptions,
  explicitOptions?: AddBackupOptions,
): AddBackupResult {
  const argCount = arguments.length;
  let storage: StorageLike | null;
  let options: AddBackupOptions;
  if (argCount >= 3 && isStorageLike(storageOrOptions)) {
    storage = storageOrOptions;
    options = explicitOptions ?? {};
  } else if (argCount >= 3 && storageOrOptions === null) {
    storage = null;
    options = explicitOptions ?? {};
  } else if (argCount >= 3 && storageOrOptions !== undefined) {
    // Third argument supplied as options object (convenience overload).
    storage = getLocalStorage();
    options = storageOrOptions as AddBackupOptions;
  } else {
    storage = getLocalStorage();
    options = explicitOptions ?? {};
  }

  if (storage !== null) {
    let addedLocal = false;
    const result = mutateRawBackupList(storage, (latest) => {
      if (latest.some((item) => sameBackupIdentity(item, candidate))) {
        addedLocal = false;
        return { write: false, backups: latest };
      }
      const merged = pruneRawBackups([...latest, candidate], MAX_RAW_BACKUPS, {
        pinned: candidate,
        ...(options.protectMatch ? { protectMatch: options.protectMatch } : {}),
      });
      if (!merged.includes(candidate)) {
        addedLocal = false;
        return { write: false, backups: latest };
      }
      addedLocal = true;
      return { write: true, backups: merged };
    });
    if (!result.ok) {
      return { backups: result.backups, added: false, ok: false, error: result.error };
    }
    return {
      backups: result.backups,
      added: addedLocal && result.changed,
      ok: true,
      error: null,
    };
  }
  if (argCount >= 3) {
    return { backups, added: false, ok: false, error: t('backup.unavailable') };
  }
  if (backups.some((item) => sameBackupIdentity(item, candidate))) {
    return { backups, added: false, ok: true, error: null };
  }
  const merged = pruneRawBackups([...backups, candidate], MAX_RAW_BACKUPS, {
    pinned: candidate,
    ...(options.protectMatch ? { protectMatch: options.protectMatch } : {}),
  });
  const added = merged.includes(candidate);
  return { backups: merged, added, ok: true, error: null };
}

export function addBackupIfMissingLocked(
  backups: readonly RawBackupV1[],
  candidate: RawBackupV1,
  storageOrOptions?: StorageLike | null | AddBackupOptions,
  explicitOptions?: AddBackupOptions,
): Promise<AddBackupResult> {
  const argCount = arguments.length;
  const run = (): AddBackupResult => {
    if (argCount >= 4) {
      return addBackupIfMissing(
        backups,
        candidate,
        storageOrOptions as StorageLike | null | undefined,
        explicitOptions,
      );
    }
    if (argCount === 3) {
      return addBackupIfMissing(
        backups,
        candidate,
        storageOrOptions as StorageLike | null | AddBackupOptions,
      );
    }
    return addBackupIfMissing(backups, candidate);
  };
  try {
    return withRawBackupStorageLock(run).catch((error: unknown) => ({
      backups,
      added: false,
      ok: false,
      error: describeStorageError(error),
    }));
  } catch (error) {
    return Promise.resolve({
      backups,
      added: false,
      ok: false,
      error: describeStorageError(error),
    });
  }
}

export interface DeleteBackupResult {
  readonly backups: readonly RawBackupV1[];
  readonly ok: boolean;
  readonly error: string | null;
}

export function deleteRawBackup(
  id: string | undefined,
  storage: StorageLike | null = getLocalStorage(),
): DeleteBackupResult {
  if (!storage) return { backups: [], ok: false, error: t('backup.unavailable') };
  const result = mutateRawBackupList(storage, (latest) => {
    if (id === undefined) return { write: false, backups: latest };
    const next = removeBackupById(latest, id);
    if (next.length === latest.length) return { write: false, backups: latest };
    return { write: true, backups: next };
  });
  return { ok: result.ok, error: result.error, backups: result.backups };
}

export function deleteRawBackupLocked(
  id: string | undefined,
  storage: StorageLike | null = getLocalStorage(),
): Promise<DeleteBackupResult> {
  try {
    return withRawBackupStorageLock(() => deleteRawBackup(id, storage)).catch(
      (error: unknown) => ({
        backups: [],
        ok: false,
        error: describeStorageError(error),
      }),
    );
  } catch (error) {
    return Promise.resolve({
      backups: [],
      ok: false,
      error: describeStorageError(error),
    });
  }
}

export function removeBackupById(
  backups: readonly RawBackupV1[],
  id: string | undefined,
): readonly RawBackupV1[] {
  if (id === undefined) return backups;
  return backups.filter((backup) => backup.id !== id);
}

export interface BackupSourceSnapshot {
  readonly source: 'webhid' | 'mock' | 'unknown';
  readonly firmwareRaw: number | null;
  readonly canonicalFrame: Uint8Array | null;
}

export function formatRawFirmwareVersion(firmwareRaw: number): string {
  const major = (firmwareRaw >> 8) & 0xff;
  const minor = firmwareRaw & 0xff;
  return `V${major}.${minor.toString(16).toUpperCase().padStart(2, '0')}`;
}

export function createBackupFromSnapshot(
  snapshot: BackupSourceSnapshot,
  now: number = Date.now(),
): RawBackupV1 | null {
  if (!snapshot.canonicalFrame || snapshot.firmwareRaw === null) return null;
  if (snapshot.source !== 'webhid' && snapshot.source !== 'mock') return null;
  try {
    const draft = createRawBackup(snapshot.canonicalFrame, {
      firmwareRaw: snapshot.firmwareRaw,
      firmwareVersion: formatRawFirmwareVersion(snapshot.firmwareRaw),
      source: snapshot.source,
      createdAt: now,
    });
    return {
      ...draft,
      id: `${snapshot.source}-${snapshot.firmwareRaw.toString(16)}-${draft.sha256.slice(0, 8)}-${now}`,
    };
  } catch {
    return null;
  }
}

function readProfileEntries(storage: StorageLike): unknown[] {
  const text = storage.getItem(PROFILES_KEY);
  if (text === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(t('backup.readProfilesFailed', { error: describeStorageError(error) }));
  }
  if (!Array.isArray(parsed)) throw new Error(t('backup.invalidProfileList'));
  return parsed;
}

// Keep the original entries, including unreadable ones, in their original order.
// The visible index can differ from the index in storage.
function parseProfileEntries(entries: unknown[]) {
  const items: MouseProfileV1[] = [];
  const positions: number[] = [];
  for (const [index, entry] of entries.entries()) {
    try {
      items.push(parseMouseProfile(entry));
      positions.push(index);
    } catch {
      // Leave the entry in storage so a future version can recover it.
    }
  }
  return { items, positions };
}

export function readProfileList(
  storage: StorageLike | null = getLocalStorage(),
): ListReadResult<MouseProfileV1> {
  if (!storage) return { items: [], error: null };
  try {
    const entries = readProfileEntries(storage);
    const { items } = parseProfileEntries(entries);
    const skipped = entries.length - items.length;
    return {
      items,
      error: skipped > 0 ? t('backup.skippedProfiles', { count: skipped }) : null,
    };
  } catch (error) {
    return { items: [], error: describeStorageError(error) };
  }
}

export type ProfileChange =
  | { readonly type: 'append'; readonly profile: MouseProfileV1 }
  | { readonly type: 'delete'; readonly index: number; readonly profile: MouseProfileV1 };

export async function updateProfileListLocked(
  change: ProfileChange,
  storage: StorageLike | null = getLocalStorage(),
): Promise<ListWriteResult> {
  if (!storage) return { ok: false, error: t('backup.unavailable') };
  try {
    return await withStorageLock(PROFILES_KEY, () => {
      const entries = readProfileEntries(storage);
      if (change.type === 'append') {
        entries.push(change.profile);
      } else {
        const { items, positions } = parseProfileEntries(entries);
        const position = positions[change.index];
        if (
          position === undefined ||
          JSON.stringify(items[change.index]) !== JSON.stringify(change.profile)
        ) {
          return { ok: false, error: t('preset.listChanged') };
        }
        entries.splice(position, 1);
      }
      storage.setItem(PROFILES_KEY, JSON.stringify(entries));
      return { ok: true, error: null };
    });
  } catch (error) {
    return { ok: false, error: describeStorageError(error) };
  }
}
