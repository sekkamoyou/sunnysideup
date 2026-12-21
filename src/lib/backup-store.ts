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
export const PROFILES_KEY = 'sunnysideup:profiles';

export interface ListReadResult<T> {
  readonly items: readonly T[];
  readonly error: string | null;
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

export function readRawBackupList(
  storage: StorageLike | null = getLocalStorage(),
): ListReadResult<RawBackupV1> {
  if (!storage) return { items: [], error: null };
  let text: string | null;
  try {
    text = storage.getItem(RAW_BACKUPS_KEY);
  } catch (error) {
    return { items: [], error: describeStorageError(error) };
  }
  if (!text) return { items: [], error: null };
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) return { items: [], error: t('backup.invalidBackupList') };
    const items: RawBackupV1[] = [];
    let skipped = 0;
    for (const entry of parsed) {
      try {
        items.push(parseRawBackup(entry).backup);
      } catch {
        skipped += 1;
      }
    }
    return {
      items,
      error: skipped > 0 ? t('backup.skippedBackups', { count: skipped }) : null,
    };
  } catch (error) {
    return { items: [], error: t('backup.readBackupsFailed', { error: describeStorageError(error) }) };
  }
}

export function writeRawBackupList(
  backups: readonly RawBackupV1[],
  storage: StorageLike | null = getLocalStorage(),
): ListWriteResult {
  if (!storage) return { ok: false, error: t('backup.unavailable') };
  try {
    storage.setItem(RAW_BACKUPS_KEY, JSON.stringify(backups));
    return { ok: true, error: null };
  } catch (error) {
    return { ok: false, error: describeStorageError(error) };
  }
}

/** Adds when source+firmwareRaw+sha256 is not already present (model has no serial). */
export function addBackupIfMissing(
  backups: readonly RawBackupV1[],
  candidate: RawBackupV1,
): { readonly backups: readonly RawBackupV1[]; readonly added: boolean } {
  const exists = backups.some(
    (item) =>
      item.source === candidate.source &&
      item.firmwareRaw === candidate.firmwareRaw &&
      item.sha256 === candidate.sha256,
  );
  if (exists) return { backups, added: false };
  return { backups: [...backups, candidate], added: true };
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

export function readProfileList(
  storage: StorageLike | null = getLocalStorage(),
): ListReadResult<MouseProfileV1> {
  if (!storage) return { items: [], error: null };
  let text: string | null;
  try {
    text = storage.getItem(PROFILES_KEY);
  } catch (error) {
    return { items: [], error: describeStorageError(error) };
  }
  if (!text) return { items: [], error: null };
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) return { items: [], error: t('backup.invalidProfileList') };
    const items: MouseProfileV1[] = [];
    let skipped = 0;
    for (const entry of parsed) {
      try {
        items.push(parseMouseProfile(entry));
      } catch {
        skipped += 1;
      }
    }
    return {
      items,
      error: skipped > 0 ? t('backup.skippedProfiles', { count: skipped }) : null,
    };
  } catch (error) {
    return { items: [], error: t('backup.readProfilesFailed', { error: describeStorageError(error) }) };
  }
}

export function writeProfileList(
  profiles: readonly MouseProfileV1[],
  storage: StorageLike | null = getLocalStorage(),
): ListWriteResult {
  if (!storage) return { ok: false, error: t('backup.unavailable') };
  try {
    storage.setItem(PROFILES_KEY, JSON.stringify(profiles));
    return { ok: true, error: null };
  } catch (error) {
    return { ok: false, error: describeStorageError(error) };
  }
}

export function removeProfileAt(
  profiles: readonly MouseProfileV1[],
  index: number,
): readonly MouseProfileV1[] {
  return profiles.filter((_, i) => i !== index);
}
