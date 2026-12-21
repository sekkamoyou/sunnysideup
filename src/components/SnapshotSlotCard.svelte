<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { Download, FileUp, Trash } from '@lucide/svelte';
  import type { SnapshotRecord, SnapshotSlot } from '../lib/snapshot-store.js';
  import { formatDateTime } from '../lib/format.js';
  import { formatNumber, t, type MessageKey } from '../lib/i18n.js';

  interface Props {
    slot: SnapshotSlot;
    record: SnapshotRecord | null;
    mirrorAvailable: boolean;
    onFileSelected: (slot: SnapshotSlot, file: File) => void;
    onSaveCurrent: (slot: SnapshotSlot) => void;
    onClear: (slot: SnapshotSlot) => void;
  }

  let { slot, record, mirrorAvailable, onFileSelected, onSaveCurrent, onClear }: Props = $props();
  let fileInput: HTMLInputElement | null = $state(null);

  const slotClass = 'ssu-subpanel ssu-drop-slot';

  function handleChange(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) onFileSelected(slot, file);
  }

  function formatLabel(format: SnapshotRecord['format']): string {
    switch (format) {
      case 'native-phase0-json':
        return t('snapshot.format.native');
      case 'webhid-spike-json':
        return t('snapshot.format.spike');
      case 'libyolk-bundle-json':
        return t('snapshot.format.bundle');
      case 'raw-hex':
        return t('snapshot.format.rawHex');
      case 'session':
        return t('snapshot.format.session');
    }
  }
</script>

<section class={slotClass} aria-label={t('slotCard.aria', { slot })}>
  <div class="ssu-section-head">
    <h3 class="ny-feed-title">{t('slotCard.title', { slot })}</h3>
    {#if record}
      <span class="ny-badge">{t('common.bytes', { count: formatNumber(record.bytes.length) })}</span>
    {/if}
  </div>

  <div class="ny-actions">
    <input
      class="ny-visually-hidden"
      type="file"
      accept=".json,.txt,.hex,application/json,text/plain"
      bind:this={fileInput}
      onchange={handleChange}
      tabindex="-1"
      aria-hidden="true"
    />
    <button
      id={`snapshot-import-${slot}`}
      class="ny-button ny-button--secondary ny-button--sm"
      type="button"
      onclick={() => fileInput?.click()}
    >
      <FileUp class="ny-icon ny-icon--sm" aria-hidden="true" />
      {t('slotCard.importFile')}
    </button>
    <button
      class="ny-button ny-button--outline ny-button--sm"
      type="button"
      onclick={() => onSaveCurrent(slot)}
      disabled={!mirrorAvailable}
    >
      <Download class="ny-icon ny-icon--sm" aria-hidden="true" />
      {t('slotCard.saveCurrent')}
    </button>
    {#if record}
      <button class="ny-button ny-button--subtle ny-button--sm" type="button" onclick={() => onClear(slot)}>
        <Trash class="ny-icon ny-icon--sm" aria-hidden="true" />
        {t('slotCard.clear')}
      </button>
    {/if}
  </div>

  {#if record}
    <div class="ny-stack ssu-stack-tight">
      <strong>{record.label}</strong>
      <span class="ny-caption ssu-muted">
        {formatLabel(record.format)} · {formatDateTime(record.savedAt)}
      </span>
      <div class="ssu-badge-row">
        <span class="ny-badge">{t('slotCard.pollingBadge', { hz: formatNumber(record.decoded.pollingHz) })}</span>
        <span class="ny-badge">
          LOD {record.decoded.lodMm === null ? '—' : `${record.decoded.lodMm.toFixed(1)} mm`}
        </span>
        <span class="ny-badge">{t('slotCard.cpiCount', { count: record.decoded.cpiStageCount })}</span>
        {#if !record.decoded.warnings.leftClickPresent}
          <span class="ny-badge ny-badge--warn">{t('slotCard.noLeftClick')}</span>
        {/if}
      </div>
      {#if record.notes.length > 0}
        <span class="ny-caption ssu-muted">{record.notes.join(' · ')}</span>
      {/if}
    </div>
  {:else}
    <p class="ny-caption ssu-muted">
      {t('slotCard.hint')}
    </p>
  {/if}
</section>
