// SPDX-License-Identifier: MPL-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OP1_8K_V2_FW0111_FIXTURE,
  createRawBackup,
  parseMouseProfile,
  type YolkLockManager,
} from 'libyolk';
import { createMockOp1Transport, type MockTransportOptions } from 'libyolk/mock';
import { SunnySessionStore, type SunnyAdapters } from './session-store.js';
import { PENDING_COMMIT_KEYS, persistPendingCommit } from './pending-commit.js';
import type { StorageLike } from './storage.js';

const FAST = {
  deadlineMs: 3000,
  firmwareDelayMs: 0,
  configDelayMs: 0,
  busyRetryDelayMs: 0,
  maxBusyRetries: 16,
  storeSettleDelayMs: 0,
  resetSettleDelayMs: 0,
} as const;

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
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

function harness(options: { mockOptions?: MockTransportOptions; realFactories?: Array<() => ReturnType<typeof createMockOp1Transport>> } = {}) {
  const mockTransports: ReturnType<typeof createMockOp1Transport>[] = [];
  const queue = [...(options.realFactories ?? [])];
  const locks: YolkLockManager = {
    async request(_name, _options, callback) {
      return callback();
    },
  };
  const adapters: SunnyAdapters = {
    isWebHidSupported: () => true,
    getLocks: () => locks,
    createMockTransport: () => {
      const transport = createMockOp1Transport(options.mockOptions);
      mockTransports.push(transport);
      return transport;
    },
    pickRealDevice: async () => {
      const factory = queue.shift();
      if (!factory) return null;
      return { open: async () => factory() };
    },
  };
  return { adapters, mockTransports };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('SunnySideUp Phase 2 store integration', () => {
  it('keeps real WebHID sessions strictly read-only regardless of transport scope', async () => {
    const { adapters } = harness({
      realFactories: [() => createMockOp1Transport({ writeScope: 'factory-reset' })],
    });
    const store = new SunnySessionStore(adapters, { tuning: FAST });
    const snapshot = await store.connectReal();
    expect(snapshot?.source).toBe('webhid');
    expect(snapshot?.writeScope).toBe('read-only');
    expect(snapshot?.capabilities?.writeScope).toBe('read-only');
    expect(snapshot?.capabilities?.writeEnabled).toBe(false);
    expect(snapshot?.capabilities?.factoryResetEnabled).toBe(false);

    const baseFrame = store.getState().session!.mirror!.canonicalFrame;
    await expect(
      store.applyConfig({ pollingHz: 4000 }, { baseFrame }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_WRITE' });
    await expect(store.factoryReset()).rejects.toMatchObject({ code: 'UNSUPPORTED_WRITE' });
  });

  it('supports apply, factory reset, and backup restore on the virtual device', async () => {
    const { adapters } = harness();
    const store = new SunnySessionStore(adapters, { tuning: FAST });
    const connected = await store.startVirtual();
    expect(connected?.capabilities?.writeScope).toBe('factory-reset');
    const original = connected!.mirror!.canonicalFrame.slice();
    const backup = createRawBackup(OP1_8K_V2_FW0111_FIXTURE.configWebHid, {
      firmwareRaw: 0x0111,
      firmwareVersion: 'V1.11',
      source: 'mock',
      createdAt: 1700000000000,
    });

    const applied = await store.applyConfig(
      { pollingHz: 4000, motionSync: true },
      { baseFrame: original },
    );
    expect(applied.outcome).toBe('verified');
    expect(store.getState().session?.mirror?.decoded).toMatchObject({
      pollingHz: 4000,
      motionSync: true,
    });

    const reset = await store.factoryReset();
    expect(reset.outcome).toBe('verified');
    expect(store.getState().session?.mirror?.decoded.pollingHz).toBe(1000);

    const restored = await store.restoreRawBackup(backup);
    expect(restored.outcome).toBe('verified');
    expect(store.getState().session?.mirror?.decoded.pollingHz).toBe(8000);
  });

  it('persists commit-unknown to local+session storage and clears it after refresh', async () => {
    const local = memoryStorage();
    const session = memoryStorage();
    vi.stubGlobal('window', { localStorage: local, sessionStorage: session });
    const { adapters } = harness({ mockOptions: { writeFault: { ack: [0x02] } } });
    const store = new SunnySessionStore(adapters, { tuning: FAST });
    const connected = await store.startVirtual();
    const baseFrame = connected!.mirror!.canonicalFrame.slice();

    await expect(store.applyConfig({ pollingHz: 4000 }, { baseFrame })).rejects.toMatchObject({
      code: 'COMMIT_UNKNOWN',
    });
    expect(store.getState().session?.commitUnknown).toBe(true);
    expect(local.data.get(PENDING_COMMIT_KEYS.mock)).toContain('apply-config');
    expect(session.data.get(PENDING_COMMIT_KEYS.mock)).toContain('apply-config');
    const transport = harnessTrack(store);
    expect(transport).not.toBeNull();

    await store.refresh();
    expect(store.getState().session?.commitUnknown).toBe(false);
    expect(local.data.has(PENDING_COMMIT_KEYS.mock)).toBe(false);
    expect(session.data.has(PENDING_COMMIT_KEYS.mock)).toBe(false);
  });

  it('clears a persisted pending record after reconnecting with a fresh load', async () => {
    const local = memoryStorage();
    const session = memoryStorage();
    vi.stubGlobal('window', { localStorage: local, sessionStorage: session });
    const { adapters } = harness({ mockOptions: { writeFault: { send: { error: 'timeout' } } } });
    const store = new SunnySessionStore(adapters, { tuning: FAST });
    const connected = await store.startVirtual();
    await expect(
      store.applyConfig({ pollingHz: 4000 }, { baseFrame: connected!.mirror!.canonicalFrame.slice() }),
    ).rejects.toMatchObject({ code: 'COMMIT_UNKNOWN' });
    expect(local.data.has(PENDING_COMMIT_KEYS.mock)).toBe(true);
    expect(session.data.has(PENDING_COMMIT_KEYS.mock)).toBe(true);

    // Reconnect creates a fresh mock transport without the fault hook.
    const originalCreate = adapters.createMockTransport;
    adapters.createMockTransport = () => createMockOp1Transport();
    void originalCreate;
    const reconnected = await store.startVirtual();
    expect(reconnected?.status).toBe('ready');
    expect(local.data.has(PENDING_COMMIT_KEYS.mock)).toBe(false);
    expect(session.data.has(PENDING_COMMIT_KEYS.mock)).toBe(false);
  });

  it('keeps a real-hardware pending record when connecting/refreshing the virtual device', async () => {
    const local = memoryStorage();
    const session = memoryStorage();
    vi.stubGlobal('window', { localStorage: local, sessionStorage: session });
    persistPendingCommit(
      {
        operation: 'apply-config',
        source: 'webhid',
        generation: 3,
        startedAt: 1700000000000,
      },
      [local, session],
    );
    const { adapters } = harness();
    const store = new SunnySessionStore(adapters, { tuning: FAST });
    await store.startVirtual();
    expect(local.data.get(PENDING_COMMIT_KEYS.webhid)).toContain('webhid');
    expect(session.data.get(PENDING_COMMIT_KEYS.webhid)).toContain('webhid');
    expect(local.data.has(PENDING_COMMIT_KEYS.mock)).toBe(false);

    await store.refresh();
    expect(local.data.get(PENDING_COMMIT_KEYS.webhid)).toContain('webhid');
    expect(local.data.has(PENDING_COMMIT_KEYS.mock)).toBe(false);
  });

  it('aborts an in-flight apply cleanly when the device session is replaced', async () => {
    let gateActive = false;
    let releaseGate: (() => void) | null = null;
    let markGateReached: (() => void) | null = null;
    const gateReached = new Promise<void>((resolve) => {
      markGateReached = resolve;
    });
    const mockOptions: MockTransportOptions = {
      hooks: {
        beforeReceive: async (reportId) => {
          if (gateActive && reportId === 0xa0) {
            markGateReached?.();
            await new Promise<void>((resolve) => {
              releaseGate = resolve;
            });
          }
        },
      },
    };
    const { adapters } = harness({ mockOptions });
    const store = new SunnySessionStore(adapters, { tuning: FAST });
    const first = await store.startVirtual();
    const oldSession = store.activeSession;
    gateActive = true;
    const applyPromise = store.applyConfig(
      { pollingHz: 4000 },
      { baseFrame: first!.mirror!.canonicalFrame.slice() },
    );
    await gateReached;
    expect(releaseGate).not.toBeNull();

    gateActive = false;
    const second = await store.startVirtual();
    expect(second?.status).toBe('ready');
    expect(store.activeSession).not.toBe(oldSession);
    expect(store.getState().session?.mirror?.decoded.pollingHz).toBe(8000);
    const release = releaseGate as (() => void) | null;
    release?.();
    await expect(applyPromise).rejects.toBeTruthy();
    expect(store.getState().session?.mirror?.decoded.pollingHz).toBe(8000);
    expect(store.getState().phase).toBe('ready');
  });

  it('reports CONFLICT with the fresh mirror and allows overwrite after SHA confirmation', async () => {
    const { adapters, mockTransports } = harness();
    const store = new SunnySessionStore(adapters, { tuning: FAST });
    const connected = await store.startVirtual();
    const baseFrame = connected!.mirror!.canonicalFrame.slice();
    const transport = mockTransports[0]!;
    const deviceFrame = transport.getConfigFrame();
    deviceFrame[21] = 0x02;
    transport.setFrames({ configFrame: deviceFrame });

    await expect(store.applyConfig({ pollingHz: 2000 }, { baseFrame })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(store.getState().session?.mirror?.decoded.pollingHz).toBe(4000);

    const freshSha = createRawBackup(deviceFrame, {
      firmwareRaw: 0x0111,
      firmwareVersion: 'V1.11',
    }).sha256;
    const result = await store.applyConfig(
      { pollingHz: 2000 },
      { baseFrame, conflictPolicy: 'overwrite', expectedFreshSha256: freshSha },
    );
    expect(result.outcome).toBe('verified');
    expect(store.getState().session?.mirror?.decoded.pollingHz).toBe(2000);
  });

  it('validates imported profile JSON strictly', () => {
    expect(() => parseMouseProfile('{not json')).toThrowError(/JSON/);
    expect(() =>
      parseMouseProfile({
        schema: 'libyolk.profile.v1',
        name: 'bad',
        createdAt: '2026-12-18T00:00:00.000Z',
        patch: { buttons: { 0: { action: { type: 'raw', raw: [0, 1, 0, 0, 0, 0] } } } },
      }),
    ).toThrowError(/Raw button actions/);
    expect(() =>
      parseMouseProfile({
        schema: 'libyolk.profile.v1',
        name: 'bad-glass',
        createdAt: '2026-12-18T00:00:00.000Z',
        patch: { glassMode: true, lodIndex: 4 },
      }),
    ).toThrowError(/LOD/);
  });
});

function harnessTrack(store: SunnySessionStore): unknown {
  return store.activeTransport;
}
