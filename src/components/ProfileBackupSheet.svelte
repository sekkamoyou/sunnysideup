<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { Download, FileUp, Plus, Trash, X } from '@lucide/svelte';
  import type { MouseProfileV1, RawBackupV1 } from 'libyolk';
  import { formatDateTime, formatFirmwareVersion } from '../lib/format.js';

  interface Props {
    open: boolean;
    profiles: readonly MouseProfileV1[];
    backups: readonly RawBackupV1[];
    storageError: string | null;
    sessionReady: boolean;
    onClose: () => void;
    onSaveProfile: (name: string) => string | null;
    onLoadProfile: (profile: MouseProfileV1) => void;
    onDeleteProfile: (index: number) => void;
    onExportProfile: (profile: MouseProfileV1) => void;
    onImportProfile: (text: string, fileName: string) => string | null;
    onDownloadBackup: (backup: RawBackupV1) => void;
    onRestoreBackup: (backup: RawBackupV1) => void;
  }

  let {
    open,
    profiles,
    backups,
    storageError,
    sessionReady,
    onClose,
    onSaveProfile,
    onLoadProfile,
    onDeleteProfile,
    onExportProfile,
    onImportProfile,
    onDownloadBackup,
    onRestoreBackup,
  }: Props = $props();

  let dialogEl: HTMLDialogElement | null = $state(null);
  let nameInput: HTMLInputElement | null = $state(null);
  let fileInput: HTMLInputElement | null = $state(null);
  let profileName = $state('');
  let localError = $state<string | null>(null);
  let suppressClose = false;

  $effect(() => {
    const isOpen = open;
    const dialog = dialogEl;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) dialog.showModal();
      queueMicrotask(() => nameInput?.focus());
    } else if (dialog.open) {
      suppressClose = true;
      dialog.close();
    }
  });

  $effect(() => {
    if (!open) {
      localError = null;
      profileName = '';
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

  function save(): void {
    const name = profileName.trim();
    if (!name) {
      localError = '프로필 이름을 입력해 주세요.';
      return;
    }
    const error = onSaveProfile(name);
    if (error) {
      localError = error;
      return;
    }
    localError = null;
    profileName = '';
  }

  async function importFile(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const error = onImportProfile(text, file.name);
      localError = error;
    } catch (error) {
      localError = `파일을 읽지 못했어요: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  function sourceLabel(backup: RawBackupV1): string {
    if (backup.source === 'webhid') return '실물 기기';
    if (backup.source === 'mock') return '가상 기기';
    return '출처 미상';
  }

  function backupFirmware(backup: RawBackupV1): string {
    return backup.firmwareVersion || formatFirmwareVersion(backup.firmwareRaw);
  }
</script>

<dialog
  class="ny-sheet"
  aria-labelledby="profile-sheet-title"
  aria-describedby="profile-sheet-desc"
  bind:this={dialogEl}
  onclose={handleClose}
>
  <div class="ssu-sheet-head">
    <div class="ny-stack ssu-stack-tight">
      <h2 id="profile-sheet-title" class="ny-section-title">프로필 · 백업</h2>
      <p id="profile-sheet-desc" class="ny-caption">
        자주 쓰는 설정은 프로필로 저장하고, 마우스에서 읽은 원본 설정은 백업으로 보관해요.
      </p>
    </div>
    <button class="ny-button ny-button--icon" type="button" aria-label="프로필 · 백업 닫기" onclick={close}>
      <X class="ny-icon" aria-hidden="true" />
    </button>
  </div>

  <div class="ny-overlay-body ny-stack">
    {#if storageError}
      <div class="ny-alert ny-alert--warn">
        <div>
          <strong>저장소를 읽는 중 문제가 있었어요</strong>
          <p>{storageError}</p>
        </div>
      </div>
    {/if}
    {#if localError}
      <div class="ny-alert ny-alert--danger" role="alert">
        <div>
          <strong>저장하지 못했어요</strong>
          <p>{localError}</p>
        </div>
      </div>
    {/if}

    <section class="ny-stack" aria-labelledby="profiles-title">
      <div class="ny-stack ssu-stack-tight">
        <h3 id="profiles-title" class="ny-feed-title">로컬 프로필</h3>
        <p class="ny-caption">지금 초안을 이름 붙여 저장하거나, 저장해 둔 프로필을 초안으로 불러와요.</p>
      </div>

      <div class="ssu-inline-form">
        <label class="ny-field ssu-grow" for="profile-name">
          <span class="ny-field__label">프로필 이름</span>
          <input
            id="profile-name"
            class="ny-input"
            type="text"
            placeholder="예: FPS 4K"
            bind:this={nameInput}
            bind:value={profileName}
            disabled={!sessionReady}
          />
        </label>
        <button
          class="ny-button ny-button--secondary"
          type="button"
          onclick={save}
          disabled={!sessionReady || profileName.trim().length === 0}
        >
          <Plus class="ny-icon" aria-hidden="true" />
          초안 저장
        </button>
      </div>
      {#if !sessionReady}
        <p class="ny-field__hint">마우스를 연결한 뒤 지금 초안을 프로필로 저장할 수 있어요.</p>
      {/if}

      <div class="ny-actions">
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
          JSON 가져오기
        </button>
      </div>

      {#if profiles.length === 0}
        <div class="ny-empty">
          <strong>저장한 프로필이 없어요</strong>
          <p>설정을 바꾼 뒤 이름을 붙여 저장해 보세요.</p>
        </div>
      {:else}
        <ul class="ny-list--compact" aria-label="로컬 프로필 목록">
          {#each profiles as profile, index (profile.createdAt + profile.name + index)}
            <li class="ny-list-row ny-list-row--top">
              <div>
                <strong>{profile.name}</strong>
                <p class="ny-caption">{formatDateTime(Date.parse(profile.createdAt) || Date.now())}</p>
              </div>
              <div class="ny-actions">
                <button
                  class="ny-button ny-button--secondary ny-button--sm"
                  type="button"
                  disabled={!sessionReady}
                  onclick={() => onLoadProfile(profile)}
                >
                  불러오기
                </button>
                <button
                  class="ny-button ny-button--outline ny-button--sm"
                  type="button"
                  onclick={() => onExportProfile(profile)}
                >
                  <Download class="ny-icon ny-icon--sm" aria-hidden="true" />
                  내보내기
                </button>
                <button
                  class="ny-button ny-button--subtle ny-button--sm"
                  type="button"
                  onclick={() => onDeleteProfile(index)}
                >
                  <Trash class="ny-icon ny-icon--sm" aria-hidden="true" />
                  삭제
                </button>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <hr class="ny-divider" />

    <section class="ny-stack" aria-labelledby="backups-title">
      <div class="ny-stack ssu-stack-tight">
        <h3 id="backups-title" class="ny-feed-title">원본 백업</h3>
        <p class="ny-caption">
          마우스에서 읽은 설정 원본을 출처와 펌웨어별로 보관해요. 복원 전에는 꼭 한 번 더 확인해요.
        </p>
      </div>

      {#if backups.length === 0}
        <div class="ny-empty">
          <strong>저장된 원본 백업이 없어요</strong>
          <p>마우스를 연결하면 지금 설정이 자동으로 첫 백업으로 추가돼요.</p>
        </div>
      {:else}
        <ul class="ny-list--compact" aria-label="원본 백업 목록">
          {#each backups as backup (backup.id ?? backup.sha256 + backup.createdAt)}
            <li class="ny-list-row ny-list-row--top">
              <div>
                <strong>{sourceLabel(backup)} · {backupFirmware(backup)}</strong>
                <p class="ny-caption">
                  {backup.createdAt ? formatDateTime(backup.createdAt) : '시각 정보 없음'} · SHA-256
                  <span class="ssu-mono">{backup.sha256.slice(0, 8)}</span>
                </p>
              </div>
              <div class="ny-actions">
                <button
                  class="ny-button ny-button--outline ny-button--sm"
                  type="button"
                  onclick={() => onDownloadBackup(backup)}
                >
                  <Download class="ny-icon ny-icon--sm" aria-hidden="true" />
                  JSON
                </button>
                <button
                  class="ny-button ny-button--secondary ny-button--sm"
                  type="button"
                  disabled={!sessionReady}
                  onclick={() => onRestoreBackup(backup)}
                >
                  복원
                </button>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>

  <div class="ny-actions ssu-sheet-footer">
    <button class="ny-button ny-button--secondary" type="button" onclick={close}>닫기</button>
  </div>
</dialog>
