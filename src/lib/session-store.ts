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
  type HidTransport,
  type MouseSessionOptions,
  type MouseSessionSnapshot,
  type SessionSource,
  type YolkLockManager,
} from 'libyolk';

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
}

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

export interface SunnySessionStoreOptions {
  readonly tuning?: SunnySessionTuning;
}

type SunnyStorePatch = {
  -readonly [K in keyof SunnyStoreState]?: SunnyStoreState[K];
};

export class SunnySessionStore {
  readonly #adapters: SunnyAdapters;
  readonly #tuning: SunnySessionTuning;
  #session: MouseSession | null = null;
  #sessionTransport: HidTransport | null = null;
  #unsubscribeSession: (() => void) | null = null;
  #token = 0;
  #state: SunnyStoreState;
  readonly #listeners = new Set<(state: SunnyStoreState) => void>();

  constructor(adapters: SunnyAdapters, options: SunnySessionStoreOptions = {}) {
    this.#adapters = adapters;
    this.#tuning = options.tuning ?? {};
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
        ...this.#tuning,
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
        notice: '이 브라우저는 WebHID를 지원하지 않습니다. 실물 기기는 Chrome이나 Edge에서 연결할 수 있습니다.',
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
        notice: keptExisting
          ? '기기 선택을 취소했습니다. 기존 연결은 그대로 유지됩니다.'
          : '기기 선택을 취소했습니다.',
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
        ...(locks ? { locks } : {}),
        ...this.#tuning,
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

  /** Re-reads the current session config (read-only). */
  async refresh(): Promise<void> {
    const session = this.#session;
    if (!session) return;
    const phase = this.#state.phase;
    if (phase === 'requesting' || phase === 'connecting') return;
    try {
      await session.readConfig();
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
