<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import type { SnapshotCandidate, SnapshotFormat } from '../lib/snapshot-import.js';
  import { formatNumber, t, type MessageKey } from '../lib/i18n.js';

  interface Props {
    open: boolean;
    target: 'A' | 'B';
    fileName: string;
    candidates: readonly SnapshotCandidate[];
    skipped: readonly string[];
    onSelect: (candidate: SnapshotCandidate) => void;
    onCancel: () => void;
  }

  let { open, target, fileName, candidates, skipped, onSelect, onCancel }: Props = $props();
  let dialogEl: HTMLDialogElement | null = $state(null);
  let selectedId = $state('');
  let suppressCloseCallback = false;

  $effect(() => {
    if (open && candidates.length > 0) {
      selectedId = candidates[0]!.id;
    }
  });

  $effect(() => {
    const isOpen = open;
    const dialog = dialogEl;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) dialog.showModal();
      const firstRadio = dialog.querySelector<HTMLInputElement>('input[type="radio"]');
      firstRadio?.focus();
    } else if (dialog.open) {
      dialog.close();
    }
  });

  const selectedCandidate = $derived(candidates.find((candidate) => candidate.id === selectedId) ?? null);

  function formatLabel(format: SnapshotFormat): string {
    switch (format) {
      case 'native-phase0-json':
        return t('snapshot.format.native');
      case 'webhid-spike-json':
        return t('snapshot.format.spike');
      case 'libyolk-bundle-json':
        return t('snapshot.format.bundle');
      case 'raw-hex':
        return t('snapshot.format.rawHex');
    }
  }

  function handleClose(): void {
    if (suppressCloseCallback) {
      suppressCloseCallback = false;
      return;
    }
    if (open) onCancel();
  }

  function cancel(): void {
    suppressCloseCallback = true;
    dialogEl?.close();
    onCancel();
  }

  function confirm(): void {
    const chosen = selectedCandidate;
    if (!chosen) return;
    suppressCloseCallback = true;
    dialogEl?.close();
    onSelect(chosen);
  }
</script>

<dialog
  class="ny-dialog"
  bind:this={dialogEl}
  aria-labelledby="candidate-dialog-title"
  aria-describedby="candidate-dialog-desc"
  onclose={handleClose}
>
  <div class="ny-stack">
    <h2 id="candidate-dialog-title" class="ny-section-title">
      {t('candidate.title', { target })}
    </h2>
    <p id="candidate-dialog-desc" class="ny-ui-body ssu-muted">
      {t('candidate.desc', {
        file: fileName || t('candidate.fileFallback'),
        count: candidates.length,
      })}
    </p>
    {#if skipped.length > 0}
      <p class="ny-caption ssu-muted">{t('candidate.skipped', { count: skipped.length })}</p>
    {/if}
    <fieldset class="ssu-fieldset">
      <legend class="ny-visually-hidden">{t('candidate.legend')}</legend>
      {#each candidates as candidate (candidate.id)}
        <label class="ny-choice ssu-candidate">
          <input
            class="ny-radio"
            type="radio"
            name="snapshot-candidate"
            value={candidate.id}
            bind:group={selectedId}
          />
          <span>
            <span class="ssu-candidate-title">{candidate.label}</span>
            <span class="ny-caption ssu-candidate-meta">
              {t('candidate.meta', {
                format: formatLabel(candidate.format),
                bytes: formatNumber(candidate.rawLength),
                hz: formatNumber(candidate.decoded.pollingHz),
                count: candidate.decoded.cpiStageCount,
              })}
            </span>
            {#if candidate.notes.length > 0}
              <span class="ny-caption ssu-candidate-meta">{candidate.notes.join(' · ')}</span>
            {/if}
          </span>
        </label>
      {/each}
    </fieldset>
  </div>
  <div class="ny-actions ssu-dialog-actions">
    <button class="ny-button ny-button--secondary" type="button" onclick={cancel}>{t('common.cancel')}</button>
    <button class="ny-button" type="button" onclick={confirm} disabled={!selectedCandidate}>
      {t('candidate.use')}
    </button>
  </div>
</dialog>
