<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import type { SnapshotCandidate, SnapshotFormat } from '../lib/snapshot-import.js';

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
        return 'phase0 덤프 JSON';
      case 'webhid-spike-json':
        return 'WebHID 스파이크 JSON';
      case 'libyolk-bundle-json':
        return 'libyolk 진단 번들 JSON';
      case 'raw-hex':
        return 'Raw Hex';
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
      스냅샷 {target}에 저장할 후보
    </h2>
    <p id="candidate-dialog-desc" class="ny-ui-body ssu-muted">
      {fileName || '파일'}에서 설정 스냅샷 {candidates.length}개를 찾았어요. 저장할 후보를 하나 골라 주세요.
    </p>
    {#if skipped.length > 0}
      <p class="ny-caption ssu-muted">FW/SET 등 제외된 버퍼 {skipped.length}개는 후보에서 빠졌어요.</p>
    {/if}
    <fieldset class="ssu-fieldset">
      <legend class="ny-visually-hidden">스냅샷 후보</legend>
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
              {formatLabel(candidate.format)} · {candidate.rawLength.toLocaleString('ko-KR')}바이트 · 폴링
              {candidate.decoded.pollingHz.toLocaleString('ko-KR')} Hz · {candidate.decoded.cpiStageCount}단계 CPI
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
    <button class="ny-button ny-button--secondary" type="button" onclick={cancel}>취소</button>
    <button class="ny-button" type="button" onclick={confirm} disabled={!selectedCandidate}>
      이 스냅샷 사용
    </button>
  </div>
</dialog>
