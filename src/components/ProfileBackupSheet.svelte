<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { Download, Ellipsis, FileUp, Plus, X } from '@lucide/svelte';
  import { tick } from 'svelte';
  import type { MouseProfileV1, RawBackupV1, SessionSource } from 'libyolk';
  import { formatBackupDate, formatFirmwareVersion } from '../lib/format.js';
  import { MOUSE_LED_COLORS } from '../lib/design-vectors.js';
  import { formatNumber, t } from '../lib/i18n.js';
  import { MAX_SNAPSHOT_FILE_BYTES } from '../lib/snapshot-import.js';

  interface Props {
    open: boolean;
    profiles: readonly MouseProfileV1[];
    backups: readonly RawBackupV1[];
    storageError: string | null;
    sessionReady: boolean;
    canRestore?: boolean;
    currentSource?: SessionSource | null;
    startInSave?: boolean;
    onClose: () => void;
    onSaveProfile: (name: string) => string | null | Promise<string | null>;
    onLoadProfile: (profile: MouseProfileV1) => void;
    onDeleteProfile: (index: number) => void;
    onExportProfile: (profile: MouseProfileV1) => void;
    onImportProfile: (text: string, fileName: string) => string | null | Promise<string | null>;
    onDownloadBackup: (backup: RawBackupV1) => void;
    onRestoreBackup: (backup: RawBackupV1) => void;
    onDeleteBackup?: (backup: RawBackupV1) => void | Promise<void>;
  }

  let {
    open,
    profiles,
    backups,
    storageError,
    sessionReady,
    canRestore,
    currentSource = null,
    startInSave = false,
    onClose,
    onSaveProfile,
    onLoadProfile,
    onDeleteProfile,
    onExportProfile,
    onImportProfile,
    onDownloadBackup,
    onRestoreBackup,
    onDeleteBackup = () => {},
  }: Props = $props();

  let dialogEl: HTMLDialogElement | null = $state(null);
  let nameInput: HTMLInputElement | null = $state(null);
  let fileInput: HTMLInputElement | null = $state(null);
  let saveButton: HTMLButtonElement | null = $state(null);
  let closeButton: HTMLButtonElement | null = $state(null);
  let profileName = $state('');
  let localError = $state<string | null>(null);
  let showSaveForm = $state(false);
  let saving = $state(false);
  let openMenuIndex = $state<number | null>(null);
  let suppressClose = false;

  const restoreAllowed = $derived(canRestore ?? sessionReady);

  $effect(() => {
    const isOpen = open;
    const dialog = dialogEl;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) dialog.showModal();
      const focusTarget = showSaveForm ? null : saveButton && !saveButton.disabled ? saveButton : closeButton;
      focusTarget?.focus();
    } else if (dialog.open) {
      suppressClose = true;
      dialog.close();
    }
  });

  $effect(() => {
    if (!open) {
      showSaveForm = false;
      localError = null;
      profileName = '';
      openMenuIndex = null;
      return;
    }
    if (startInSave && sessionReady) {
      showSaveForm = true;
    }
  });

  $effect(() => {
    if (open && showSaveForm) {
      queueMicrotask(() => nameInput?.focus());
    }
  });

  function close(): void {
    suppressClose = true;
    dialogEl?.close();
    onClose();
  }

  function handleClose(): void {
    if (suppressClose) {
      suppressClose = false;
      return;
    }
    if (open) onClose();
  }

  function beginSave(): void {
    if (!sessionReady) return;
    localError = null;
    showSaveForm = true;
  }

  function cancelSave(): void {
    showSaveForm = false;
    localError = null;
    profileName = '';
  }

  async function save(): Promise<void> {
    if (saving) return;
    const name = profileName.trim();
    if (!name) {
      localError = t('preset.nameRequired');
      return;
    }
    saving = true;
    try {
      localError = await onSaveProfile(name);
      if (localError) return;
      profileName = '';
      showSaveForm = false;
    } catch {
      localError = t('app.savePresetFailed');
    } finally {
      saving = false;
    }
  }

  function handleSaveSubmit(event: SubmitEvent): void {
    event.preventDefault();
    void save();
  }

  async function importFile(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > MAX_SNAPSHOT_FILE_BYTES) {
      localError = t('preset.fileTooLarge');
      return;
    }
    try {
      const text = await file.text();
      localError = await onImportProfile(text, file.name);
    } catch (error) {
      localError = t('preset.fileReadFailed', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  function presetMeta(profile: MouseProfileV1): { text: string; color: string } {
    const patch = profile.patch;
    const activeRaw = patch.activeStageIndex;
    const activeIndex = typeof activeRaw === 'number' && activeRaw >= 0 && activeRaw <= 3 ? activeRaw : 0;
    let stage: { xySplit?: boolean; x?: number; y?: number } | undefined;
    const stages = patch.cpiStages;
    if (Array.isArray(stages)) {
      stage = stages[activeIndex];
    } else if (stages && typeof stages === 'object') {
      stage = (stages as Readonly<Record<number, { xySplit?: boolean; x?: number; y?: number } | undefined>>)[
        activeIndex
      ];
    }
    let cpiText = '—';
    if (typeof stage?.x === 'number') {
      cpiText =
        stage.xySplit === true && typeof stage.y === 'number'
          ? `${formatNumber(stage.x)} × ${formatNumber(stage.y)}`
          : formatNumber(stage.x);
    }
    const pollingText =
      typeof patch.pollingHz === 'number'
        ? t('common.hz', { value: formatNumber(patch.pollingHz) })
        : patch.glassMode === true
          ? t('preset.pollingLocked')
          : '—';
    return {
      text: t('preset.meta', { n: activeIndex + 1, cpi: cpiText, polling: pollingText }),
      color: MOUSE_LED_COLORS[activeIndex] ?? MOUSE_LED_COLORS[0],
    };
  }

  function backupFirmware(backup: RawBackupV1): string {
    return backup.firmwareVersion || formatFirmwareVersion(backup.firmwareRaw);
  }

  function backupSourceLabel(backup: RawBackupV1): string {
    if (backup.source === 'mock') return t('preset.sourceVirtual');
    if (backup.source === 'webhid') return t('preset.sourceHardware');
    return t('preset.sourceUnknown');
  }

  function backupDeleteLabel(backup: RawBackupV1, fw: string): string {
    return t('preset.deleteBackupAria', {
      fw,
      source: backupSourceLabel(backup),
      stamp: backup.createdAt ? formatBackupDate(backup.createdAt) : t('preset.noTimestamp'),
      sha: backup.sha256.slice(0, 8),
    });
  }

  // `source` is self-declared JSON metadata for accidental-misuse prevention,
  // not cryptographic proof of origin. Real sessions only restore hardware backups.
  function backupBlockedOnHardware(backup: RawBackupV1): boolean {
    return currentSource === 'webhid' && backup.source !== 'webhid';
  }

  async function deleteBackupAt(backup: RawBackupV1, index: number): Promise<void> {
    await onDeleteBackup(backup);
    await tick();
    const rows = dialogEl
      ? [...dialogEl.querySelectorAll<HTMLElement>('.ssu-backup-row')]
      : [];
    if (rows.length === 0) {
      (closeButton ?? dialogEl?.querySelector<HTMLButtonElement>('button'))?.focus();
      return;
    }
    const targetRow = rows[Math.min(index, rows.length - 1)];
    const targetButton =
      targetRow?.querySelector<HTMLButtonElement>('button') ??
      dialogEl?.querySelector<HTMLButtonElement>('button');
    targetButton?.focus();
  }

  function togglePresetMenu(index: number): void {
    if (openMenuIndex === index) {
      openMenuIndex = null;
      return;
    }
    openMenuIndex = index;
    void tick().then(() => {
      const firstItem = dialogEl?.querySelector<HTMLButtonElement>(
        `#preset-menu-${index} [role="menuitem"]`,
      );
      firstItem?.focus();
    });
  }

  function closePresetMenu(restoreFocus = false, index?: number): void {
    const current = index ?? openMenuIndex;
    openMenuIndex = null;
    if (restoreFocus && current !== null) {
      queueMicrotask(() => {
        dialogEl
          ?.querySelector<HTMLButtonElement>(`[data-preset-menu-button="${current}"]`)
          ?.focus();
      });
    }
  }

  function onWindowPointerDown(event: PointerEvent): void {
    if (openMenuIndex === null) return;
    const target = event.target;
    if (target instanceof Element && target.closest('.ssu-preset-menu-anchor')) return;
    closePresetMenu(false);
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && openMenuIndex !== null) {
      event.preventDefault();
      event.stopPropagation();
      closePresetMenu(true);
    }
  }
</script>

<svelte:window onpointerdown={onWindowPointerDown} onkeydown={onWindowKeydown} />

<dialog
  class="ny-sheet ssu-sheet--presets"
  aria-labelledby="profile-sheet-title"
  bind:this={dialogEl}
  onclose={handleClose}
>
  <div class="ssu-sheet-head ssu-preset-head">
    <h2 id="profile-sheet-title" class="ssu-card-title">{t('preset.title')}</h2>
    <button
      class="ny-button ny-button--subtle ny-button--icon ssu-sheet-close"
      type="button"
      aria-label={t('preset.closeAria')}
      bind:this={closeButton}
      onclick={close}
    >
      <X class="ny-icon ny-icon--lg" aria-hidden="true" />
    </button>
  </div>

  <div class="ssu-preset-body">
    {#if storageError}
      <div class="ny-alert ny-alert--warn">
        <div>
          <strong>{t('preset.storageErrorTitle')}</strong>
          <p>{storageError}</p>
        </div>
      </div>
    {/if}
    {#if localError}
      <div class="ny-alert ny-alert--danger" role="alert">
        <div>
          <strong>{t('preset.saveErrorTitle')}</strong>
          <p>{localError}</p>
        </div>
      </div>
    {/if}

    <button
      class="ny-button ssu-preset-save-btn"
      type="button"
      bind:this={saveButton}
      disabled={!sessionReady}
      onclick={beginSave}
    >
      <Plus class="ny-icon" aria-hidden="true" />
      {t('preset.saveCurrent')}
    </button>
    {#if showSaveForm}
      <form class="ssu-preset-save-form" onsubmit={handleSaveSubmit}>
        <label class="ny-field ssu-grow" for="profile-name">
          <span class="ny-field__label">{t('preset.nameLabel')}</span>
          <input
            id="profile-name"
            class="ny-input"
            disabled={saving}
            type="text"
            placeholder={t('preset.namePlaceholder')}
            bind:this={nameInput}
            bind:value={profileName}
          />
        </label>
        <div class="ny-actions">
          <button class="ny-button ny-button--secondary ny-button--sm" type="button" disabled={saving} onclick={cancelSave}>
            {t('common.cancel')}
          </button>
          <button class="ny-button ny-button--sm" type="submit" disabled={saving}>{t('common.save')}</button>
        </div>
      </form>
    {/if}

    {#if profiles.length === 0}
      <div class="ny-empty ssu-preset-empty">
        <strong>{t('preset.emptyTitle')}</strong>
        <p>{t('preset.emptyBody')}</p>
      </div>
    {:else}
      <ul class="ssu-preset-list" aria-label={t('preset.listAria')}>
        {#each profiles as profile, index (profile.createdAt + profile.name + index)}
          {@const meta = presetMeta(profile)}
          <li class="ssu-preset-row">
            <div class="ssu-preset-text">
              <strong class="ssu-preset-name">{profile.name}</strong>
              <span class="ssu-preset-meta">
                <span class="ssu-preset-led" style={`background:${meta.color}`} aria-hidden="true"></span>
                <span>{meta.text}</span>
              </span>
            </div>
            <div class="ssu-preset-actions">
              <button
                class="ny-button ny-button--subtle ny-button--sm"
                type="button"
                disabled={!sessionReady}
                onclick={() => onLoadProfile(profile)}
              >
                {t('preset.load')}
              </button>
              <div class="ny-menu-anchor ssu-preset-menu-anchor">
                <button
                  class="ny-button ny-button--subtle ny-button--icon ssu-preset-menu-btn"
                  type="button"
                  aria-label={t('preset.menuAria', { name: profile.name })}
                  aria-haspopup="menu"
                  aria-expanded={openMenuIndex === index}
                  aria-controls={`preset-menu-${index}`}
                  data-preset-menu-button={index}
                  onclick={() => togglePresetMenu(index)}
                >
                  <Ellipsis class="ny-icon" aria-hidden="true" />
                </button>
                {#if openMenuIndex === index}
                  <div
                    class="ny-menu ny-menu--end ny-material--veil ssu-preset-menu"
                    id={`preset-menu-${index}`}
                    role="menu"
                    tabindex="-1"
                    aria-label={t('preset.menuAria', { name: profile.name })}
                  >
                    <button
                      class="ny-menu-item"
                      role="menuitem"
                      tabindex="-1"
                      type="button"
                      onclick={() => {
                        closePresetMenu(false);
                        onExportProfile(profile);
                      }}
                    >
                      {t('preset.export')}
                    </button>
                    <button
                      class="ny-menu-item ny-menu-item--danger"
                      role="menuitem"
                      tabindex="-1"
                      type="button"
                      onclick={() => {
                        closePresetMenu(false, index);
                        onDeleteProfile(index);
                      }}
                    >
                      {t('common.delete')}
                    </button>
                  </div>
                {/if}
              </div>
            </div>
          </li>
        {/each}
      </ul>
    {/if}

    <div class="ssu-preset-import-row">
      <input
        class="ny-visually-hidden"
        type="file"
        accept=".json,application/json"
        bind:this={fileInput}
        onchange={importFile}
        tabindex="-1"
        aria-hidden="true"
      />
      <button
        class="ny-button ny-button--outline ny-button--sm"
        type="button"
        onclick={() => fileInput?.click()}
      >
        <FileUp class="ny-icon ny-icon--sm" aria-hidden="true" />
        {t('preset.importJson')}
      </button>
    </div>

    <section class="ssu-backup-section" aria-labelledby="backups-title">
      <h3 id="backups-title" class="ssu-backup-legend">{t('preset.backupsTitle')}</h3>
      {#if backups.length === 0}
        <div class="ny-empty ssu-preset-empty">
          <strong>{t('preset.backupsEmptyTitle')}</strong>
          <p>{t('preset.backupsEmptyBody')}</p>
        </div>
      {:else}
        <ul class="ssu-preset-list" aria-label={t('preset.backupsListAria')}>
          {#each backups as backup, index (backup.id ?? backup.sha256 + backup.createdAt)}
            {@const fw = backupFirmware(backup)}
            {@const blockedSource = backupBlockedOnHardware(backup)}
            <li class="ssu-preset-row ssu-backup-row">
              <div class="ssu-preset-text">
                <div class="ssu-backup-heading">
                  <strong class="ssu-preset-name">OP1 8K v2</strong>
                  <span
                    class="ny-badge ssu-backup-source"
                    class:ny-badge--warn={backup.source !== 'webhid'}
                    data-backup-source={backup.source ?? 'unknown'}
                  >{backupSourceLabel(backup)}</span>
                </div>
                <span class="ssu-preset-meta">
                  {t('preset.backupMeta', {
                    date: backup.createdAt ? formatBackupDate(backup.createdAt) : t('preset.noTimestamp'),
                    fw,
                  })}
                </span>
              </div>
              <div class="ssu-preset-actions">
                <button
                  class="ny-button ny-button--outline ny-button--sm"
                  type="button"
                  onclick={() => onDownloadBackup(backup)}
                >
                  <Download class="ny-icon ny-icon--sm" aria-hidden="true" />
                  {t('preset.download')}
                </button>
                <button
                  class="ny-button ny-button--secondary ny-button--sm"
                  type="button"
                  disabled={!sessionReady || !restoreAllowed || blockedSource}
                  title={blockedSource ? t('preset.restoreSourceBlocked') : undefined}
                  onclick={() => onRestoreBackup(backup)}
                >
                  {t('preset.restore')}
                </button>
                <button
                  class="ny-button ny-button--subtle ny-button--sm"
                  type="button"
                  aria-label={backupDeleteLabel(backup, fw)}
                  onclick={() => void deleteBackupAt(backup, index)}
                >
                  {t('common.delete')}
                </button>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
</dialog>
