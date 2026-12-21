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
    return '브라우저 저장 공간이 가득 찼어요. 오래된 항목을 지운 뒤 다시 저장해 주세요.';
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
    if (!Array.isArray(parsed)) return { items: [], error: '백업 목록 형식이 올바르지 않아요.' };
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
      error: skipped > 0 ? `읽지 못한 백업 ${skipped}개는 목록에서 건너뛰었어요.` : null,
    };
  } catch (error) {
    return { items: [], error: `백업 목록을 읽지 못했어요: ${describeStorageError(error)}` };
  }
}

export function writeRawBackupList(
  backups: readonly RawBackupV1[],
  storage: StorageLike | null = getLocalStorage(),
): ListWriteResult {
  if (!storage) return { ok: false, error: '브라우저 저장소를 사용할 수 없어요.' };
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
    if (!Array.isArray(parsed)) return { items: [], error: '프로필 목록 형식이 올바르지 않아요.' };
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
      error: skipped > 0 ? `읽지 못한 프로필 ${skipped}개는 목록에서 건너뛰었어요.` : null,
    };
  } catch (error) {
    return { items: [], error: `프로필 목록을 읽지 못했어요: ${describeStorageError(error)}` };
  }
}

export function writeProfileList(
  profiles: readonly MouseProfileV1[],
  storage: StorageLike | null = getLocalStorage(),
): ListWriteResult {
  if (!storage) return { ok: false, error: '브라우저 저장소를 사용할 수 없어요.' };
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
