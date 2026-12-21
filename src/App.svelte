<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { CircleExclamationPoint as CircleAlert, X } from '@lucide/svelte';
  import {
    createMouseProfile,
    encodeConfigPatch,
    isYolkError,
    parseMouseProfile,
    type ConfigPatch,
    type DecodedConfig,
    type MouseProfileV1,
    type RawBackupV1,
  } from 'libyolk';
  import { browserAdapters } from './lib/adapters.js';
  import { SunnySessionStore, type SunnyStoreState } from './lib/session-store.js';
  import { SnapshotStore, type SnapshotStoreState } from './lib/snapshot-store.js';
  import { applyTheme, loadTheme, saveTheme, type ThemeMode } from './lib/theme.js';
  import { readPendingCommit, type PendingCommitView } from './lib/pending-commit.js';
  import {
    addBackupIfMissing,
    createBackupFromSnapshot,
    formatRawFirmwareVersion,
    readProfileList,
    readRawBackupList,
    removeProfileAt,
    writeProfileList,
    writeRawBackupList,
  } from './lib/backup-store.js';
  import {
    applyErrorToastMessage,
    factoryResetOutcomeNotice,
    errorHintKo,
    errorTitleKo,
    restoreOutcomeNotice,
  } from './lib/errors.js';
  import {
    applyLeftHandedToggle,
    applyPatchToDraft,
    buildPatchFromDraft,
    buildProfilePatchFromDraft,
    cloneDraft,
    draftFromDecoded,
    isDraftLeftHanded,
    type DriverDraft,
  } from './lib/driver-draft.js';
  import type { SectionTab } from './lib/sections.js';
  import { applyDocumentLocale, t } from './lib/i18n.js';
  import AppHeader from './components/AppHeader.svelte';
  import MouseStage from './components/MouseStage.svelte';
  import DriverSettings from './components/DriverSettings.svelte';
  import ProfileBackupSheet from './components/ProfileBackupSheet.svelte';
  import DiagnosticsSheet from './components/DiagnosticsSheet.svelte';
  import ConfirmDialog from './components/ConfirmDialog.svelte';
  import ConflictDialog from './components/ConflictDialog.svelte';

  interface ToastItem {
    readonly id: number;
    readonly tone: 'info' | 'ok' | 'warn' | 'danger';
    readonly message: string;
  }

  interface ConflictState {
    readonly conflictFields: readonly string[];
    readonly freshSha256: string;
    readonly patch: ConfigPatch;
    readonly baseFrame: Uint8Array;
    readonly changes: readonly string[];
  }

  interface RestoreConfirmState {
    readonly backup: RawBackupV1;
    readonly mode: 'restore' | 'preserved';
    readonly offsets: readonly number[];
  }

  const SOLID_KEY = 'sunnysideup:solid';
  const sessionStore = new SunnySessionStore(browserAdapters);
  const snapshotStore = new SnapshotStore();

  let viewState = $state<SunnyStoreState>(sessionStore.getState());
  let snapshots = $state<SnapshotStoreState>(snapshotStore.getState());
  let theme = $state<ThemeMode>(loadTheme());
  let solid = $state<boolean>(loadSolidPreference());
  let pendingView = $state<PendingCommitView | null>(null);
  let profiles = $state<MouseProfileV1[]>([]);
  let backups = $state<RawBackupV1[]>([]);
  let storageError = $state<string | null>(null);
  let draft = $state<DriverDraft | null>(null);
  let activeTab = $state<SectionTab>('performance');
  let selectedStage = $state(0);
  let selectedSlot = $state(0);
  let profileOpen = $state(false);
  let diagnosticsOpen = $state(false);
  let factoryOpen = $state(false);
  let restoreConfirm = $state<RestoreConfirmState | null>(null);
  let conflictState = $state<ConflictState | null>(null);
  let applyInFlight = $state(false);
  let toasts = $state<ToastItem[]>([]);
  let toastAnnouncement = $state('');
  let toastSeq = 0;
  const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();
  const toastTiming = new Map<
    number,
    { duration: number; remaining: number; startedAt: number }
  >();
  const toastHovered = new Set<number>();
  const toastFocused = new Set<number>();
  let lastMirrorKey = '';
  let lastAutoBackupKey = '';
  let beforeUnloadHandler: ((event: BeforeUnloadEvent) => void) | null = null;

  let cancelConfirmOpen = $state(false);
  let disconnectConfirmOpen = $state(false);
  let pendingProfileLoad = $state<MouseProfileV1 | null>(null);
  let pendingDeleteIndex = $state<number | null>(null);
  let refreshConfirmOpen = $state(false);
  let revertConfirmOpen = $state(false);
  let readOnlyBaseline = $state<DecodedConfig | null>(null);
  let disconnectNotice = $state<string | null>(null);
  let suppressDisconnectNotice = false;
  let wasConnected = false;

  function loadSolidPreference(): boolean {
    try {
      return window.localStorage.getItem(SOLID_KEY) === 'solid';
    } catch {
      return false;
    }
  }

  function saveSolidPreference(value: boolean): void {
    try {
      window.localStorage.setItem(SOLID_KEY, value ? 'solid' : 'material');
    } catch {
      // Theme still applies for this tab.
    }
  }

  const snapshot = $derived(viewState.session);
  const mirror = $derived(snapshot?.mirror ?? null);
  const decoded = $derived(mirror?.decoded ?? null);
  const source = $derived(viewState.activeSource ?? snapshot?.source ?? null);
  const connected = $derived(
    snapshot !== null &&
      mirror !== null &&
      decoded !== null &&
      snapshot.status === 'ready' &&
      !snapshot.poisoned &&
      viewState.phase !== 'disconnected' &&
      viewState.phase !== 'error',
  );
  const busy = $derived(viewState.phase === 'requesting' || viewState.phase === 'connecting');
  const capabilities = $derived(snapshot?.capabilities ?? null);
  const writeEnabled = $derived(capabilities?.writeEnabled === true);
  const readOnlyFallback = $derived(source === 'webhid' && !writeEnabled);
  const leftHanded = $derived(draft ? isDraftLeftHanded(draft) : false);
  // Read-only fallback hardware keeps a local baseline (connection read, last save, or last load)
  // so unsaved-change tracking and cancel never imply a device write.
  const diffBase = $derived(readOnlyFallback && readOnlyBaseline ? readOnlyBaseline : decoded);
  const dirtyInfo = $derived(
    draft && diffBase
      ? buildPatchFromDraft(diffBase, draft)
      : { patch: {} as ConfigPatch, changes: [] as { readonly id: string; readonly label: string }[] },
  );
  const dirty = $derived(dirtyInfo.changes.length > 0);
  const dirtyCount = $derived(dirtyInfo.changes.length);
  const lines = $derived(dirtyInfo.changes.map((change) => change.label));

  const mirrorKey = $derived.by(() => {
    if (!mirror || !snapshot) return '';
    let hash = 2166136261;
    const bytes = mirror.canonicalFrame;
    for (let i = 0; i < bytes.length; i += 1) {
      hash ^= bytes[i] ?? 0;
      hash = Math.imul(hash, 16777619);
    }
    return `${snapshot.source}:${snapshot.generation}:${mirror.generation}:${(hash >>> 0).toString(16)}`;
  });

  const canApply = $derived(writeEnabled && !applyInFlight && !(snapshot?.commitUnknown ?? false) && !busy);
  const deviceDiffers = $derived(
    draft && decoded ? buildPatchFromDraft(decoded, draft).changes.length > 0 : false,
  );

  $effect(() => {
    applyTheme(theme);
  });

  $effect(() => {
    const key = mirrorKey;
    if (!connected) {
      // Let the disconnect transition capture unsaved changes before clearing the draft.
      lastMirrorKey = '';
      return;
    }
    if (!mirror || !decoded || !key) {
      draft = null;
      lastMirrorKey = '';
      return;
    }
    if (key !== lastMirrorKey) {
      lastMirrorKey = key;
      const next = draftFromDecoded(decoded);
      draft = next;
      readOnlyBaseline = readOnlyFallback ? decoded : null;
      selectedStage = next.activeStageIndex;
      selectedSlot = 0;
    }
  });

  $effect(() => {
    const isConnected = connected;
    if (isConnected) {
      wasConnected = true;
      disconnectNotice = null;
      return;
    }
    if (wasConnected) {
      wasConnected = false;
      const hadUnsaved = draft !== null && dirty;
      const lostCount = dirtyCount;
      if (hadUnsaved && !suppressDisconnectNotice) {
        disconnectNotice = t('app.disconnectedBody', { count: lostCount });
      }
      suppressDisconnectNotice = false;
      draft = null;
      readOnlyBaseline = null;
      selectedSlot = 0;
      selectedStage = 0;
    } else if (suppressDisconnectNotice) {
      suppressDisconnectNotice = false;
    }
  });

  $effect(() => {
    if (!connected && activeTab !== 'performance') {
      activeTab = 'performance';
    }
  });

  $effect(() => {
    const snap = snapshot;
    const mir = mirror;
    const fw = snap?.firmware ?? null;
    if (!snap || !mir || !fw || !connected) return;
    if (snap.source !== 'webhid' && snap.source !== 'mock') return;
    const key = `${snap.source}:${fw.firmwareRaw}:${mirrorKey}`;
    if (key === lastAutoBackupKey) return;
    lastAutoBackupKey = key;
    const candidate = createBackupFromSnapshot({
      source: snap.source,
      firmwareRaw: fw.firmwareRaw,
      canonicalFrame: mir.canonicalFrame,
    });
    if (!candidate) return;
    const merged = addBackupIfMissing(backups, candidate);
    if (!merged.added) return;
    const write = writeRawBackupList(merged.backups);
    if (write.ok) {
      backups = [...merged.backups];
      storageError = null;
    } else {
      storageError = write.error;
      addToast('danger', write.error ?? t('app.toast.backupSaveFailed'));
    }
  });

  onMount(() => {
    applyDocumentLocale();
    theme = loadTheme();
    solid = loadSolidPreference();
    pendingView = readPendingCommit();
    const backupRead = readRawBackupList();
    backups = [...backupRead.items];
    if (backupRead.error) storageError = backupRead.error;
    const profileRead = readProfileList();
    profiles = [...profileRead.items];
    if (profileRead.error) storageError = storageError ?? profileRead.error;

    const unsubscribeSession = sessionStore.subscribe((next) => {
      viewState = next;
      pendingView = readPendingCommit();
    });
    const unsubscribeSnapshots = snapshotStore.subscribe((next) => {
      snapshots = next;
    });
    beforeUnloadHandler = (event: BeforeUnloadEvent) => {
      if (applyInFlight || dirty) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnloadHandler);

    // Test/development-only entry for the virtual fixture device; not exposed in the main UI.
    let virtualRequested = false;
    try {
      const params = new URLSearchParams(window.location.search);
      virtualRequested = params.get('virtual') === '1' || params.get('virtual') === 'true';
    } catch {
      virtualRequested = false;
    }
    if (virtualRequested) {
      void startVirtual();
    }

    return () => {
      for (const timer of toastTimers.values()) clearTimeout(timer);
      toastTimers.clear();
      toastTiming.clear();
      toastHovered.clear();
      toastFocused.clear();
      if (beforeUnloadHandler) window.removeEventListener('beforeunload', beforeUnloadHandler);
      unsubscribeSession();
      unsubscribeSnapshots();
      void sessionStore.destroy();
    };
  });

  function toastDuration(tone: ToastItem['tone']): number {
    return tone === 'ok' || tone === 'info' ? 3000 : 8000;
  }

  function isToastHeld(id: number): boolean {
    return toastHovered.has(id) || toastFocused.has(id);
  }

  function clearToastTimer(id: number): void {
    const timer = toastTimers.get(id);
    if (timer === undefined) return;
    clearTimeout(timer);
    toastTimers.delete(id);
  }

  function scheduleToastTimer(id: number, delay: number): void {
    clearToastTimer(id);
    const timing = toastTiming.get(id);
    if (!timing) return;
    timing.startedAt = Date.now();
    const timer = setTimeout(() => {
      toastTimers.delete(id);
      dismissToast(id);
    }, Math.max(0, delay));
    toastTimers.set(id, timer);
  }

  function armToast(id: number, tone: ToastItem['tone']): void {
    const duration = toastDuration(tone);
    toastTiming.set(id, { duration, remaining: duration, startedAt: Date.now() });
    clearToastTimer(id);
    if (!isToastHeld(id)) scheduleToastTimer(id, duration);
  }

  function pauseToast(id: number): void {
    const timer = toastTimers.get(id);
    const timing = toastTiming.get(id);
    if (timer === undefined || !timing) return;
    clearTimeout(timer);
    toastTimers.delete(id);
    timing.remaining = Math.max(0, timing.remaining - (Date.now() - timing.startedAt));
  }

  function resumeToast(id: number): void {
    if (isToastHeld(id)) return;
    const timing = toastTiming.get(id);
    if (!timing || toastTimers.has(id)) return;
    scheduleToastTimer(id, timing.remaining);
  }

  function handleToastPointerEnter(id: number): void {
    toastHovered.add(id);
    pauseToast(id);
  }

  function handleToastPointerLeave(id: number): void {
    toastHovered.delete(id);
    resumeToast(id);
  }

  function handleToastFocusIn(id: number): void {
    toastFocused.add(id);
    pauseToast(id);
  }

  function handleToastFocusOut(id: number, event: FocusEvent): void {
    const current = event.currentTarget as HTMLElement | null;
    const next = event.relatedTarget as Node | null;
    if (current && next && current.contains(next)) return;
    toastFocused.delete(id);
    resumeToast(id);
  }

  function addToast(tone: ToastItem['tone'], message: string): void {
    const existing = toasts.find((toast) => toast.message === message);
    if (existing) {
      if (existing.tone !== tone) {
        toasts = toasts.map((toast) =>
          toast.id === existing.id ? { ...toast, tone } : toast,
        );
      }
      toastAnnouncement = message;
      armToast(existing.id, tone);
      return;
    }
    toastSeq += 1;
    const id = toastSeq;
    toastAnnouncement = message;
    toasts = [...toasts, { id, tone, message }];
    armToast(id, tone);
  }

  function dismissToast(id: number): void {
    clearToastTimer(id);
    toastTiming.delete(id);
    toastHovered.delete(id);
    toastFocused.delete(id);
    const remaining = toasts.filter((toast) => toast.id !== id);
    toasts = remaining;
    toastAnnouncement = remaining.at(-1)?.message ?? '';
  }

  function toggleTheme(): void {
    theme = theme === 'dark' ? 'light' : 'dark';
    saveTheme(theme);
  }

  function toggleSolid(): void {
    solid = !solid;
    saveSolidPreference(solid);
  }

  function updateDraft(mutator: (next: DriverDraft) => void): void {
    if (!draft) return;
    const next = cloneDraft(draft);
    mutator(next);
    draft = next;
  }

  function selectTab(tab: SectionTab): void {
    if (!connected) return;
    activeTab = tab;
  }

  async function startVirtual(): Promise<void> {
    if (busy) return;
    await sessionStore.startVirtual();
  }

  async function connectReal(): Promise<void> {
    if (busy) return;
    await sessionStore.connectReal();
  }

  async function refreshRead(): Promise<void> {
    if (!snapshot || busy) return;
    await sessionStore.refresh();
  }

  function requestRefresh(): void {
    if (!snapshot || busy) return;
    if (dirty) {
      refreshConfirmOpen = true;
      return;
    }
    void refreshRead();
  }

  function confirmRefresh(): void {
    refreshConfirmOpen = false;
    void refreshRead();
  }

  async function doDisconnect(): Promise<void> {
    if (busy || !snapshot) return;
    suppressDisconnectNotice = true;
    selectedSlot = 0;
    selectedStage = 0;
    activeTab = 'performance';
    await sessionStore.disconnect();
  }

  function requestDisconnect(): void {
    if (busy || !snapshot) return;
    if (dirty) {
      disconnectConfirmOpen = true;
      return;
    }
    void doDisconnect();
  }

  function confirmDisconnect(): void {
    disconnectConfirmOpen = false;
    void doDisconnect();
  }

  function revertDraft(): void {
    const baseline = diffBase;
    if (!baseline) return;
    const next = draftFromDecoded(baseline);
    draft = next;
    selectedStage = next.activeStageIndex;
  }

  function captureBaseline(nextDraft: DriverDraft): DecodedConfig | null {
    if (!decoded) return null;
    try {
      return encodeConfigPatch(decoded.raw, buildProfilePatchFromDraft(nextDraft)).decoded;
    } catch {
      return diffBase;
    }
  }

  function requestRevertToDevice(): void {
    if (!decoded) return;
    if (dirty) {
      revertConfirmOpen = true;
      return;
    }
    revertToDeviceValues();
  }

  function revertToDeviceValues(): void {
    if (!decoded) return;
    const next = draftFromDecoded(decoded);
    draft = next;
    if (readOnlyFallback) readOnlyBaseline = decoded;
    selectedStage = next.activeStageIndex;
    addToast('info', t('app.toast.revertedDevice'));
  }

  function confirmRevertToDevice(): void {
    revertConfirmOpen = false;
    revertToDeviceValues();
  }

  function requestDiscardChanges(): void {
    if (!draft || !decoded) return;
    if (!dirty) {
      revertDraft();
      return;
    }
    cancelConfirmOpen = true;
  }

  function confirmDiscardChanges(): void {
    cancelConfirmOpen = false;
    revertDraft();
  }

  function handleLeftHandedToggle(checked: boolean): void {
    if (!draft || !decoded) return;
    const result = applyLeftHandedToggle(decoded, draft, checked);
    draft = result.draft;
    if (result.warnings.length > 0) addToast('warn', result.warnings.join(' '));
  }

  function sameSession(sessionBefore: unknown, generationBefore: number): boolean {
    return sessionStore.activeSession === sessionBefore && viewState.session?.generation === generationBefore;
  }

  async function handleApply(): Promise<void> {
    if (!canApply || !draft || !decoded || !mirror || !snapshot) return;
    const built = buildPatchFromDraft(decoded, draft);
    if (built.changes.length === 0) return;
    const sessionBefore = sessionStore.activeSession;
    const generationBefore = snapshot.generation;
    const baseFrame = mirror.canonicalFrame.slice();
    applyInFlight = true;
    try {
      const result = await sessionStore.applyConfig(built.patch, {
        baseFrame,
        conflictPolicy: 'reject',
      });
      if (!sameSession(sessionBefore, generationBefore)) {
        addToast('warn', t('app.toast.sessionChangedApplyResult'));
        return;
      }
      if (result.outcome === 'no-op') {
        addToast('info', t('app.toast.noChanges'));
      } else if (result.outcome === 'verified') {
        addToast('ok', t('app.toast.applied'));
      } else {
        const parts: string[] = [];
        if (result.requestedFieldDiffs.length > 0) {
          parts.push(t('app.diffRequested', { count: result.requestedFieldDiffs.length }));
        }
        if (result.preservedAreaDiffs.length > 0) {
          parts.push(t('app.diffPreserved', { count: result.preservedAreaDiffs.length }));
        }
        addToast('danger', t('app.toast.applyDiff', { parts: parts.join(' · ') }));
      }
    } catch (error) {
      if (!sameSession(sessionBefore, generationBefore)) {
        addToast('warn', t('app.toast.sessionChangedApplyStopped'));
        return;
      }
      if (isYolkError(error) && error.code === 'CONFLICT') {
        const details = error.details ?? {};
        const conflictFields = Array.isArray(details['conflictFields'])
          ? (details['conflictFields'] as unknown[]).filter((v): v is string => typeof v === 'string')
          : [];
        const freshSha256 = typeof details['freshSha256'] === 'string' ? details['freshSha256'] : '';
        conflictState = {
          conflictFields,
          freshSha256,
          patch: built.patch,
          baseFrame,
          changes: built.changes.map((change) => change.label),
        };
        return;
      }
      addToast('danger', applyErrorToastMessage(error));
    } finally {
      applyInFlight = false;
    }
  }

  function conflictRefresh(): void {
    conflictState = null;
    if (decoded) {
      draft = draftFromDecoded(decoded);
      selectedStage = draft.activeStageIndex;
    }
    addToast('info', t('app.toast.refreshed'));
  }

  async function conflictOverwrite(): Promise<void> {
    const current = conflictState;
    conflictState = null;
    if (!current || applyInFlight) return;
    const sessionBefore = sessionStore.activeSession;
    const generationBefore = viewState.session?.generation ?? -1;
    applyInFlight = true;
    try {
      const result = await sessionStore.applyConfig(current.patch, {
        baseFrame: current.baseFrame,
        conflictPolicy: 'overwrite',
        expectedFreshSha256: current.freshSha256,
      });
      if (!sameSession(sessionBefore, generationBefore)) {
        addToast('warn', t('app.toast.sessionChangedApplyResult'));
        return;
      }
      addToast(
        result.outcome === 'verified' ? 'ok' : 'warn',
        result.outcome === 'verified' ? t('app.toast.overwritten') : t('app.toast.verifyMismatch'),
      );
    } catch (error) {
      if (!sameSession(sessionBefore, generationBefore)) {
        addToast('warn', t('app.toast.sessionChangedApplyStopped'));
        return;
      }
      if (isYolkError(error) && error.code === 'CONFLICT') {
        const details = error.details ?? {};
        const conflictFields = Array.isArray(details['conflictFields'])
          ? (details['conflictFields'] as unknown[]).filter((v): v is string => typeof v === 'string')
          : [];
        const freshSha256 = typeof details['freshSha256'] === 'string' ? details['freshSha256'] : '';
        conflictState = {
          conflictFields,
          freshSha256,
          patch: current.patch,
          baseFrame: current.baseFrame,
          changes: current.changes,
        };
        return;
      }
      addToast('danger', applyErrorToastMessage(error));
    } finally {
      applyInFlight = false;
    }
  }

  function requestFactoryReset(): void {
    if (source !== 'mock' || capabilities?.factoryResetEnabled !== true) return;
    factoryOpen = true;
  }

  async function confirmFactoryReset(): Promise<void> {
    factoryOpen = false;
    if (source !== 'mock' || capabilities?.factoryResetEnabled !== true || applyInFlight) return;
    const sessionBefore = sessionStore.activeSession;
    const generationBefore = viewState.session?.generation ?? -1;
    applyInFlight = true;
    try {
      const result = await sessionStore.factoryReset();
      if (!sameSession(sessionBefore, generationBefore)) {
        addToast('warn', t('app.toast.sessionChangedReset'));
        return;
      }
      const notice = factoryResetOutcomeNotice(result);
      addToast(notice.tone, notice.message);
    } catch (error) {
      addToast('danger', applyErrorToastMessage(error));
    } finally {
      applyInFlight = false;
    }
  }

  function requestRestore(backup: RawBackupV1): void {
    profileOpen = false;
    restoreConfirm = { backup, mode: 'restore', offsets: [] };
  }

  async function confirmRestore(): Promise<void> {
    const current = restoreConfirm;
    restoreConfirm = null;
    if (!current || !canApply) return;
    const sessionBefore = sessionStore.activeSession;
    const generationBefore = viewState.session?.generation ?? -1;
    applyInFlight = true;
    try {
      const result = await sessionStore.restoreRawBackup(current.backup, {
        allowPreservedDiff: current.mode === 'preserved',
      });
      if (!sameSession(sessionBefore, generationBefore)) {
        addToast('warn', t('app.toast.sessionChangedRestore'));
        return;
      }
      const notice = restoreOutcomeNotice(result);
      addToast(notice.tone, notice.message);
    } catch (error) {
      if (!sameSession(sessionBefore, generationBefore)) {
        addToast('warn', t('app.toast.sessionChangedRestoreStopped'));
        return;
      }
      if (
        isYolkError(error) &&
        error.code === 'CONFLICT' &&
        error.details?.['reason'] === 'preserved-area-mismatch'
      ) {
        const rawOffsets = error.details['preservedDiffOffsets'];
        const offsets = Array.isArray(rawOffsets)
          ? rawOffsets.filter((value): value is number => typeof value === 'number')
          : [];
        restoreConfirm = { backup: current.backup, mode: 'preserved', offsets };
        return;
      }
      addToast('danger', applyErrorToastMessage(error));
    } finally {
      applyInFlight = false;
    }
  }

  function openPresets(): void {
    profileOpen = true;
  }

  function closePresets(): void {
    profileOpen = false;
  }

  function saveProfile(name: string): string | null {
    if (!draft) return t('app.noDraft');
    let profile: MouseProfileV1;
    try {
      profile = createMouseProfile(name, buildProfilePatchFromDraft(draft));
    } catch (error) {
      return applyErrorToastMessage(error);
    }
    if (decoded) {
      // Preview/profile saves must be loadable against the device frame before they are recorded.
      try {
        encodeConfigPatch(decoded.raw, profile.patch);
      } catch (error) {
        return t('app.profileIncompatible', {
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    const next = [...profiles, profile];
    const write = writeProfileList(next);
    if (!write.ok) return write.error ?? t('app.savePresetFailed');
    profiles = next;
    if (readOnlyFallback && draft) {
      readOnlyBaseline = captureBaseline(draft);
    }
    addToast('ok', t('app.presetSaved', { name }));
    return null;
  }

  function loadProfileNow(profile: MouseProfileV1): void {
    if (!decoded) return;
    try {
      const next = applyPatchToDraft(decoded, profile.patch);
      draft = next;
      if (readOnlyFallback) {
        readOnlyBaseline = captureBaseline(next);
      }
      selectedStage = next.activeStageIndex;
      closePresets();
      addToast('info', t('app.presetLoaded', { name: profile.name }));
    } catch (error) {
      addToast('danger', applyErrorToastMessage(error));
    }
  }

  function requestLoadProfile(profile: MouseProfileV1): void {
    if (!decoded) return;
    if (dirty) {
      pendingProfileLoad = profile;
      return;
    }
    loadProfileNow(profile);
  }

  function confirmLoadProfile(): void {
    const profile = pendingProfileLoad;
    pendingProfileLoad = null;
    if (profile) loadProfileNow(profile);
  }

  function deleteProfile(index: number): void {
    if (index < 0 || index >= profiles.length) return;
    const next = removeProfileAt(profiles, index);
    const write = writeProfileList(next);
    if (!write.ok) {
      addToast('danger', write.error ?? t('app.presetDeleteFailed'));
      return;
    }
    profiles = [...next];
  }

  function requestDeleteProfile(index: number): void {
    if (index < 0 || index >= profiles.length) return;
    pendingDeleteIndex = index;
  }

  function confirmDeleteProfile(): void {
    const index = pendingDeleteIndex;
    pendingDeleteIndex = null;
    if (index !== null) deleteProfile(index);
  }

  function importProfile(text: string, fileName: string): string | null {
    let profile: MouseProfileV1;
    try {
      profile = parseMouseProfile(text);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    const next = [...profiles, profile];
    const write = writeProfileList(next);
    if (!write.ok) return write.error ?? t('app.savePresetFailed');
    profiles = next;
    addToast('ok', t('app.presetImported', { file: fileName, name: profile.name }));
    return null;
  }

  function downloadJsonFile(fileName: string, data: unknown): void {
    try {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      addToast('danger', t('app.fileCreateFailed', {
        message: error instanceof Error ? error.message : String(error),
      }));
    }
  }

  function safeFileName(name: string): string {
    return name.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-') || 'profile';
  }

  function exportProfile(profile: MouseProfileV1): void {
    downloadJsonFile(`sunnysideup-profile-${safeFileName(profile.name)}.json`, profile);
  }

  function downloadBackup(backup: RawBackupV1): void {
    downloadJsonFile(`op1-8k-v2-backup-${backup.firmwareVersion}-${backup.sha256.slice(0, 8)}.json`, backup);
  }

  const restoreTitle = $derived(
    restoreConfirm?.mode === 'preserved' ? t('app.restorePreservedTitle') : t('app.restoreTitle'),
  );
  const restoreDescription = $derived.by(() => {
    if (!restoreConfirm) return '';
    const backup = restoreConfirm.backup;
    const fw = backup.firmwareVersion || formatRawFirmwareVersion(backup.firmwareRaw);
    if (restoreConfirm.mode === 'preserved') {
      return t('app.restorePreservedDesc', {
        count: restoreConfirm.offsets.length,
        offsets: restoreConfirm.offsets.join(', '),
      });
    }
    return t('app.restoreDesc', { fw });
  });
  const restoreConfirmLabel = $derived(
    restoreConfirm?.mode === 'preserved' ? t('app.restorePreservedConfirm') : t('app.restoreConfirm'),
  );
  const pendingDeleteName = $derived(
    pendingDeleteIndex !== null ? (profiles[pendingDeleteIndex]?.name ?? '') : '',
  );
</script>

<div class="ssu-shell" data-material={solid ? 'solid' : undefined}>
  <AppHeader
    state={viewState}
    {theme}
    {solid}
    {activeTab}
    {connected}
    dirtyCount={dirty ? dirtyCount : 0}
    changeSummary={lines.join(' · ')}
    onSelectTab={selectTab}
    onToggleTheme={toggleTheme}
    onRefresh={requestRefresh}
    onDisconnect={requestDisconnect}
    onOpenPresets={openPresets}
    onOpenDiagnostics={() => (diagnosticsOpen = true)}
    onToggleSolid={toggleSolid}
    onRequestFactoryReset={requestFactoryReset}
    onDiscardChanges={requestDiscardChanges}
    canRevertToDevice={connected && readOnlyFallback && deviceDiffers}
    onRevertToDevice={requestRevertToDevice}
    {canApply}
    {applyInFlight}
    onApply={handleApply}
  />

  <main class="ssu-main" class:ssu-main--connected={connected}>
    {#if connected && snapshot && mirror && decoded && draft}
      <div class="ssu-driver-grid">
        <MouseStage
          connected={true}
          {activeTab}
          draft={draft}
          base={decoded}
          {selectedSlot}
          {leftHanded}
          phase={viewState.phase}
          webHidSupported={viewState.webHidSupported}
          {busy}
          stale={mirror.stale}
          liveState={snapshot.liveState}
          onConnectReal={connectReal}
          onSelectSlot={(slot) => (selectedSlot = slot)}
          onToggleLeftHanded={handleLeftHandedToggle}
        />

        <div class="ssu-workspace">
          {#if snapshot.commitUnknown}
            <div class="ny-alert ny-alert--warn" role="alert">
              <div class="ny-stack ssu-stack-tight">
                <strong>{t('app.commitUnknownTitle')}</strong>
                <p>{t('app.commitUnknownBody')}</p>
                <div class="ny-actions">
                  <button
                    class="ny-button ny-button--secondary ny-button--sm"
                    type="button"
                    onclick={requestRefresh}
                    disabled={busy}
                  >
                    {t('app.reReadMouse')}
                  </button>
                </div>
              </div>
            </div>
          {/if}

          {#if mirror.stale}
            <div class="ny-alert ny-alert--warn">
              <div class="ny-stack ssu-stack-tight">
                <strong>{t('app.staleTitle')}</strong>
                <p>{t('app.staleBody')}</p>
                <div class="ny-actions">
                  <button
                    class="ny-button ny-button--secondary ny-button--sm"
                    type="button"
                    onclick={requestRefresh}
                    disabled={busy}
                  >
                    {t('app.reRead')}
                  </button>
                </div>
              </div>
            </div>
          {/if}

          <DriverSettings
            draft={draft}
            base={diffBase}
            {activeTab}
            {selectedStage}
            {selectedSlot}
            devicePollingHz={decoded.pollingHz}
            onSelectStage={(index) => (selectedStage = index)}
            onUpdate={updateDraft}
          />
        </div>
      </div>
    {:else}
      <div class="ssu-driver-grid ssu-driver-grid--idle">
        <MouseStage
          connected={false}
          activeTab="performance"
          draft={null}
          base={null}
          selectedSlot={0}
          leftHanded={false}
          phase={viewState.phase}
          webHidSupported={viewState.webHidSupported}
          {busy}
          onConnectReal={connectReal}
          onSelectSlot={() => {}}
          onToggleLeftHanded={() => {}}
        />

        <div class="ssu-workspace">
          {#if !viewState.webHidSupported || pendingView || viewState.error || disconnectNotice}
            <div class="ssu-idle-notices">
              {#if disconnectNotice}
                <div class="ny-alert ny-alert--warn" role="status">
                  <CircleAlert class="ny-icon" aria-hidden="true" />
                  <div>
                    <strong>{t('app.disconnectedTitle')}</strong>
                    <p>{disconnectNotice}</p>
                  </div>
                </div>
              {/if}
              {#if !viewState.webHidSupported}
                <div class="ny-alert ny-alert--warn">
                  <CircleAlert class="ny-icon" aria-hidden="true" />
                  <div>
                    <strong>{t('app.webhidUnsupportedTitle')}</strong>
                    <p>{t('app.webhidUnsupportedBody')}</p>
                  </div>
                </div>
              {/if}
              {#if pendingView}
                <div class="ny-alert ny-alert--warn" role="status">
                  <CircleAlert class="ny-icon" aria-hidden="true" />
                  <div>
                    <strong>{t('app.pendingTitle')}</strong>
                    <p>{t('app.pendingBody')}</p>
                  </div>
                </div>
              {/if}
              {#if viewState.error}
                <div class="ny-alert ny-alert--danger" role="alert">
                  <CircleAlert class="ny-icon" aria-hidden="true" />
                  <div>
                    <strong>{errorTitleKo(viewState.error.code)}</strong>
                    <p>{errorHintKo(viewState.error.code)}</p>
                    <p class="ssu-mono">{viewState.error.message} ({viewState.error.code})</p>
                  </div>
                </div>
              {/if}
            </div>
          {/if}
          <DriverSettings
            draft={null}
            base={null}
            activeTab="performance"
            selectedStage={0}
            selectedSlot={0}
            devicePollingHz={0}
            onSelectStage={() => {}}
            onUpdate={() => {}}
          />
        </div>
      </div>
    {/if}
  </main>


  <ProfileBackupSheet
    open={profileOpen}
    {profiles}
    {backups}
    {storageError}
    sessionReady={connected && decoded !== null}
    canRestore={connected && writeEnabled && !busy && !(snapshot?.commitUnknown ?? false)}
    onClose={closePresets}
    onSaveProfile={saveProfile}
    onLoadProfile={requestLoadProfile}
    onDeleteProfile={requestDeleteProfile}
    onExportProfile={exportProfile}
    onImportProfile={importProfile}
    onDownloadBackup={downloadBackup}
    onRestoreBackup={requestRestore}
  />

  <DiagnosticsSheet
    open={diagnosticsOpen}
    {snapshot}
    phase={viewState.phase}
    {busy}
    {snapshots}
    {snapshotStore}
    {mirror}
    {decoded}
    onRefresh={requestRefresh}
    onDisconnect={requestDisconnect}
    onClose={() => (diagnosticsOpen = false)}
  />

  {#if factoryOpen}
    <ConfirmDialog
      open={true}
      title={t('app.factoryTitle')}
      description={t('app.factoryDesc')}
      confirmLabel={t('app.factoryConfirm')}
      danger={true}
      onConfirm={confirmFactoryReset}
      onCancel={() => (factoryOpen = false)}
    />
  {/if}

  {#if restoreConfirm}
    <ConfirmDialog
      open={true}
      title={restoreTitle}
      description={restoreDescription}
      confirmLabel={restoreConfirmLabel}
      danger={true}
      onConfirm={confirmRestore}
      onCancel={() => (restoreConfirm = null)}
    />
  {/if}

  {#if conflictState}
    <ConflictDialog
      open={true}
      conflictFields={conflictState.conflictFields}
      changes={conflictState.changes}
      onRefresh={conflictRefresh}
      onOverwrite={conflictOverwrite}
    />
  {/if}

  {#if cancelConfirmOpen}
    <ConfirmDialog
      open={true}
      title={t('app.cancelChangesTitle')}
      description={readOnlyFallback
        ? t('app.cancelChangesDescReadOnly', { count: dirtyCount })
        : t('app.cancelChangesDesc', { count: dirtyCount })}
      confirmLabel={t('app.cancelChangesConfirm')}
      cancelLabel={t('app.continueEditing')}
      danger={true}
      onConfirm={confirmDiscardChanges}
      onCancel={() => (cancelConfirmOpen = false)}
    />
  {/if}

  {#if disconnectConfirmOpen}
    <ConfirmDialog
      open={true}
      title={t('app.disconnectTitle')}
      description={t('app.disconnectDesc', { count: dirtyCount })}
      confirmLabel={t('app.disconnectConfirm')}
      cancelLabel={t('common.cancel')}
      danger={true}
      onConfirm={confirmDisconnect}
      onCancel={() => (disconnectConfirmOpen = false)}
    />
  {/if}

  {#if pendingProfileLoad}
    <ConfirmDialog
      open={true}
      title={t('app.overwriteTitle')}
      description={t('app.overwriteDesc', { name: pendingProfileLoad.name, count: dirtyCount })}
      confirmLabel={t('app.loadConfirm')}
      cancelLabel={t('common.cancel')}
      danger={true}
      onConfirm={confirmLoadProfile}
      onCancel={() => (pendingProfileLoad = null)}
    />
  {/if}

  {#if pendingDeleteIndex !== null}
    <ConfirmDialog
      open={true}
      title={t('app.deletePresetTitle')}
      description={t('app.deletePresetDesc', { name: pendingDeleteName })}
      confirmLabel={t('app.deleteConfirm')}
      cancelLabel={t('common.cancel')}
      danger={true}
      onConfirm={confirmDeleteProfile}
      onCancel={() => (pendingDeleteIndex = null)}
    />
  {/if}

  {#if refreshConfirmOpen}
    <ConfirmDialog
      open={true}
      title={t('app.refreshTitle')}
      description={t('app.refreshDesc', { count: dirtyCount })}
      confirmLabel={t('app.refreshConfirm')}
      cancelLabel={t('common.cancel')}
      danger={true}
      onConfirm={confirmRefresh}
      onCancel={() => (refreshConfirmOpen = false)}
    />
  {/if}

  {#if revertConfirmOpen}
    <ConfirmDialog
      open={true}
      title={t('app.revertDeviceTitle')}
      description={t('app.revertDeviceDesc', { count: dirtyCount })}
      confirmLabel={t('app.revertDeviceConfirm')}
      cancelLabel={t('common.cancel')}
      danger={true}
      onConfirm={confirmRevertToDevice}
      onCancel={() => (revertConfirmOpen = false)}
    />
  {/if}

  <div
    class="ny-visually-hidden"
    role="status"
    aria-live="polite"
    aria-atomic="true"
  >{toastAnnouncement}</div>
  <div class="ny-toast-region">
    {#each toasts as toast (toast.id)}
      <div
        class="ny-toast"
        role="group"
        data-tone={toast.tone}
        onpointerenter={() => handleToastPointerEnter(toast.id)}
        onpointerleave={() => handleToastPointerLeave(toast.id)}
        onfocusin={() => handleToastFocusIn(toast.id)}
        onfocusout={(event) => handleToastFocusOut(toast.id, event)}
      >
        <div>{toast.message}</div>
        <button
          class="ny-button ny-button--icon"
          type="button"
          aria-label={t('app.dismissToast')}
          onclick={() => dismissToast(toast.id)}
        >
          <X class="ny-icon ny-icon--lg" aria-hidden="true" />
        </button>
      </div>
    {/each}
  </div>
</div>
