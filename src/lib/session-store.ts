// SPDX-License-Identifier: MPL-2.0
/**
 * SunnySideUp session store.
 *
 * Owns the active MouseSession and enforces clean virtual ↔ real switching:
 * - the previous session is always unsubscribed, disconnected, and its
 *   generation invalidated BEFORE a new session is created
 * - cancelling the device chooser (requestDevice -> null) leaves the current
 *   session untouched
 * - WebHID-unsupported environments still run the virtual mock session
 * - transport disconnect / reconnect / poisoned sessions are surfaced as state
 */
import {
  MouseSession,
  toYolkError,
  type ApplyConfigOptions,
  type ApplyConfigResult,
  type ConfigPatch,
  type FactoryResetOptions,
  type FactoryResetResult,
  type HidTransport,
  type MouseSessionOptions,
  type MouseSessionSnapshot,
  type PendingCommitRecord,
  type PendingWriteOperation,
  type RawBackupV1,
  type RestoreRawBackupOptions,
  type SessionSource,
  type YolkLockManager,
} from 'libyolk';
import { t } from './i18n.js';
import { clearPendingCommit, persistPendingCommit } from './pending-commit.js';

/**
 * A picked-but-not-yet-opened real device. `open()` is called only AFTER the
 * previous session has been torn down, so a canceled picker never disturbs an
 * existing real connection and an old transport's close() cannot close the
 * newly selected shared HIDDevice.
 */
export interface SunnyRealDeviceHandle {
  open(): Promise<HidTransport>;
  /** Optional cleanup when switching was superseded before opening. */
  discard?(): void;
}

export interface SunnyAdapters {
  isWebHidSupported(): boolean;
  getLocks(): YolkLockManager | null;
  createMockTransport(): HidTransport;
  /** Prompts the user and returns a device handle, or null on cancel. Does not open it. */
  pickRealDevice(): Promise<SunnyRealDeviceHandle | null>;
}

export interface SunnySessionTuning {
  readonly deadlineMs?: number;
  readonly firmwareDelayMs?: number;
  readonly configDelayMs?: number;
  readonly busyRetryDelayMs?: number;
  readonly maxBusyRetries?: number;
  readonly storeSettleDelayMs?: number;
  readonly resetSettleDelayMs?: number;
}

const pendingStorageWarning = (): string => t('session.pendingWriteWarning');

export interface SunnyStoreError {
  readonly code: string;
  readonly message: string;
}

export type SunnyStorePhase = 'idle' | 'requesting' | 'connecting' | 'ready' | 'error' | 'disconnected';

export interface SunnyStoreState {
  readonly phase: SunnyStorePhase;
  readonly webHidSupported: boolean;
  readonly session: MouseSessionSnapshot | null;
  readonly error: SunnyStoreError | null;
  readonly notice: string | null;
  readonly activeSource: SessionSource | null;
}

/** Input reports advance eventSeq independently of configuration reads and writes. */
export function isLiveInputUpdate(previous: SunnyStoreState, next: SunnyStoreState): boolean {
  const a = previous.session;
  const b = next.session;
  if (
    previous.phase !== 'ready' || next.phase !== 'ready' ||
    a?.status !== 'ready' || b?.status !== 'ready' ||
    a.generation !== b.generation || b.eventSeq <= a.eventSeq ||
    a.source !== b.source || a.poisoned || b.poisoned ||
    a.commitPending !== b.commitPending || a.commitUnknown !== b.commitUnknown ||
    a.writeScope !== b.writeScope || !a.mirror || !b.mirror
  ) return false;

  // A fresh load can replace the mirror during a transaction before its next notification.
  const left = a.mirror.canonicalFrame;
  const right = b.mirror.canonicalFrame;
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

export interface SunnySessionStoreOptions {
  readonly tuning?: SunnySessionTuning;
  /** Runs inside a real WebHID Store transaction after Fresh Load and before dispatch. */
  readonly onBeforeRealCommit?: (info: {
    readonly operation: PendingWriteOperation;
    readonly reportId: number;
  }) => void;
}

type SunnyStorePatch = {
  -readonly [K in keyof SunnyStoreState]?: SunnyStoreState[K];
};

export class SunnySessionStore {
  readonly #adapters: SunnyAdapters;
  readonly #tuning: SunnySessionTuning;
  readonly #onBeforeRealCommit:
    | ((info: { readonly operation: PendingWriteOperation; readonly reportId: number }) => void)
    | undefined;
  #session: MouseSession | null = null;
  #sessionTransport: HidTransport | null = null;
  #unsubscribeSession: (() => void) | null = null;
  #token = 0;
  #state: SunnyStoreState;
  readonly #listeners = new Set<(state: SunnyStoreState) => void>();

  constructor(adapters: SunnyAdapters, options: SunnySessionStoreOptions = {}) {
    this.#adapters = adapters;
    this.#tuning = options.tuning ?? {};
    this.#onBeforeRealCommit = options.onBeforeRealCommit;
    this.#state = {
      phase: 'idle',
      webHidSupported: this.#checkWebHidSupported(),
      session: null,
      error: null,
      notice: null,
      activeSource: null,
    };
  }

  getState(): SunnyStoreState {
    return this.#state;
  }

  /** The currently attached MouseSession (mainly for diagnostics/tests). */
  get activeSession(): MouseSession | null {
    return this.#session;
  }

  /** Transport of the active session (mainly for tests/diagnostics). */
  get activeTransport(): HidTransport | null {
    return this.#sessionTransport;
  }

  subscribe(listener: (state: SunnyStoreState) => void): () => void {
    this.#listeners.add(listener);
    listener(this.#state);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Starts (or switches to) the fixture-replay virtual device. Works without WebHID. */
  async startVirtual(): Promise<MouseSessionSnapshot | null> {
    const token = ++this.#token;
    const supported = this.#checkWebHidSupported();
    this.#setState({
      phase: 'connecting',
      webHidSupported: supported,
      error: null,
      notice: null,
    });
    await this.#teardownCurrent();
    if (token !== this.#token) return null;

    let session: MouseSession | null = null;
    try {
      const transport = this.#adapters.createMockTransport();
      const options: MouseSessionOptions = {
        transport,
        source: 'mock',
        writeScope: 'factory-reset',
        // The fixture responds synchronously. Keep explicit timing overrides for tests.
        firmwareDelayMs: 0,
        configDelayMs: 0,
        busyRetryDelayMs: 0,
        storeSettleDelayMs: 0,
        resetSettleDelayMs: 0,
        ...this.#tuning,
        onPendingCommitChange: (record, source) => this.#handlePendingCommitChange(record, source),
      };
      session = new MouseSession(options);
      this.#attachSession(session, transport);
      const snapshot = await session.connect();
      if (token !== this.#token) {
        await this.#detachSpecificSession(session);
        return null;
      }
      this.#setState({
        phase: 'ready',
        session: snapshot,
        activeSource: 'mock',
        error: null,
        notice: null,
      });
      return snapshot;
    } catch (error) {
      const err = toYolkError(error);
      if (session && token !== this.#token) {
        await this.#detachSpecificSession(session);
        return null;
      }
      if (token === this.#token) {
        this.#setState({
          phase: 'error',
          session: session ? session.getSnapshot() : null,
          activeSource: session ? 'mock' : null,
          error: { code: err.code, message: err.message },
        });
      }
      return null;
    }
  }

  /**
   * Picks a real WebHID device, then tears down any existing session BEFORE
   * opening the selected device and connecting the new session.
   *
   * - If the user cancels the chooser (null): the existing session (virtual OR
   *   real WebHID) stays completely intact in its ready state.
   * - If a device is selected (same or different HIDDevice): the old session
   *   is disconnected/closed first, then the newly selected device is opened,
   *   so the old transport's close() cannot close the new session's device.
   */
  async connectReal(): Promise<MouseSessionSnapshot | null> {
    const supported = this.#checkWebHidSupported();
    if (!supported) {
      this.#setState({
        webHidSupported: false,
        notice: t('session.webhidUnsupported'),
      });
      return null;
    }

    const token = ++this.#token;
    const previous = this.#state;
    this.#setState({ phase: 'requesting', webHidSupported: true, error: null, notice: null });

    // 1) Pick a device WITHOUT opening it and WITHOUT touching the current session.
    let handle: SunnyRealDeviceHandle | null;
    try {
      handle = await this.#adapters.pickRealDevice();
    } catch (error) {
      const err = toYolkError(error);
      if (token === this.#token) {
        this.#setState({
          phase: this.#restoredPhase(previous.phase),
          error: { code: err.code, message: err.message },
          notice: null,
        });
      }
      return null;
    }

    if (token !== this.#token) {
      handle?.discard?.();
      return null;
    }

    if (!handle) {
      // 2a) Cancelled chooser: leave the existing real/virtual session fully intact.
      const keptExisting = this.#session !== null;
      this.#setState({
        phase: this.#restoredPhase(previous.phase),
        error: null,
        notice: keptExisting ? t('session.pickCancelledKept') : t('session.pickCancelled'),
      });
      return null;
    }

    // 2b) Device selected: tear down the old session FIRST, then open the new device.
    this.#setState({ phase: 'connecting', error: null, notice: null });
    await this.#teardownCurrent();
    if (token !== this.#token) {
      handle.discard?.();
      return null;
    }
    this.#setState({ session: null, activeSource: null });

    let transport: HidTransport | null = null;
    let session: MouseSession | null = null;
    try {
      transport = await handle.open();
      if (token !== this.#token) {
        await this.#safeCloseTransport(transport);
        return null;
      }
      const locks = this.#safeGetLocks();
      const options: MouseSessionOptions = {
        transport,
        source: 'webhid',
        // Real WebHID sessions request full config + factory reset scope; libyolk
        // still downgrades read-only when firmware is unknown or Web Locks/transport
        // scope do not allow factory reset.
        writeScope: 'factory-reset',
        ...(locks ? { locks } : {}),
        ...this.#tuning,
        ...(this.#onBeforeRealCommit ? { onBeforeCommit: this.#onBeforeRealCommit } : {}),
        onPendingCommitChange: (record, source) => this.#handlePendingCommitChange(record, source),
      };
      session = new MouseSession(options);
      this.#attachSession(session, transport);
      const snapshot = await session.connect();
      if (token !== this.#token) {
        await this.#detachSpecificSession(session);
        return null;
      }
      this.#setState({
        phase: 'ready',
        session: snapshot,
        activeSource: 'webhid',
        error: null,
        notice: null,
      });
      return snapshot;
    } catch (error) {
      const err = toYolkError(error);
      if (session && token !== this.#token) {
        await this.#detachSpecificSession(session);
        return null;
      }
      if (transport && !session) {
        await this.#safeCloseTransport(transport);
      }
      if (token === this.#token) {
        this.#setState({
          phase: 'error',
          session: session ? session.getSnapshot() : null,
          activeSource: session ? 'webhid' : null,
          error: { code: err.code, message: err.message },
          notice: null,
        });
      }
      return null;
    }
  }

  /** Re-reads the current session config from the device. */
  async refresh(): Promise<void> {
    const session = this.#session;
    if (!session) return;
    const phase = this.#state.phase;
    if (phase === 'requesting' || phase === 'connecting') return;
    try {
      await session.refreshConfig();
      if (this.#session !== session) return;
      const snap = session.getSnapshot();
      this.#setState({
        session: snap,
        phase: snap.poisoned ? 'error' : snap.status === 'disconnected' ? 'disconnected' : 'ready',
        error: snap.lastError ? { code: snap.lastError.code, message: snap.lastError.message } : null,
      });
    } catch (error) {
      if (this.#session !== session) return;
      const err = toYolkError(error);
      const snap = session.getSnapshot();
      this.#setState({
        session: snap,
        phase: err.code === 'DISCONNECTED' ? 'disconnected' : 'error',
        error: { code: err.code, message: err.message },
      });
    }
  }

  async applyConfig(patch: ConfigPatch, options: ApplyConfigOptions = {}): Promise<ApplyConfigResult> {
    const session = this.#requireActiveSession();
    const result = await session.applyConfig(patch, options);
    this.#syncFromSession(session);
    return result;
  }

  async factoryReset(options: FactoryResetOptions = {}): Promise<FactoryResetResult> {
    const session = this.#requireActiveSession();
    const result = await session.factoryReset(options);
    this.#syncFromSession(session);
    return result;
  }

  async restoreRawBackup(
    backup: RawBackupV1 | string,
    options: RestoreRawBackupOptions = {},
  ): Promise<ApplyConfigResult> {
    const session = this.#requireActiveSession();
    const result = await session.restoreRawBackup(backup, options);
    this.#syncFromSession(session);
    return result;
  }

  #requireActiveSession(): MouseSession {
    const session = this.#session;
    if (!session) throw new Error(t('session.noDevice'));
    return session;
  }

  #syncFromSession(session: MouseSession): void {
    if (this.#session !== session) return;
    const snapshot = session.getSnapshot();
    this.#setState({ session: snapshot });
  }

  #handlePendingCommitChange(
    record: PendingCommitRecord | null,
    source: SessionSource,
  ): void {
    if (record) {
      const result = persistPendingCommit({
        operation: record.operation,
        source: source === 'webhid' || source === 'mock' ? source : record.source,
        generation: record.generation,
        startedAt: record.startedAt,
      });
      if (!result.ok) {
        this.#setState({ notice: pendingStorageWarning() });
      }
      return;
    }
    if (source === 'webhid' || source === 'mock') {
      clearPendingCommit(source);
    } else {
      clearPendingCommit();
    }
    if (this.#state.notice === pendingStorageWarning()) {
      this.#setState({ notice: null });
    }
  }

  /** Disconnects the current session and releases all listeners. */
  async disconnect(): Promise<void> {
    this.#token += 1;
    const hadSession = this.#session !== null;
    await this.#teardownCurrent();
    this.#setState({
      phase: hadSession ? 'disconnected' : 'idle',
      session: null,
      activeSource: null,
      error: null,
      notice: null,
    });
  }

  async destroy(): Promise<void> {
    await this.disconnect();
    this.#listeners.clear();
  }

  #setState(patch: SunnyStorePatch): void {
    this.#state = { ...this.#state, ...patch };
    for (const listener of [...this.#listeners]) listener(this.#state);
  }

  #checkWebHidSupported(): boolean {
    try {
      return this.#adapters.isWebHidSupported();
    } catch {
      return false;
    }
  }

  #safeGetLocks(): YolkLockManager | null {
    try {
      return this.#adapters.getLocks();
    } catch {
      return null;
    }
  }

  #restoredPhase(previous: SunnyStorePhase): SunnyStorePhase {
    if (this.#session) {
      const snapshot = this.#session.getSnapshot();
      if (snapshot.status === 'poisoned') return 'error';
      if (snapshot.status === 'ready') return 'ready';
      if (snapshot.status === 'disconnected') return 'disconnected';
      return previous === 'requesting' || previous === 'connecting' ? 'error' : previous;
    }
    return previous === 'idle' ? 'idle' : 'disconnected';
  }

  #attachSession(session: MouseSession, transport: HidTransport): void {
    this.#session = session;
    this.#sessionTransport = transport;
    this.#unsubscribeSession = session.subscribe((snapshot) => {
      if (this.#session !== session) return;
      const patch: SunnyStorePatch = { session: snapshot };
      const currentPhase = this.#state.phase;
      if (snapshot.status === 'poisoned') {
        patch.phase = 'error';
        if (snapshot.lastError) {
          patch.error = { code: snapshot.lastError.code, message: snapshot.lastError.message };
        }
      } else if (snapshot.status === 'disconnected') {
        if (currentPhase !== 'connecting') patch.phase = 'disconnected';
        if (snapshot.lastError) {
          patch.error = { code: snapshot.lastError.code, message: snapshot.lastError.message };
        }
      } else if (snapshot.status === 'error') {
        if (currentPhase === 'ready') {
          patch.phase = 'error';
          if (snapshot.lastError) {
            patch.error = { code: snapshot.lastError.code, message: snapshot.lastError.message };
          }
        }
      } else if (snapshot.status === 'ready') {
        if (currentPhase === 'error' && !snapshot.poisoned) {
          patch.phase = 'ready';
          patch.error = null;
        }
      }
      this.#setState(patch);
    });
  }

  async #teardownCurrent(): Promise<void> {
    const session = this.#session;
    const unsubscribe = this.#unsubscribeSession;
    this.#session = null;
    this.#sessionTransport = null;
    this.#unsubscribeSession = null;
    if (unsubscribe) {
      try {
        unsubscribe();
      } catch {
        // Ignore listener cleanup errors.
      }
    }
    if (session) {
      try {
        await session.disconnect();
      } catch {
        // Session is already being discarded.
      }
    }
  }

  async #detachSpecificSession(session: MouseSession): Promise<void> {
    if (this.#session === session) {
      const unsubscribe = this.#unsubscribeSession;
      this.#session = null;
      this.#sessionTransport = null;
      this.#unsubscribeSession = null;
      if (unsubscribe) {
        try {
          unsubscribe();
        } catch {
          // ignore
        }
      }
    }
    try {
      await session.disconnect();
    } catch {
      // ignore
    }
  }

  async #safeCloseTransport(transport: HidTransport): Promise<void> {
    try {
      await transport.close();
    } catch {
      // ignore
    }
  }
}
