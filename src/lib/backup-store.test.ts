// SPDX-License-Identifier: MPL-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from './i18n.js';
import { OP1_8K_V2_FW0111_FIXTURE, createMouseProfile, type RawBackupV1 } from 'libyolk';
import type { StorageLike } from './storage.js';
import {
  MAX_RAW_BACKUPS,
  PROFILES_KEY,
  RAW_BACKUPS_CORRUPT_KEY,
  RAW_BACKUPS_KEY,
  RAW_BACKUPS_LOCK_NAME,
  addBackupIfMissing,
  addBackupIfMissingLocked,
  createBackupFromSnapshot,
  deleteRawBackup,
  deleteRawBackupLocked,
  pruneRawBackups,
  readProfileList,
  readRawBackupList,
  removeBackupById,
  updateProfileListLocked,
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
  vi.unstubAllGlobals();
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

  it('preserves unparsed backup entries and quarantines corrupt raw storage before overwriting', () => {
    const good = createBackupFromSnapshot(
      {
        source: 'webhid',
        firmwareRaw: 0x0111,
        canonicalFrame: OP1_8K_V2_FW0111_FIXTURE.configWebHid,
      },
      1700000000000,
    )!;
    const unparsed = [{ schema: 'wrong' }, 'truncated'];
    const storage = memoryStorage({
      [RAW_BACKUPS_KEY]: JSON.stringify([good, ...unparsed]),
    });
    const read = readRawBackupList(storage);
    expect(read.items).toHaveLength(1);
    expect(read.unparsedEntries).toEqual(unparsed);
    expect(read.corruptedRawText).toBeNull();

    const newer = { ...good, id: 'new-webhid', createdAt: 1700000001000 };
    expect(writeRawBackupList([good, newer], storage)).toEqual({ ok: true, error: null });
    const stored = JSON.parse(storage.data.get(RAW_BACKUPS_KEY) ?? '[]') as unknown[];
    expect(stored).toHaveLength(4);
    expect(stored.slice(0, 2)).toMatchObject([{ id: good.id }, { id: 'new-webhid' }]);
    expect(stored.slice(2)).toEqual(unparsed);

    const brokenText = '[{"schema":"libyolk.raw-backup.v1"';
    const broken = memoryStorage({ [RAW_BACKUPS_KEY]: brokenText });
    const brokenRead = readRawBackupList(broken);
    expect(brokenRead.items).toEqual([]);
    expect(brokenRead.corruptedRawText).toBe(brokenText);
    expect(writeRawBackupList([newer], broken)).toEqual({ ok: true, error: null });
    const brokenQuarantine = JSON.parse(broken.data.get(RAW_BACKUPS_CORRUPT_KEY) ?? '[]') as Array<{
      timestamp?: number;
      raw?: string;
    }>;
    expect(brokenQuarantine).toHaveLength(1);
    expect(brokenQuarantine[0]?.raw).toBe(brokenText);
    expect(typeof brokenQuarantine[0]?.timestamp).toBe('number');
    expect(JSON.parse(broken.data.get(RAW_BACKUPS_KEY) ?? '[]')).toEqual([newer]);

    const nonArrayText = JSON.stringify({ unexpected: true });
    const nonArray = memoryStorage({ [RAW_BACKUPS_KEY]: nonArrayText });
    const nonArrayRead = readRawBackupList(nonArray);
    expect(nonArrayRead.corruptedRawText).toBe(nonArrayText);
    expect(writeRawBackupList([newer], nonArray).ok).toBe(true);
    const nonArrayQuarantine = JSON.parse(
      nonArray.data.get(RAW_BACKUPS_CORRUPT_KEY) ?? '[]',
    ) as Array<{ raw?: string }>;
    expect(nonArrayQuarantine[0]?.raw).toBe(nonArrayText);
  });

  it('appends corrupt quarantine entries, keeps legacy values, and leaves quarantine untouched on main quota failure', () => {
    const backup = createBackupFromSnapshot(
      {
        source: 'webhid',
        firmwareRaw: 0x0111,
        canonicalFrame: OP1_8K_V2_FW0111_FIXTURE.configWebHid,
      },
      1700000000000,
    )!;
    const legacyObject = { old: true };
    const storage = memoryStorage({
      [RAW_BACKUPS_KEY]: '{bad-first',
      [RAW_BACKUPS_CORRUPT_KEY]: JSON.stringify(legacyObject),
    });
    expect(writeRawBackupList([backup], storage).ok).toBe(true);
    let quarantine = JSON.parse(storage.data.get(RAW_BACKUPS_CORRUPT_KEY) ?? '[]') as unknown[];
    expect(quarantine).toHaveLength(2);
    expect(quarantine[0]).toEqual(legacyObject);
    expect((quarantine[1] as { raw?: string }).raw).toBe('{bad-first');

    storage.setItem(RAW_BACKUPS_KEY, 'not-json-second');
    expect(writeRawBackupList([backup], storage).ok).toBe(true);
    quarantine = JSON.parse(storage.data.get(RAW_BACKUPS_CORRUPT_KEY) ?? '[]') as unknown[];
    expect(quarantine).toHaveLength(3);
    expect((quarantine[2] as { raw?: string }).raw).toBe('not-json-second');

    let failMain = true;
    const quotaStorageWithCorrupt: StorageLike & { data: Map<string, string> } = {
      data: new Map<string, string>([
        [RAW_BACKUPS_KEY, '{corrupt-main'],
        [RAW_BACKUPS_CORRUPT_KEY, JSON.stringify([{ timestamp: 1, raw: 'existing' }])],
      ]),
      getItem(key) {
        return this.data.get(key) ?? null;
      },
      setItem(key, value) {
        if (key === RAW_BACKUPS_KEY && failMain) {
          const error = new Error('quota');
          error.name = 'QuotaExceededError';
          throw error;
        }
        this.data.set(key, value);
      },
      removeItem(key) {
        this.data.delete(key);
      },
    };
    const beforeCorrupt = quotaStorageWithCorrupt.data.get(RAW_BACKUPS_CORRUPT_KEY);
    expect(writeRawBackupList([backup], quotaStorageWithCorrupt).ok).toBe(false);
    expect(quotaStorageWithCorrupt.data.get(RAW_BACKUPS_CORRUPT_KEY)).toBe(beforeCorrupt);
    failMain = false;
  });

  it('merges additions and deletions against the latest stored list from other tabs', () => {
    const storage = memoryStorage();
    const baseFrame = OP1_8K_V2_FW0111_FIXTURE.configWebHid;
    const make = (frameByte: number, createdAt: number): RawBackupV1 => {
      const frame = baseFrame.slice();
      frame[200] = frameByte;
      return {
        ...createBackupFromSnapshot(
          { source: 'webhid', firmwareRaw: 0x0111, canonicalFrame: frame },
          createdAt,
        )!,
        id: `webhid-${frameByte}-${createdAt}`,
      };
    };
    const tabB = make(1, 100);
    const tabA = make(2, 200);
    writeRawBackupList([tabB], storage);
    const added = addBackupIfMissing([], tabA, storage);
    expect(added.ok).toBe(true);
    expect(added.added).toBe(true);
    expect(added.backups.map((item) => item.id)).toEqual([tabB.id, tabA.id]);
    const storedAfterAdd = JSON.parse(storage.data.get(RAW_BACKUPS_KEY) ?? '[]') as RawBackupV1[];
    expect(storedAfterAdd.map((item) => item.id)).toEqual([tabB.id, tabA.id]);

    const duplicate = addBackupIfMissing([], tabB, storage);
    expect(duplicate.added).toBe(false);
    expect(duplicate.backups.map((item) => item.id)).toEqual([tabB.id, tabA.id]);

    const deleted = deleteRawBackup(tabB.id, storage);
    expect(deleted.ok).toBe(true);
    expect(deleted.backups.map((item) => item.id)).toEqual([tabA.id]);
    const storedAfterDelete = JSON.parse(
      storage.data.get(RAW_BACKUPS_KEY) ?? '[]',
    ) as RawBackupV1[];
    expect(storedAfterDelete.map((item) => item.id)).toEqual([tabA.id]);
  });

  it('strictly enforces MAX_RAW_BACKUPS even when every group is protected and keeps the new candidate', () => {
    const frame = OP1_8K_V2_FW0111_FIXTURE.configWebHid;
    const makeGroup = (firmwareRaw: number, createdAt: number): RawBackupV1 =>
      ({
        ...createBackupFromSnapshot({ source: 'webhid', firmwareRaw, canonicalFrame: frame }, createdAt)!,
        id: `webhid-${firmwareRaw}-${createdAt}`,
      });
    const twentyGroups: RawBackupV1[] = [];
    for (let index = 0; index < 21; index += 1) {
      twentyGroups.push(makeGroup(0x0200 + index, 1000 + index));
    }
    const pruned = pruneRawBackups(twentyGroups, MAX_RAW_BACKUPS);
    expect(pruned).toHaveLength(MAX_RAW_BACKUPS);
    expect(pruned[0]?.firmwareRaw).toBe(0x0201);

    const existing = twentyGroups.slice(0, 20);
    const candidate = makeGroup(0x0300, 1);
    const added = addBackupIfMissing(existing, candidate);
    expect(added.added).toBe(true);
    expect(added.backups).toHaveLength(MAX_RAW_BACKUPS);
    expect(added.backups).toContain(candidate);
    expect(added.backups.some((item) => item.firmwareRaw === 0x0200)).toBe(false);
  });

  it('caps additions at MAX_RAW_BACKUPS while keeping each group oldest original', () => {
    const made = (source: 'webhid' | 'mock', index: number): RawBackupV1 => {
      const frame = OP1_8K_V2_FW0111_FIXTURE.configWebHid.slice();
      frame[200] = index;
      return {
        ...createBackupFromSnapshot(
          { source, firmwareRaw: 0x0111, canonicalFrame: frame },
          index,
        )!,
        id: `${source}-${index}`,
        createdAt: index,
      };
    };
    let list: readonly RawBackupV1[] = [];
    for (let index = 0; index < 12; index += 1) {
      list = addBackupIfMissing(list, made('mock', index)).backups;
    }
    for (let index = 12; index < 25; index += 1) {
      list = addBackupIfMissing(list, made('webhid', index)).backups;
    }
    expect(list).toHaveLength(MAX_RAW_BACKUPS);
    expect(list.some((item) => item.source === 'mock' && item.createdAt === 0)).toBe(true);
    expect(list.some((item) => item.source === 'webhid' && item.createdAt === 12)).toBe(true);
    expect(list.some((item) => item.source === 'mock' && item.createdAt === 1)).toBe(false);
    const removable = list.filter(
      (item) =>
        !(item.source === 'mock' && item.createdAt === 0) &&
        !(item.source === 'webhid' && item.createdAt === 12),
    );
    expect(removable).toHaveLength(MAX_RAW_BACKUPS - 2);
    expect(removeBackupById(list, 'webhid-12')).toHaveLength(MAX_RAW_BACKUPS - 1);
    expect(removeBackupById(list, undefined)).toBe(list);
  });

  it('reports readFailed only for getItem exceptions and never writes over an unreadable list', () => {
    const throwingRead: StorageLike & { setCalls: number } = {
      setCalls: 0,
      getItem: () => {
        const error = new Error('denied');
        error.name = 'SecurityError';
        throw error;
      },
      setItem: () => {
        throw new Error('must not write');
      },
      removeItem: () => {},
    };
    expect(readRawBackupList(throwingRead).readFailed).toBe(true);
    const normal = memoryStorage({ [RAW_BACKUPS_KEY]: '{bad json' });
    const badRead = readRawBackupList(normal);
    expect(badRead.readFailed).toBe(false);
    expect(badRead.corruptedRawText).toBe('{bad json');

    const backup = createBackupFromSnapshot(
      {
        source: 'webhid',
        firmwareRaw: 0x0111,
        canonicalFrame: OP1_8K_V2_FW0111_FIXTURE.configWebHid,
      },
      1700000000000,
    )!;
    let setCalls = 0;
    const failingStorage: StorageLike = {
      getItem: () => {
        const error = new Error('denied');
        error.name = 'SecurityError';
        throw error;
      },
      setItem: () => {
        setCalls += 1;
      },
      removeItem: () => {},
    };
    const addResult = addBackupIfMissing([], backup, failingStorage);
    expect(addResult.ok).toBe(false);
    expect(addResult.added).toBe(false);
    const deleteResult = deleteRawBackup(backup.id, failingStorage);
    expect(deleteResult.ok).toBe(false);
    expect(setCalls).toBe(0);
  });

  it('reads storage exactly once per add/delete mutation (no double-read gap)', () => {
    const baseFrame = OP1_8K_V2_FW0111_FIXTURE.configWebHid;
    const make = (byte: number, createdAt: number): RawBackupV1 => {
      const frame = baseFrame.slice();
      frame[200] = byte;
      return {
        ...createBackupFromSnapshot(
          { source: 'webhid', firmwareRaw: 0x0111, canonicalFrame: frame },
          createdAt,
        )!,
        id: `id-${byte}-${createdAt}`,
      };
    };
    const existing = make(1, 100);
    const addition = make(2, 200);
    let data: string | null = JSON.stringify([existing]);
    let getCalls = 0;
    let setCalls = 0;
    const storage: StorageLike = {
      getItem(key) {
        if (key !== RAW_BACKUPS_KEY) return null;
        getCalls += 1;
        return data;
      },
      setItem(key, value) {
        if (key !== RAW_BACKUPS_KEY) return;
        setCalls += 1;
        data = value;
      },
      removeItem(key) {
        if (key === RAW_BACKUPS_KEY) data = null;
      },
    };
    const added = addBackupIfMissing([], addition, storage);
    expect(added.ok).toBe(true);
    expect(added.added).toBe(true);
    expect(getCalls).toBe(1);
    expect(setCalls).toBe(1);
    expect((JSON.parse(data ?? '[]') as RawBackupV1[]).map((item) => item.id)).toEqual([
      existing.id,
      addition.id,
    ]);

    getCalls = 0;
    setCalls = 0;
    const deleted = deleteRawBackup(existing.id, storage);
    expect(deleted.ok).toBe(true);
    expect(getCalls).toBe(1);
    expect(setCalls).toBe(1);
    expect((JSON.parse(data ?? '[]') as RawBackupV1[]).map((item) => item.id)).toEqual([
      addition.id,
    ]);
  });

  it('protects the active session original (protectMatch) from automatic pruning', () => {
    const baseFrame = OP1_8K_V2_FW0111_FIXTURE.configWebHid;
    const make = (byte: number, createdAt: number): RawBackupV1 => {
      const frame = baseFrame.slice();
      frame[200] = byte;
      return {
        ...createBackupFromSnapshot(
          { source: 'webhid', firmwareRaw: 0x0111, canonicalFrame: frame },
          createdAt,
        )!,
        id: `protect-${byte}-${createdAt}`,
      };
    };
    const groupOldest = make(1, 1000);
    const activeOriginal = make(2, 1500);
    const fillers: RawBackupV1[] = [];
    for (let index = 0; index < 18; index += 1) {
      fillers.push(make(3 + index, 2000 + index));
    }
    const twenty = [groupOldest, activeOriginal, ...fillers];
    expect(twenty).toHaveLength(20);
    const candidate = make(99, 9999);
    const map = new Map<string, string>([[RAW_BACKUPS_KEY, JSON.stringify(twenty)]]);
    const storage: StorageLike = {
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => {
        map.set(key, value);
      },
      removeItem: (key) => {
        map.delete(key);
      },
    };
    const added = addBackupIfMissing([], candidate, storage, {
      protectMatch: {
        source: 'webhid',
        firmwareRaw: activeOriginal.firmwareRaw,
        sha256: activeOriginal.sha256,
      },
    });
    expect(added.ok).toBe(true);
    expect(added.added).toBe(true);
    expect(added.backups).toHaveLength(20);
    expect(added.backups.some((item) => item.sha256 === activeOriginal.sha256)).toBe(true);
    expect(added.backups.some((item) => item.sha256 === candidate.sha256)).toBe(true);
    expect(added.backups.some((item) => item.sha256 === fillers[0]?.sha256)).toBe(false);
  });

  it('serializes concurrent multi-tab adds and delete+add through the shared Web Lock', async () => {
    const locksLog: string[] = [];
    let tail: Promise<void> = Promise.resolve();
    const fakeLocks = {
      request<T>(
        name: string,
        _options: { readonly mode: 'exclusive' },
        callback: () => T | Promise<T>,
      ): Promise<T> {
        locksLog.push(name);
        let release!: () => void;
        const previous = tail;
        tail = new Promise<void>((resolve) => {
          release = resolve;
        });
        return previous.then(async () => {
          try {
            return await callback();
          } finally {
            release();
          }
        });
      },
    };
    vi.stubGlobal('navigator', { locks: fakeLocks });
    const baseFrame = OP1_8K_V2_FW0111_FIXTURE.configWebHid;
    const make = (byte: number, createdAt: number): RawBackupV1 => {
      const frame = baseFrame.slice();
      frame[200] = byte;
      return {
        ...createBackupFromSnapshot(
          { source: 'webhid', firmwareRaw: 0x0111, canonicalFrame: frame },
          createdAt,
        )!,
        id: `locked-${byte}-${createdAt}`,
      };
    };
    const b1 = make(1, 100);
    const b2 = make(2, 200);
    const b3 = make(3, 300);
    const storage = memoryStorage({ [RAW_BACKUPS_KEY]: JSON.stringify([b1]) });
    const [add2, add3] = await Promise.all([
      addBackupIfMissingLocked([], b2, storage),
      addBackupIfMissingLocked([], b3, storage),
    ]);
    expect(add2.ok).toBe(true);
    expect(add3.ok).toBe(true);
    expect(locksLog).toEqual([RAW_BACKUPS_LOCK_NAME, RAW_BACKUPS_LOCK_NAME]);
    const storedAfterAdds = JSON.parse(storage.data.get(RAW_BACKUPS_KEY) ?? '[]') as RawBackupV1[];
    expect(storedAfterAdds.map((item) => item.id).sort()).toEqual(
      [b1.id, b2.id, b3.id].sort(),
    );

    const deleteStorage = memoryStorage({ [RAW_BACKUPS_KEY]: JSON.stringify([b1, b2]) });
    locksLog.length = 0;
    const [deleted, added] = await Promise.all([
      deleteRawBackupLocked(b1.id, deleteStorage),
      addBackupIfMissingLocked([], b3, deleteStorage),
    ]);
    expect(deleted.ok).toBe(true);
    expect(added.ok).toBe(true);
    const storedAfterFlip = JSON.parse(
      deleteStorage.data.get(RAW_BACKUPS_KEY) ?? '[]',
    ) as RawBackupV1[];
    expect(storedAfterFlip.map((item) => item.id).sort()).toEqual([b2.id, b3.id].sort());
  });

  it('returns ok:false without unlocked fallback when Web Lock request throws or rejects', async () => {
    const baseFrame = OP1_8K_V2_FW0111_FIXTURE.configWebHid;
    const make = (byte: number, createdAt: number): RawBackupV1 => {
      const frame = baseFrame.slice();
      frame[200] = byte;
      return {
        ...createBackupFromSnapshot(
          { source: 'webhid', firmwareRaw: 0x0111, canonicalFrame: frame },
          createdAt,
        )!,
        id: `lock-fail-${byte}`,
      };
    };
    const existing = make(1, 100);
    const candidate = make(2, 200);
    for (const mode of ['sync', 'async'] as const) {
      vi.unstubAllGlobals();
      const lockError = new Error(
        mode === 'sync' ? 'synchronous lock failure' : 'SecurityError lock denied',
      );
      if (mode === 'async') lockError.name = 'SecurityError';
      vi.stubGlobal('navigator', {
        locks: {
          request() {
            if (mode === 'sync') throw lockError;
            return Promise.reject(lockError);
          },
        },
      });
      const originalText = JSON.stringify([existing]);
      const data = new Map<string, string>([[RAW_BACKUPS_KEY, originalText]]);
      let getCalls = 0;
      let setCalls = 0;
      const storage: StorageLike = {
        getItem(key) {
          getCalls += 1;
          return data.get(key) ?? null;
        },
        setItem(key, value) {
          setCalls += 1;
          data.set(key, value);
        },
        removeItem(key) {
          data.delete(key);
        },
      };
      const addResult = await addBackupIfMissingLocked([], candidate, storage);
      expect(addResult.ok).toBe(false);
      expect(addResult.added).toBe(false);
      expect(addResult.error).toContain(lockError.message);
      expect(getCalls).toBe(0);
      expect(setCalls).toBe(0);
      expect(data.get(RAW_BACKUPS_KEY)).toBe(originalText);

      const deleteResult = await deleteRawBackupLocked(existing.id, storage);
      expect(deleteResult.ok).toBe(false);
      expect(deleteResult.error).toContain(lockError.message);
      expect(getCalls).toBe(0);
      expect(setCalls).toBe(0);
      expect(data.get(RAW_BACKUPS_KEY)).toBe(originalText);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });

  it('stores and validates profile lists and supports delete', async () => {
    const storage = memoryStorage();
    const profile = createMouseProfile(
      '프로필',
      { pollingHz: 4000 },
      '2026-12-18T00:00:00.000Z',
    );
    const append = { type: 'append', profile } as const;
    const remove = { type: 'delete', index: 0, profile } as const;
    expect(await updateProfileListLocked(append, storage)).toEqual({ ok: true, error: null });
    const read = readProfileList(storage);
    expect(read.items).toEqual([profile]);
    expect((await updateProfileListLocked(remove, storage)).ok).toBe(true);
    expect(readProfileList(storage).items).toEqual([]);
    expect((await updateProfileListLocked(append, quotaStorage())).ok).toBe(false);

    const corrupted = memoryStorage({
      [PROFILES_KEY]: JSON.stringify([{ schema: 'bad' }, profile]),
    });
    const mixed = readProfileList(corrupted);
    expect(mixed.items).toHaveLength(1);
    expect(mixed.error).toContain('건너뛰었습니다');
    expect((await updateProfileListLocked(remove, corrupted)).ok).toBe(true);
    expect(JSON.parse(corrupted.getItem(PROFILES_KEY)!)).toEqual([{ schema: 'bad' }]);
  });

  it('reads the latest list inside the preset lock and checks the entire deletion target', async () => {
    const first = createMouseProfile('A', { pollingHz: 4000 });
    const second = createMouseProfile('B', { pollingHz: 8000 });
    const storage = memoryStorage();
    const request = vi.fn(async (name: string, options: { mode: string }, run: () => unknown) => {
      expect(name).toBe(PROFILES_KEY);
      expect(options.mode).toBe('exclusive');
      await Promise.resolve();
      return run();
    });
    vi.stubGlobal('navigator', { locks: { request } });
    const appending = updateProfileListLocked({ type: 'append', profile: second }, storage);
    storage.setItem(PROFILES_KEY, JSON.stringify([first]));
    expect((await appending).ok).toBe(true);
    expect(readProfileList(storage).items).toEqual([first, second]);
    const replacement = { ...first, patch: { pollingHz: 1000 } };
    const deleting = updateProfileListLocked({ type: 'delete', index: 0, profile: first }, storage);
    storage.setItem(PROFILES_KEY, JSON.stringify([replacement, second]));
    expect((await deleting).ok).toBe(false);
    expect(readProfileList(storage).items).toEqual([replacement, second]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('never replaces an unreadable preset list or falls back after lock failure', async () => {
    const profile = createMouseProfile('A', { pollingHz: 4000 });
    const change = { type: 'append', profile } as const;
    for (const text of ['', '{bad', '{}', 'null']) {
      const storage = memoryStorage({ [PROFILES_KEY]: text });
      expect((await updateProfileListLocked(change, storage)).ok).toBe(false);
      expect(storage.getItem(PROFILES_KEY)).toBe(text);
    }
    const storage = memoryStorage();
    const write = vi.spyOn(storage, 'setItem');
    const read = vi.spyOn(storage, 'getItem').mockImplementationOnce(() => { throw new Error('read failed'); });
    expect(await updateProfileListLocked(change, storage)).toEqual({ ok: false, error: 'read failed' });
    vi.stubGlobal('navigator', { locks: { request: () => Promise.reject(new Error('denied')) } });
    expect(await updateProfileListLocked(change, storage)).toEqual({ ok: false, error: 'denied' });
    expect(read).toHaveBeenCalledTimes(1);
    expect(write).not.toHaveBeenCalled();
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
