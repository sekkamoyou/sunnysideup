// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { setLocale } from './i18n.js';
import { OP1_8K_V2_FW0111_FIXTURE, createMouseProfile } from 'libyolk';
import type { StorageLike } from './storage.js';
import {
  PROFILES_KEY,
  RAW_BACKUPS_KEY,
  addBackupIfMissing,
  createBackupFromSnapshot,
  readProfileList,
  readRawBackupList,
  removeProfileAt,
  writeProfileList,
  writeRawBackupList,
} from './backup-store.js';
import {
  PENDING_COMMIT_KEYS,
  clearPendingCommit,
  persistPendingCommit,
  readPendingCommit,
} from './pending-commit.js';

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function quotaStorage(): StorageLike {
  const error = new Error('storage full');
  error.name = 'QuotaExceededError';
  return {
    getItem: () => null,
    setItem: () => {
      throw error;
    },
    removeItem: () => {},
  };
}

beforeEach(() => {
  setLocale('ko');
});

afterEach(() => {
  setLocale(null);
});

describe('backup & profile storage', () => {
  it('auto-adds a backup only when source+firmwareRaw+sha256 is missing', () => {
    const backup = createBackupFromSnapshot(
      {
        source: 'mock',
        firmwareRaw: 0x0111,
        canonicalFrame: OP1_8K_V2_FW0111_FIXTURE.configWebHid,
      },
      1700000000000,
    )!;
    expect(backup).not.toBeNull();
    expect(backup.source).toBe('mock');
    expect(backup.firmwareVersion).toBe('V1.11');
    expect(backup.sha256).toBe(OP1_8K_V2_FW0111_FIXTURE.sha256.configWebHid);

    const first = addBackupIfMissing([], backup);
    expect(first.added).toBe(true);
    const second = addBackupIfMissing(first.backups, { ...backup, id: 'another-id' });
    expect(second.added).toBe(false);
    const differentSource = addBackupIfMissing(first.backups, { ...backup, source: 'webhid' });
    expect(differentSource.added).toBe(true);
    expect(differentSource.backups).toHaveLength(2);

    expect(createBackupFromSnapshot({ source: 'unknown', firmwareRaw: 0x0111, canonicalFrame: backup.canonicalHex ? OP1_8K_V2_FW0111_FIXTURE.configWebHid : null })).toBeNull();
  });

  it('round-trips backup lists and reports quota errors without throwing', () => {
    const storage = memoryStorage();
    const backup = createBackupFromSnapshot({
      source: 'mock',
      firmwareRaw: 0x0111,
      canonicalFrame: OP1_8K_V2_FW0111_FIXTURE.configWebHid,
    })!;
    expect(writeRawBackupList([backup], storage)).toEqual({ ok: true, error: null });
    const read = readRawBackupList(storage);
    expect(read.items).toHaveLength(1);
    expect(read.items[0]?.sha256).toBe(backup.sha256);

    const failed = writeRawBackupList([backup], quotaStorage());
    expect(failed.ok).toBe(false);
    expect(failed.error).toContain('저장 공간');
    const readQuota: StorageLike = { ...quotaStorage(), getItem: () => { const error = new Error('denied'); error.name = 'QuotaExceededError'; throw error; } };
    expect(readRawBackupList(readQuota).error).toContain('저장 공간');
  });

  it('skips malformed stored entries and reports an error', () => {
    const storage = memoryStorage({
      [RAW_BACKUPS_KEY]: JSON.stringify([{ schema: 'wrong' }, { nonsense: true }]),
    });
    const read = readRawBackupList(storage);
    expect(read.items).toEqual([]);
    expect(read.error).toContain('건너뛰었습니다');
    expect(readRawBackupList(memoryStorage({ [RAW_BACKUPS_KEY]: '{bad json' })).error).toContain(
      '읽지 못했습니다',
    );
  });

  it('stores and validates profile lists and supports delete', () => {
    const storage = memoryStorage();
    const profile = createMouseProfile(
      '프로필',
      { pollingHz: 4000 },
      '2026-12-18T00:00:00.000Z',
    );
    expect(writeProfileList([profile], storage)).toEqual({ ok: true, error: null });
    const read = readProfileList(storage);
    expect(read.items).toEqual([profile]);
    expect(removeProfileAt(read.items, 0)).toEqual([]);
    expect(writeProfileList([profile], quotaStorage()).ok).toBe(false);

    const corrupted = memoryStorage({
      [PROFILES_KEY]: JSON.stringify([{ schema: 'bad' }, profile]),
    });
    const mixed = readProfileList(corrupted);
    expect(mixed.items).toHaveLength(1);
    expect(mixed.error).toContain('건너뛰었습니다');
  });
});

describe('pending commit persistence', () => {
  const mockRecord = {
    operation: 'apply-config',
    source: 'mock',
    generation: 1,
    startedAt: 1700000000000,
  };
  const webhidRecord = {
    operation: 'apply-config',
    source: 'webhid',
    generation: 1,
    startedAt: 1700000000001,
  };

  it('writes to both localStorage and sessionStorage under the source-specific key and clears both', () => {
    const local = memoryStorage();
    const session = memoryStorage();
    const result = persistPendingCommit(mockRecord, [local, session]);
    expect(result.ok).toBe(true);
    expect(local.data.get(PENDING_COMMIT_KEYS.mock)).toContain('apply-config');
    expect(session.data.get(PENDING_COMMIT_KEYS.mock)).toContain('apply-config');
    expect(local.data.get(PENDING_COMMIT_KEYS.webhid)).toBeUndefined();
    expect(readPendingCommit([local, session])).toEqual(mockRecord);
    clearPendingCommit([local, session]);
    expect(local.data.has(PENDING_COMMIT_KEYS.mock)).toBe(false);
    expect(session.data.has(PENDING_COMMIT_KEYS.mock)).toBe(false);
    expect(readPendingCommit([local, session])).toBeNull();
  });

  it('separates webhid and mock records so clearing one never deletes the other', () => {
    const local = memoryStorage();
    const session = memoryStorage();
    expect(persistPendingCommit(webhidRecord, [local, session]).ok).toBe(true);
    expect(persistPendingCommit(mockRecord, [local, session]).ok).toBe(true);
    expect(local.data.get(PENDING_COMMIT_KEYS.webhid)).toContain('webhid');
    expect(local.data.get(PENDING_COMMIT_KEYS.mock)).toContain('mock');
    clearPendingCommit('mock', [local, session]);
    expect(local.data.has(PENDING_COMMIT_KEYS.mock)).toBe(false);
    expect(session.data.has(PENDING_COMMIT_KEYS.mock)).toBe(false);
    expect(local.data.get(PENDING_COMMIT_KEYS.webhid)).toContain('webhid');
    expect(session.data.get(PENDING_COMMIT_KEYS.webhid)).toContain('webhid');
    expect(readPendingCommit('webhid', [local, session])).toEqual(webhidRecord);
    expect(readPendingCommit('mock', [local, session])).toBeNull();
    clearPendingCommit('webhid', [local, session]);
    expect(readPendingCommit([local, session])).toBeNull();
  });

  it('keeps the surviving copy when one storage fails and reports failure', () => {
    const local = quotaStorage();
    const session = memoryStorage();
    const result = persistPendingCommit(mockRecord, [local, session]);
    expect(result.ok).toBe(false);
    expect(result.failedStores).toBe(1);
    expect(result.error).toBeInstanceOf(Error);
    expect(readPendingCommit([local, session])).toEqual(mockRecord);
  });

  it('returns ok:false when both storages fail or no storage is accessible', () => {
    const bothFail = persistPendingCommit(mockRecord, [quotaStorage(), quotaStorage()]);
    expect(bothFail.ok).toBe(false);
    expect(bothFail.failedStores).toBe(2);
    expect(bothFail.error).toBeInstanceOf(Error);
    const none = persistPendingCommit(mockRecord, []);
    expect(none.ok).toBe(false);
    expect(none.failedStores).toBeGreaterThanOrEqual(1);
    expect(none.error).toBeInstanceOf(Error);
    const unsupportedSource = persistPendingCommit(
      { ...mockRecord, source: 'unknown' },
      [memoryStorage()],
    );
    expect(unsupportedSource.ok).toBe(false);
  });

  it('ignores corrupt pending records', () => {
    const local = memoryStorage({ [PENDING_COMMIT_KEYS.mock]: '{bad' });
    expect(readPendingCommit([local])).toBeNull();
    const wrong = memoryStorage({
      [PENDING_COMMIT_KEYS.mock]: JSON.stringify({ operation: 1 }),
    });
    expect(readPendingCommit([wrong])).toBeNull();
  });
});
