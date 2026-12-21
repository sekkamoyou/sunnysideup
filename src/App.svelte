<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { X } from '@lucide/svelte';
  import {
    createMouseProfile,
    isYolkError,
    parseMouseProfile,
    type ConfigPatch,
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
  restoreOutcomeNotice,
} from './lib/errors.js';
  import {
    applyActionToSlot,
    applyLeftHandedToggle,
    applyPatchToDraft,
    buildPatchFromDraft,
    buildProfilePatchFromDraft,
    cloneDraft,
    draftFromDecoded,
    isDraftLeftHanded,
    isOnlyLeftClickSlot,
    type DriverDraft,
  } from './lib/driver-draft.js';
  import { buttonSlotShortLabelKo } from './lib/format.js';
  import AppHeader from './components/AppHeader.svelte';
  import LandingPanel from './components/LandingPanel.svelte';
  import MouseDiagram from './components/MouseDiagram.svelte';
  import DriverSettings from './components/DriverSettings.svelte';
  import ButtonMappingSheet from './components/ButtonMappingSheet.svelte';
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
  let selectedSlot = $state<number | null>(null);
  let mappingSlot = $state<number | null>(null);
  let profileOpen = $state(false);
  let diagnosticsOpen = $state(false);
  let factoryOpen = $state(false);
  let restoreConfirm = $state<RestoreConfirmState | null>(null);
  let conflictState = $state<ConflictState | null>(null);
  let applyInFlight = $state(false);
  let toasts = $state<ToastItem[]>([]);
  let toastAnnouncement = $state('');
  let toastSeq = 0;
  let lastMirrorKey = '';
  let lastAutoBackupKey = '';
  let beforeUnloadHandler: ((event: BeforeUnloadEvent) => void) | null = null;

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
  const connected = $derived(snapshot !== null && mirror !== null && decoded !== null);
  const busy = $derived(viewState.phase === 'requesting' || viewState.phase === 'connecting');
  const capabilities = $derived(snapshot?.capabilities ?? null);
  const readOnlyPreview = $derived(source === 'webhid');
  const leftHanded = $derived(draft ? isDraftLeftHanded(draft) : false);
  const dirtyInfo = $derived(
    draft && decoded
      ? buildPatchFromDraft(decoded, draft)
      : { patch: {} as ConfigPatch, changes: [] as { readonly id: string; readonly label: string }[] },
  );
  const dirty = $derived(dirtyInfo.changes.length > 0);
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

  const canApply = $derived(
    capabilities?.writeEnabled === true && !applyInFlight && !(snapshot?.commitUnknown ?? false) && !busy,
  );
  const applyBlockHint = $derived.by(() => {
    if (!capabilities) return '마우스 정보를 불러오는 중이에요.';
    if (snapshot?.commitUnknown) return '마우스에서 다시 읽어 실제 설정을 확인한 뒤 적용할 수 있어요.';
    if (!capabilities.writeEnabled) {
      return readOnlyPreview
        ? '실물 마우스는 읽기 전용 미리보기 모드예요.'
        : '지금은 적용할 수 없어요.';
    }
    return '';
  });

  const mappingButton = $derived(
    mappingSlot !== null && draft
      ? (draft.buttons.find((button) => button.slot === mappingSlot) ?? null)
      : null,
  );
  const mappingOnlyLeftClick = $derived(
    mappingSlot !== null && draft ? isOnlyLeftClickSlot(draft, mappingSlot) : false,
  );

  $effect(() => {
    applyTheme(theme);
  });

  $effect(() => {
    const key = mirrorKey;
    if (!mirror || !decoded || !key) {
      draft = null;
      lastMirrorKey = '';
      return;
    }
    if (key !== lastMirrorKey) {
      lastMirrorKey = key;
      draft = draftFromDecoded(decoded);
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
      addToast('danger', write.error ?? '백업을 저장하지 못했어요.');
    }
  });

  onMount(() => {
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
      if (applyInFlight) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnloadHandler);
    return () => {
      if (beforeUnloadHandler) window.removeEventListener('beforeunload', beforeUnloadHandler);
      unsubscribeSession();
      unsubscribeSnapshots();
      void sessionStore.destroy();
    };
  });

  function addToast(tone: ToastItem['tone'], message: string): void {
    toastSeq += 1;
    toastAnnouncement = message;
    toasts = [...toasts, { id: toastSeq, tone, message }];
  }

  function dismissToast(id: number): void {
    const remaining = toasts.filter((toast) => toast.id !== id);
    toasts = remaining;
    if (remaining.length === 0) toastAnnouncement = '';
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

  async function disconnect(): Promise<void> {
    if (busy || !snapshot) return;
    mappingSlot = null;
    selectedSlot = null;
    await sessionStore.disconnect();
  }

  function revertDraft(): void {
    if (decoded) draft = draftFromDecoded(decoded);
  }

  function openMapping(slot: number): void {
    selectedSlot = slot;
    mappingSlot = slot;
  }

  function handleMappingApply(action: Parameters<typeof applyActionToSlot>[2]): void {
    if (mappingSlot === null || !draft) return;
    draft = applyActionToSlot(draft, mappingSlot, action);
    mappingSlot = null;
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
    if (!draft || !decoded || !mirror || !snapshot || applyInFlight) return;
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
        addToast('warn', '연결이 바뀌어 적용 결과를 반영하지 않았어요.');
        return;
      }
      if (result.outcome === 'no-op') {
        addToast('info', '바꾼 내용이 없어 적용하지 않았어요.');
      } else if (result.outcome === 'verified') {
        addToast('ok', '마우스에 설정을 적용했어요.');
      } else {
        const parts: string[] = [];
        if (result.requestedFieldDiffs.length > 0) parts.push(`요청한 항목 ${result.requestedFieldDiffs.length}개`);
        if (result.preservedAreaDiffs.length > 0) parts.push(`보존 영역 ${result.preservedAreaDiffs.length}개`);
        addToast(
          'danger',
          `적용 후 값이 일부 달라요 (${parts.join(' · ')}). 마우스에서 다시 읽어 확인해 주세요.`,
        );
      }
    } catch (error) {
      if (!sameSession(sessionBefore, generationBefore)) {
        addToast('warn', '연결이 바뀌어 적용을 멈췄어요.');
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
    if (decoded) draft = draftFromDecoded(decoded);
    addToast('info', '마우스 설정을 새로 불러왔어요.');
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
        addToast('warn', '연결이 바뀌어 적용 결과를 반영하지 않았어요.');
        return;
      }
      addToast(
        result.outcome === 'verified' ? 'ok' : 'warn',
        result.outcome === 'verified'
          ? '내 편집 내용으로 마우스에 적용했어요.'
          : '적용 후 값이 일부 달라요. 마우스에서 다시 읽어 확인해 주세요.',
      );
    } catch (error) {
      if (!sameSession(sessionBefore, generationBefore)) {
        addToast('warn', '연결이 바뀌어 적용을 멈췄어요.');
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

  async function confirmFactoryReset(): Promise<void> {
    factoryOpen = false;
    if (applyInFlight) return;
    const sessionBefore = sessionStore.activeSession;
    const generationBefore = viewState.session?.generation ?? -1;
    applyInFlight = true;
    try {
      const result = await sessionStore.factoryReset();
      if (!sameSession(sessionBefore, generationBefore)) {
        addToast('warn', '연결이 바뀌어 초기화 결과를 반영하지 않았어요.');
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
    if (!current || applyInFlight) return;
    const sessionBefore = sessionStore.activeSession;
    const generationBefore = viewState.session?.generation ?? -1;
    applyInFlight = true;
    try {
      const result = await sessionStore.restoreRawBackup(current.backup, {
        allowPreservedDiff: current.mode === 'preserved',
      });
      if (!sameSession(sessionBefore, generationBefore)) {
        addToast('warn', '연결이 바뀌어 복원 결과를 반영하지 않았어요.');
        return;
      }
      const notice = restoreOutcomeNotice(result);
      addToast(notice.tone, notice.message);
    } catch (error) {
      if (!sameSession(sessionBefore, generationBefore)) {
        addToast('warn', '연결이 바뀌어 복원을 멈췄어요.');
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

  function saveProfile(name: string): string | null {
    if (!draft) return '연결된 초안이 없어요.';
    let profile: MouseProfileV1;
    try {
      profile = createMouseProfile(name, buildProfilePatchFromDraft(draft));
    } catch (error) {
      return applyErrorToastMessage(error);
    }
    const next = [...profiles, profile];
    const write = writeProfileList(next);
    if (!write.ok) return write.error ?? '프로필을 저장하지 못했어요.';
    profiles = next;
    addToast('ok', `‘${name}’ 프로필을 저장했어요.`);
    return null;
  }

  function loadProfile(profile: MouseProfileV1): void {
    if (!decoded) return;
    try {
      draft = applyPatchToDraft(decoded, profile.patch);
      addToast('info', `‘${profile.name}’ 프로필을 초안에 불러왔어요. 아직 마우스에는 쓰지 않았어요.`);
    } catch (error) {
      addToast('danger', applyErrorToastMessage(error));
    }
  }

  function deleteProfile(index: number): void {
    const next = removeProfileAt(profiles, index);
    const write = writeProfileList(next);
    if (!write.ok) {
      addToast('danger', write.error ?? '프로필을 삭제하지 못했어요.');
      return;
    }
    profiles = [...next];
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
    if (!write.ok) return write.error ?? '프로필을 저장하지 못했어요.';
    profiles = next;
    addToast('ok', `${fileName}에서 ‘${profile.name}’ 프로필을 가져왔어요.`);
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
      addToast('danger', `파일을 만들지 못했어요: ${error instanceof Error ? error.message : String(error)}`);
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
    restoreConfirm?.mode === 'preserved' ? '보존 영역이 다른 백업이에요' : '원본 백업을 복원할까요?',
  );
  const restoreDescription = $derived.by(() => {
    if (!restoreConfirm) return '';
    const backup = restoreConfirm.backup;
    const fw = backup.firmwareVersion || formatRawFirmwareVersion(backup.firmwareRaw);
    if (restoreConfirm.mode === 'preserved') {
      return `백업과 마우스의 보존 영역 ${restoreConfirm.offsets.length}곳이 달라요(오프셋 ${restoreConfirm.offsets.join(', ')}). 이대로 복원하면 지금 마우스의 보존 값도 백업 값으로 바뀌어요. 계속할까요?`;
    }
    return `저장된 ${fw} 원본 백업을 마우스에 복원해요. 현재 마우스 설정은 이 백업으로 바뀝니다.`;
  });
  const restoreConfirmLabel = $derived(
    restoreConfirm?.mode === 'preserved' ? '그대로 복원' : '백업 복원',
  );
</script>

<div class="ssu-shell ny-material--ground" data-material={solid ? 'solid' : undefined}>
  <AppHeader
    state={viewState}
    {theme}
    {solid}
    onToggleTheme={toggleTheme}
    onStartVirtual={startVirtual}
    onConnectReal={connectReal}
    onRefresh={refreshRead}
    onDisconnect={disconnect}
    onOpenProfiles={() => (profileOpen = true)}
    onOpenDiagnostics={() => (diagnosticsOpen = true)}
    onToggleSolid={toggleSolid}
    onRequestFactoryReset={() => (factoryOpen = true)}
  />

  <main class="ssu-main" class:ssu-main--dirty={connected && dirty}>
    {#if !connected || !snapshot || !mirror || !decoded || !draft}
      <LandingPanel
        webHidSupported={viewState.webHidSupported}
        phase={viewState.phase}
        error={viewState.error}
        pending={pendingView}
        onConnectReal={connectReal}
        onStartVirtual={startVirtual}
      />
    {:else}
      <div class="ssu-driver-grid">
        <MouseDiagram
          {draft}
          selectedSlot={selectedSlot}
          {leftHanded}
          onSelectButton={(slot) => (selectedSlot = slot)}
          onOpenMapping={openMapping}
          onToggleLeftHanded={handleLeftHandedToggle}
        />

        <div class="ssu-workspace-main ny-stack">
          {#if snapshot.commitUnknown}
            <div class="ny-alert ny-alert--warn" role="alert">
              <div class="ny-stack ssu-stack-tight">
                <strong>마지막 적용 결과를 확인하지 못했어요</strong>
                <p>
                  마우스 상태가 바뀌었을 수 있어요. 설정을 더 바꾸기 전에 마우스에서 다시 읽어 실제 값을 확인해
                  주세요.
                </p>
                <div class="ny-actions">
                  <button
                    class="ny-button ny-button--secondary ny-button--sm"
                    type="button"
                    onclick={refreshRead}
                    disabled={busy}
                  >
                    마우스에서 다시 읽기
                  </button>
                </div>
              </div>
            </div>
          {/if}

          {#if mirror.stale}
            <div class="ny-alert ny-alert--warn">
              <div class="ny-stack ssu-stack-tight">
                <strong>실시간 이벤트가 도착했어요</strong>
                <p>
                  마지막으로 읽은 설정이 실제 마우스 상태와 다를 수 있어요. 다시 읽어 최신 값으로 맞춰 주세요.
                </p>
                <div class="ny-actions">
                  <button
                    class="ny-button ny-button--secondary ny-button--sm"
                    type="button"
                    onclick={refreshRead}
                    disabled={busy}
                  >
                    다시 읽기
                  </button>
                </div>
              </div>
            </div>
          {/if}

          <DriverSettings
            {draft}
            base={decoded}
            readOnlyPreview={readOnlyPreview}
            onUpdate={updateDraft}
          />
        </div>
      </div>
    {/if}
  </main>

  {#if connected && draft && dirty}
    <div class="ssu-apply-bar" role="region" aria-label="적용할 변경 사항">
      <div class="ssu-apply-bar__inner">
        <div class="ssu-apply-bar__summary">
          <strong class="ny-card-title">변경된 항목 {dirtyInfo.changes.length}개</strong>
          <span class="ny-caption">{lines.join(' · ')}</span>
        </div>
        <div class="ssu-apply-bar__actions">
          {#if applyBlockHint}
            <span class="ny-field__hint">{applyBlockHint}</span>
          {/if}
          <div class="ny-actions">
            <button
              class="ny-button ny-button--secondary"
              type="button"
              onclick={revertDraft}
              disabled={applyInFlight}
            >
              되돌리기
            </button>
            <button
              class="ny-button"
              type="button"
              onclick={handleApply}
              disabled={!canApply}
              aria-busy={applyInFlight}
            >
              <span class="ny-button__label">마우스에 적용</span>
              {#if applyInFlight}
                <span class="ny-spinner" aria-hidden="true"></span>
                <span class="ny-visually-hidden">적용하는 중</span>
              {/if}
            </button>
          </div>
        </div>
      </div>
    </div>
  {/if}

  <ButtonMappingSheet
    open={mappingSlot !== null}
    slot={mappingSlot}
    slotLabel={mappingSlot !== null ? buttonSlotShortLabelKo(mappingSlot) : ''}
    currentAction={mappingButton?.action ?? null}
    onlyLeftClickSlot={mappingOnlyLeftClick}
    onApply={handleMappingApply}
    onClose={() => (mappingSlot = null)}
  />

  <ProfileBackupSheet
    open={profileOpen}
    {profiles}
    {backups}
    {storageError}
    sessionReady={connected && decoded !== null}
    onClose={() => (profileOpen = false)}
    onSaveProfile={saveProfile}
    onLoadProfile={loadProfile}
    onDeleteProfile={deleteProfile}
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
    onRefresh={refreshRead}
    onDisconnect={disconnect}
    onClose={() => (diagnosticsOpen = false)}
  />

  {#if factoryOpen}
    <ConfirmDialog
      open={true}
      title="공장 초기화할까요?"
      description="마우스 설정을 공장 초기 상태로 되돌려요. 브라우저에 저장된 프로필과 백업은 그대로 남아요."
      confirmLabel="공장 초기화"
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

  <div
    class="ny-visually-hidden"
    role="status"
    aria-live="polite"
    aria-atomic="true"
  >{toastAnnouncement}</div>
  <div class="ny-toast-region">
    {#each toasts as toast (toast.id)}
      <div class="ny-toast ssu-toast ssu-toast--{toast.tone}">
        <span>{toast.message}</span>
        <button
          class="ny-button ny-button--icon"
          type="button"
          aria-label="알림 닫기"
          onclick={() => dismissToast(toast.id)}
        >
          <X class="ny-icon" aria-hidden="true" />
        </button>
      </div>
    {/each}
  </div>
</div>
