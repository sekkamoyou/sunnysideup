// SPDX-License-Identifier: MPL-2.0
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { setLocale } from './i18n.js';
import {
  DEFAULT_CONFIG_DELAY_MS,
  DEFAULT_FIRMWARE_DELAY_MS,
  OP1_8K_V2_FW0111_FIXTURE,
  YolkError,
  type HidTransport,
  type YolkLockManager,
} from 'libyolk';
import { MockTransport, createMockOp1Transport, type MockTransportOptions } from 'libyolk/mock';
import { WebHidTransport, type WebHidDeviceLike } from 'libyolk/webhid';
import {
  SunnySessionStore,
  isLiveInputUpdate,
  type SunnyAdapters,
  type SunnyRealDeviceHandle,
  type SunnyStoreState,
} from './session-store.js';

function createSharedHidDevice(): {
  device: WebHidDeviceLike;
  state: { opened: boolean; openCalls: number; closeCalls: number };
} {
  const state = { opened: false, openCalls: 0, closeCalls: 0 };
  let lastCommand: 'fw' | 'config' | 'write' | null = null;
  const device = {
    vendorId: 0x3367,
    productId: 0x1978,
    productName: 'Endgame Gear OP1 8K v2',
    collections: [
      {
        usagePage: 0xff01,
        usage: 0x0002,
        featureReports: [
          {
            reportId: 0xa0,
            items: [{ reportSize: 8, reportCount: 1040, isConstant: true }],
          },
          { reportId: 0xa1 },
        ],
      },
    ],
    get opened(): boolean {
      return state.opened;
    },
    async open(): Promise<void> {
      state.openCalls += 1;
      state.opened = true;
    },
    async close(): Promise<void> {
      state.closeCalls += 1;
      state.opened = false;
    },
    async sendFeatureReport(reportId: number, data: Uint8Array): Promise<void> {
      if (!state.opened) throw Object.assign(new Error('closed'), { name: 'InvalidStateError' });
      if (reportId !== 0xa1) throw Object.assign(new Error('bad report'), { name: 'NotSupportedError' });
      if (data[0] === 0x02) lastCommand = 'fw';
      else if (data[0] === 0x12) lastCommand = 'config';
      else if (data[0] === 0x13) lastCommand = 'write';
    },
    async receiveFeatureReport(reportId: number): Promise<DataView> {
      if (!state.opened) throw Object.assign(new Error('closed'), { name: 'InvalidStateError' });
      if (lastCommand === 'write' && reportId === 0xa1) {
        const ack = new Uint8Array(64);
        ack[0] = 0xa1;
        ack[1] = 0x01;
        lastCommand = null;
        return new DataView(ack.buffer);
      }
      if (lastCommand === 'fw' && reportId === 0xa1) {
        const bytes = OP1_8K_V2_FW0111_FIXTURE.firmwareWebHid.slice();
        return new DataView(bytes.buffer);
      }
      if (lastCommand === 'config' && reportId === 0xa0) {
        const bytes = OP1_8K_V2_FW0111_FIXTURE.configWebHid.slice();
        return new DataView(bytes.buffer);
      }
      throw Object.assign(new Error('unexpected report'), { name: 'NotSupportedError' });
    },
    addEventListener(): void {},
    removeEventListener(): void {},
  };
  return { device: device as unknown as WebHidDeviceLike, state };
}

const FAST = {
  deadlineMs: 3000,
  firmwareDelayMs: 0,
  configDelayMs: 0,
  busyRetryDelayMs: 0,
  maxBusyRetries: 16,
} as const;

function createFakeLocks(): { locks: YolkLockManager; calls: string[] } {
  const calls: string[] = [];
  const locks: YolkLockManager = {
    async request(name, _options, callback) {
      calls.push(name);
      return callback();
    },
  };
  return { locks, calls };
}

interface AdapterHarness {
  readonly adapters: SunnyAdapters;
  readonly mockTransports: MockTransport[];
  readonly lockCalls: string[];
}

function createHarness(options: {
  supported?: boolean;
  real?: Array<HidTransport | null | Error>;
  locks?: YolkLockManager | null;
  mockOptions?: MockTransportOptions;
} = {}): AdapterHarness {
  const mockTransports: MockTransport[] = [];
  const queue = [...(options.real ?? [])];
  const lockCalls: string[] = [];
  const adapters: SunnyAdapters = {
    isWebHidSupported: () => options.supported ?? true,
    getLocks: () => options.locks ?? null,
    createMockTransport: () => {
      const transport = createMockOp1Transport(options.mockOptions);
      mockTransports.push(transport);
      return transport;
    },
    pickRealDevice: async () => {
      const next = queue.shift();
      if (next === undefined) throw new YolkError('NO_DEVICE', 'No configured real transport result');
      if (next instanceof Error) throw next;
      if (next === null) return null;
      return { open: async () => next };
    },
  };
  return { adapters, mockTransports, lockCalls };
}

function createStore(harness: AdapterHarness): SunnySessionStore {
  return new SunnySessionStore(harness.adapters, { tuning: FAST });
}

afterEach(() => {
  setLocale(null);
  vi.useRealTimers();
});

beforeEach(() => {
  setLocale('ko');
});

describe('SunnySessionStore — virtual mode without WebHID', () => {
  it('skips device delays only for virtual sessions and still verifies writes', async () => {
    vi.useFakeTimers();
    const harness = createHarness({ real: [createMockOp1Transport()] });
    const store = new SunnySessionStore(harness.adapters);
    const started = Date.now();
    const virtual = store.startVirtual();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().phase).toBe('ready');
    const snapshot = await virtual;
    const applied = await store.applyConfig({ pollingHz: 4000 }, {
      baseFrame: snapshot!.mirror!.canonicalFrame,
    });
    expect(applied.outcome).toBe('verified');
    expect((await store.factoryReset()).outcome).toBe('verified');
    expect(Date.now()).toBe(started);
    const real = store.connectReal();
    await vi.advanceTimersByTimeAsync(DEFAULT_FIRMWARE_DELAY_MS + DEFAULT_CONFIG_DELAY_MS - 1);
    expect(store.getState().phase).toBe('connecting');
    await vi.advanceTimersByTimeAsync(1);
    expect((await real)?.status).toBe('ready');
    await store.destroy();
  });

  it('starts the virtual mock session when WebHID is unsupported', async () => {
    const harness = createHarness({ supported: false });
    const store = createStore(harness);
    expect(store.getState().webHidSupported).toBe(false);
    expect(store.getState().phase).toBe('idle');

    const states: SunnyStoreState[] = [];
    const unsubscribe = store.subscribe((state) => states.push(state));

    const snapshot = await store.startVirtual();
    expect(snapshot).not.toBeNull();
    expect(snapshot?.status).toBe('ready');
    expect(snapshot?.source).toBe('mock');
    expect(snapshot?.mirror?.decoded.pollingHz).toBe(8000);
    expect(store.getState()).toMatchObject({
      phase: 'ready',
      webHidSupported: false,
      activeSource: 'mock',
      error: null,
    });
    expect(store.getState().session?.source).toBe('mock');
    expect(harness.mockTransports).toHaveLength(1);

    // Real connect is rejected gracefully and never tears down the virtual session.
    const before = store.activeSession;
    const real = await store.connectReal();
    expect(real).toBeNull();
    expect(store.getState().phase).toBe('ready');
    expect(store.getState().session?.source).toBe('mock');
    expect(store.getState().notice).toContain('WebHID');
    expect(store.activeSession).toBe(before);
    expect(harness.mockTransports[0]!.getStats().closed).toBe(false);

    expect(states.some((state) => state.phase === 'connecting')).toBe(true);
    unsubscribe();
  });
});

describe('isLiveInputUpdate', () => {
  it('never filters configuration, write safety or lifecycle changes as live input', async () => {
    const harness = createHarness();
    const store = createStore(harness);
    await store.startVirtual();
    const before = store.getState();
    harness.mockTransports[0]!.emitObserved03_50();
    const next = store.getState();
    const session = next.session!;
    expect(isLiveInputUpdate(before, next)).toBe(true);
    expect(isLiveInputUpdate(next, next)).toBe(false);
    expect(isLiveInputUpdate(before, { ...next, phase: 'connecting' })).toBe(false);
    for (const patch of [
      { commitPending: true },
      { commitUnknown: true },
      { writeScope: 'read-only' },
      { poisoned: true },
      { generation: session.generation + 1 },
    ] as const) {
      expect(isLiveInputUpdate(before, { ...next, session: { ...session, ...patch } })).toBe(false);
    }
    session.mirror!.canonicalFrame[1039] = 0x42;
    expect(isLiveInputUpdate(before, next)).toBe(false);
    await store.destroy();
  });
});

describe('SunnySessionStore — virtual ↔ real switching discipline', () => {
  it('disconnects and unsubscribes the previous session before creating the new one', async () => {
    const realTransport = createMockOp1Transport();
    const harness = createHarness({ supported: true, real: [realTransport] });
    const store = createStore(harness);

    const virtualSnapshot = await store.startVirtual();
    expect(virtualSnapshot?.source).toBe('mock');
    const previousSession = store.activeSession!;
    const previousTransport = harness.mockTransports[0]!;
    expect(previousTransport.getStats().closed).toBe(false);

    // Input events update the store while virtual is active.
    previousTransport.emitObserved03_50();
    expect(store.getState().session?.eventSeq).toBe(1);

    const realSnapshot = await store.connectReal();
    expect(realSnapshot?.status).toBe('ready');
    expect(realSnapshot?.source).toBe('webhid');
    expect(store.getState().phase).toBe('ready');
    expect(store.getState().activeSource).toBe('webhid');
    expect(store.getState().error).toBeNull();

    // Previous session was disconnected, generation bumped, transport closed, listeners freed.
    expect(previousSession.status).toBe('disconnected');
    expect(previousSession.generation).toBe(2);
    expect(previousTransport.getStats().closed).toBe(true);
    expect(previousSession.getSnapshot().status).toBe('disconnected');

    // Emissions on the old session no longer reach the store.
    const stateBefore = store.getState();
    previousTransport.emitObserved03_50();
    expect(store.getState().session?.eventSeq).toBe(stateBefore.session?.eventSeq);
    expect(store.getState().session?.source).toBe('webhid');
    expect(store.activeSession).not.toBe(previousSession);
    expect(store.activeTransport).toBe(realTransport);
    expect(harness.lockCalls).toEqual([]);
  });

  it('re-selecting the same physical HIDDevice succeeds in ready state (old session torn down before reopen)', async () => {
    const shared = createSharedHidDevice();
    let requests = 0;
    const adapters: SunnyAdapters = {
      isWebHidSupported: () => true,
      getLocks: () => null,
      createMockTransport: () => createMockOp1Transport(),
      pickRealDevice: async () => {
        requests += 1;
        return {
          open: async () => {
            const transport = new WebHidTransport(shared.device);
            await transport.open();
            return transport;
          },
        };
      },
    };
    const store = new SunnySessionStore(adapters, { tuning: FAST });
    await store.startVirtual();

    const first = await store.connectReal();
    expect(first?.status).toBe('ready');
    expect(first?.source).toBe('webhid');
    expect(requests).toBe(1);
    expect(shared.state.opened).toBe(true);
    const firstSession = store.activeSession!;
    const firstTransport = store.activeTransport;

    // Re-select the exact same physical device while the real session is active.
    const second = await store.connectReal();
    expect(second).not.toBeNull();
    expect(second?.status).toBe('ready');
    expect(second?.source).toBe('webhid');
    expect(second?.mirror?.decoded.pollingHz).toBe(8000);
    expect(store.getState().phase).toBe('ready');
    expect(store.getState().error).toBeNull();
    expect(store.getState().activeSource).toBe('webhid');
    expect(requests).toBe(2);
    expect(shared.state.opened).toBe(true); // new session's device was not closed by old teardown
    expect(shared.state.closeCalls).toBe(1);
    expect(shared.state.openCalls).toBe(2);
    expect(store.activeSession).not.toBe(firstSession);
    expect(store.activeTransport).not.toBe(firstTransport);
    expect(firstSession.status).toBe('disconnected');
    await store.disconnect();
    expect(shared.state.opened).toBe(false);
  });

  it('preserves an active real WebHID session when the re-select picker is canceled', async () => {
    const shared = createSharedHidDevice();
    let picks = 0;
    const adapters: SunnyAdapters = {
      isWebHidSupported: () => true,
      getLocks: () => null,
      createMockTransport: () => createMockOp1Transport(),
      pickRealDevice: async () => {
        picks += 1;
        if (picks === 1) {
          return {
            open: async () => {
              const transport = new WebHidTransport(shared.device);
              await transport.open();
              return transport;
            },
          };
        }
        return null; // user cancels the picker while already connected to a real device
      },
    };
    const store = new SunnySessionStore(adapters, { tuning: FAST });
    await store.startVirtual();
    const first = await store.connectReal();
    expect(first?.status).toBe('ready');
    expect(first?.source).toBe('webhid');
    expect(picks).toBe(1);
    const sessionBefore = store.activeSession;
    const transportBefore = store.activeTransport;
    const openCallsBefore = shared.state.openCalls;
    const closeCallsBefore = shared.state.closeCalls;
    expect(shared.state.opened).toBe(true);

    const second = await store.connectReal();
    expect(second).toBeNull();
    expect(picks).toBe(2);
    expect(store.getState().phase).toBe('ready');
    expect(store.getState().activeSource).toBe('webhid');
    expect(store.getState().error).toBeNull();
    expect(store.getState().notice).toContain('취소');
    expect(store.activeSession).toBe(sessionBefore);
    expect(store.activeTransport).toBe(transportBefore);
    expect(sessionBefore?.status).toBe('ready');
    expect(shared.state.opened).toBe(true);
    expect(shared.state.openCalls).toBe(openCallsBefore);
    expect(shared.state.closeCalls).toBe(closeCallsBefore);

    // The preserved session is still fully usable.
    await store.refresh();
    expect(store.getState().phase).toBe('ready');
    expect(store.getState().error).toBeNull();
    expect(store.getState().session?.mirror?.decoded.pollingHz).toBe(8000);
    await store.disconnect();
    expect(shared.state.opened).toBe(false);
  });

  it('passes Web Locks to the real session and not the virtual one', async () => {
    const locks = createFakeLocks();
    const realTransport = createMockOp1Transport();
    const harness = createHarness({ supported: true, real: [realTransport], locks: locks.locks });
    const store = createStore(harness);

    await store.startVirtual();
    expect(locks.calls).toEqual([]);

    const snapshot = await store.connectReal();
    expect(snapshot?.locks.supported).toBe(true);
    expect(locks.calls).toEqual(['libyolk:13159:6520', 'libyolk:13159:6520']);
  });

  it('downgrades factory reset when the WebHID transport is limited to config-write and disables writes without Web Locks', async () => {
    const shared = createSharedHidDevice();
    const locks = createFakeLocks();
    const writableAdapters: SunnyAdapters = {
      isWebHidSupported: () => true,
      getLocks: () => locks.locks,
      createMockTransport: () => createMockOp1Transport(),
      pickRealDevice: async () => ({
        open: async () => {
          const transport = new WebHidTransport(shared.device, { writeScope: 'config-write' });
          await transport.open();
          return transport;
        },
      }),
    };
    const writableStore = new SunnySessionStore(writableAdapters, { tuning: FAST });
    const writable = await writableStore.connectReal();
    expect(writable?.source).toBe('webhid');
    expect(writable?.writeScope).toBe('config-write');
    expect(writable?.capabilities?.writeScope).toBe('config-write');
    expect(writable?.capabilities?.writeEnabled).toBe(true);
    expect(writable?.capabilities?.factoryResetEnabled).toBe(false);
    await expect(writableStore.factoryReset()).rejects.toMatchObject({ code: 'UNSUPPORTED_WRITE' });
    await writableStore.disconnect();
    expect(shared.state.opened).toBe(false);

    const factoryShared = createSharedHidDevice();
    const factoryLocks = createFakeLocks();
    const factoryAdapters: SunnyAdapters = {
      isWebHidSupported: () => true,
      getLocks: () => factoryLocks.locks,
      createMockTransport: () => createMockOp1Transport(),
      pickRealDevice: async () => ({
        open: async () => {
          const transport = new WebHidTransport(factoryShared.device, {
            writeScope: 'factory-reset',
          });
          await transport.open();
          return transport;
        },
      }),
    };
    const factoryStore = new SunnySessionStore(factoryAdapters, { tuning: FAST });
    const factorySnapshot = await factoryStore.connectReal();
    expect(factorySnapshot?.source).toBe('webhid');
    expect(factorySnapshot?.writeScope).toBe('factory-reset');
    expect(factorySnapshot?.capabilities?.writeScope).toBe('factory-reset');
    expect(factorySnapshot?.capabilities?.writeEnabled).toBe(true);
    expect(factorySnapshot?.capabilities?.factoryResetEnabled).toBe(true);
    const reset = await factoryStore.factoryReset();
    expect(reset.outcome).toBe('reloaded-unverified');
    await factoryStore.disconnect();
    expect(factoryShared.state.opened).toBe(false);

    const noLockDevice = createSharedHidDevice();
    const fallbackAdapters: SunnyAdapters = {
      isWebHidSupported: () => true,
      getLocks: () => null,
      createMockTransport: () => createMockOp1Transport(),
      pickRealDevice: async () => ({
        open: async () => {
          const transport = new WebHidTransport(noLockDevice.device, { writeScope: 'config-write' });
          await transport.open();
          return transport;
        },
      }),
    };
    const fallbackStore = new SunnySessionStore(fallbackAdapters, { tuning: FAST });
    const fallback = await fallbackStore.connectReal();
    expect(fallback?.source).toBe('webhid');
    expect(fallback?.locks.supported).toBe(false);
    expect(fallback?.writeScope).toBe('read-only');
    expect(fallback?.capabilities?.writeScope).toBe('read-only');
    expect(fallback?.capabilities?.writeEnabled).toBe(false);
    expect(fallback?.capabilities?.factoryResetEnabled).toBe(false);
    await expect(
      fallbackStore.applyConfig(
        { pollingHz: 4000 },
        { baseFrame: fallback!.mirror!.canonicalFrame.slice() },
      ),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_WRITE' });
    await expect(fallbackStore.factoryReset()).rejects.toMatchObject({ code: 'UNSUPPORTED_WRITE' });
    await fallbackStore.disconnect();
    expect(noLockDevice.state.opened).toBe(false);
  });

  it('keeps the current session when the device chooser is cancelled (requestDevice -> null)', async () => {
    const harness = createHarness({ supported: true, real: [null] });
    const store = createStore(harness);
    await store.startVirtual();
    const sessionBefore = store.activeSession;
    const transportBefore = harness.mockTransports[0]!;

    const result = await store.connectReal();
    expect(result).toBeNull();
    expect(store.getState().phase).toBe('ready');
    expect(store.getState().activeSource).toBe('mock');
    expect(store.getState().notice).toContain('취소');
    expect(store.getState().error).toBeNull();
    expect(store.activeSession).toBe(sessionBefore);
    expect(transportBefore.getStats().closed).toBe(false);
    expect(sessionBefore?.status).toBe('ready');

    // The kept session is still live and receives events.
    transportBefore.emitInputReport(0x03, [0x01, 0x02]);
    expect(store.getState().session?.eventSeq).toBe(1);
  });

  it('keeps the virtual session when the chooser throws (permission denied)', async () => {
    const harness = createHarness({
      supported: true,
      real: [new YolkError('PERMISSION_DENIED', 'HID permission denied')],
    });
    const store = createStore(harness);
    await store.startVirtual();
    const sessionBefore = store.activeSession;
    const transportBefore = harness.mockTransports[0]!;

    const result = await store.connectReal();
    expect(result).toBeNull();
    expect(store.getState().phase).toBe('ready');
    expect(store.getState().error?.code).toBe('PERMISSION_DENIED');
    expect(store.activeSession).toBe(sessionBefore);
    expect(transportBefore.getStats().closed).toBe(false);
  });
});

describe('SunnySessionStore — disconnect, reconnect, failures, races', () => {
  it('disconnects cleanly and can reconnect to virtual or real afterwards', async () => {
    const firstReal = createMockOp1Transport();
    const harness = createHarness({ supported: true, real: [firstReal] });
    const store = createStore(harness);
    await store.startVirtual();
    const oldTransport = harness.mockTransports[0]!;
    const oldSession = store.activeSession!;

    await store.disconnect();
    expect(store.getState()).toMatchObject({
      phase: 'disconnected',
      session: null,
      activeSource: null,
      error: null,
    });
    expect(store.activeSession).toBeNull();
    expect(oldTransport.getStats().closed).toBe(true);
    expect(oldSession.status).toBe('disconnected');

    // Refresh without a session is a no-op.
    await expect(store.refresh()).resolves.toBeUndefined();

    // Reconnect to virtual creates a fresh session/transport.
    const virtualAgain = await store.startVirtual();
    expect(virtualAgain?.status).toBe('ready');
    expect(harness.mockTransports).toHaveLength(2);
    expect(store.activeSession).not.toBe(oldSession);
    expect(store.getState().session?.mirror?.generation).toBe(1);

    // Switch to real after disconnect works too.
    await store.disconnect();
    const realSnapshot = await store.connectReal();
    expect(realSnapshot?.status).toBe('ready');
    expect(realSnapshot?.source).toBe('webhid');
    expect(store.getState().activeSource).toBe('webhid');
    expect(firstReal.getStats().closed).toBe(false);
  });

  it('tears down the old session when real connect is accepted but the new device fails', async () => {
    const badInfoTransport = createMockOp1Transport({
      info: {
        vendorId: 0x3367,
        productId: 0x1977, // unsupported product
        collections: [],
      },
    });
    const harness = createHarness({ supported: true, real: [badInfoTransport] });
    const store = createStore(harness);
    await store.startVirtual();
    const oldTransport = harness.mockTransports[0]!;

    const result = await store.connectReal();
    expect(result).toBeNull();
    expect(store.getState().phase).toBe('error');
    expect(store.getState().error?.code).toBe('UNSUPPORTED_DEVICE');
    expect(store.getState().activeSource).toBe('webhid');
    expect(oldTransport.getStats().closed).toBe(true);
    expect(store.activeSession?.status).toBe('error');
    expect(store.getState().session?.lastError?.code).toBe('UNSUPPORTED_DEVICE');

    // Recovery: switching back to virtual succeeds.
    const recovered = await store.startVirtual();
    expect(recovered?.status).toBe('ready');
    expect(store.getState().phase).toBe('ready');
    expect(store.getState().error).toBeNull();
  });

  it('surfaces transport disconnect events as a disconnected store state', async () => {
    const harness = createHarness({ supported: false });
    const store = createStore(harness);
    await store.startVirtual();
    const transport = harness.mockTransports[0]!;
    const session = store.activeSession!;

    transport.emitDisconnect();
    expect(session.status).toBe('disconnected');
    expect(store.getState().phase).toBe('disconnected');
    expect(store.getState().session?.status).toBe('disconnected');
    expect(store.getState().error?.code).toBe('DISCONNECTED');

    // Starting virtual again reconnects cleanly.
    const again = await store.startVirtual();
    expect(again?.status).toBe('ready');
    expect(store.getState().phase).toBe('ready');
  });

  it('a newer virtual switch cancels an in-flight picker request and discards the unopened handle', async () => {
    let resolvePick: ((value: SunnyRealDeviceHandle | null) => void) | null = null;
    const orphanOpen = vi.fn(async () => createMockOp1Transport());
    const orphanDiscard = vi.fn();
    const mockTransports: MockTransport[] = [];
    const adapters: SunnyAdapters = {
      isWebHidSupported: () => true,
      getLocks: () => null,
      createMockTransport: () => {
        const transport = createMockOp1Transport();
        mockTransports.push(transport);
        return transport;
      },
      pickRealDevice: () =>
        new Promise<SunnyRealDeviceHandle | null>((resolve) => {
          resolvePick = resolve;
        }),
    };
    const store = new SunnySessionStore(adapters, { tuning: FAST });
    await store.startVirtual();
    const firstTransport = mockTransports[0]!;

    const realPromise = store.connectReal();
    expect(store.getState().phase).toBe('requesting');
    await Promise.resolve();
    await Promise.resolve();
    expect(resolvePick).not.toBeNull();

    const virtualPromise = store.startVirtual();
    resolvePick!({ open: orphanOpen, discard: orphanDiscard });
    const [realResult, virtualResult] = await Promise.all([realPromise, virtualPromise]);
    expect(realResult).toBeNull();
    expect(virtualResult?.status).toBe('ready');
    expect(store.getState().phase).toBe('ready');
    expect(store.getState().activeSource).toBe('mock');
    expect(mockTransports).toHaveLength(2);
    expect(firstTransport.getStats().closed).toBe(true);
    expect(orphanOpen).not.toHaveBeenCalled();
    expect(orphanDiscard).toHaveBeenCalledTimes(1);
  });

  it('marks a timed-out refresh as poisoned and blocks further reads until reconnect', async () => {
    vi.useFakeTimers();
    let hang = false;
    const harness = createHarness({
      supported: false,
      mockOptions: {
        hooks: {
          beforeReceive: (reportId) => {
            if (hang && reportId === 0xa0) return new Promise<void>(() => undefined);
          },
        },
      },
    });
    const store = new SunnySessionStore(harness.adapters, {
      tuning: { deadlineMs: 100, firmwareDelayMs: 0, configDelayMs: 0, busyRetryDelayMs: 0 },
    });
    await store.startVirtual();
    hang = true;
    const refreshPromise = store.refresh();
    await vi.advanceTimersByTimeAsync(150);
    await refreshPromise;
    expect(store.getState().phase).toBe('error');
    expect(store.getState().error?.code).toBe('TIMEOUT');
    expect(store.getState().session?.poisoned).toBe(true);
    expect(store.getState().session?.status).toBe('poisoned');

    await store.refresh();
    expect(store.getState().error?.code).toBe('POISONED');
    hang = false;

    await store.startVirtual();
    expect(store.getState().phase).toBe('ready');
    expect(store.getState().error).toBeNull();
  });
});
