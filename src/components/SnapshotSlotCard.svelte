<script lang="ts">
  import { Download, FileUp, Trash } from '@lucide/svelte';
  import type { SnapshotRecord, SnapshotSlot } from '../lib/snapshot-store.js';
  import { formatDateTime } from '../lib/format.js';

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

  const slotClass = $derived(slot === 'A' ? 'app-drop-slot app-drop-slot--a' : 'app-drop-slot app-drop-slot--b');

  function handleChange(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) onFileSelected(slot, file);
  }

  function formatLabel(format: SnapshotRecord['format']): string {
    switch (format) {
      case 'native-phase0-json':
        return 'phase0 덤프 JSON';
      case 'webhid-spike-json':
        return 'WebHID 스파이크 JSON';
      case 'libyolk-bundle-json':
        return 'libyolk 진단 번들 JSON';
      case 'raw-hex':
        return 'Raw Hex';
      case 'session':
        return '현재 세션 값';
    }
  }
</script>

<section class={slotClass} aria-label={`스냅샷 ${slot}`}>
  <div class="app-drop-slot__head">
    <h3 class="ny-feed-title app-section-title">스냅샷 {slot}</h3>
    {#if record}
      <span class="ny-badge">{record.bytes.length.toLocaleString('ko-KR')}바이트</span>
    {/if}
  </div>

  <div class="app-drop-slot__actions">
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
      파일 불러오기
    </button>
    <button
      class="ny-button ny-button--outline ny-button--sm"
      type="button"
      onclick={() => onSaveCurrent(slot)}
      disabled={!mirrorAvailable}
    >
      <Download class="ny-icon ny-icon--sm" aria-hidden="true" />
      현재 세션 값 저장
    </button>
    {#if record}
      <button class="ny-button ny-button--subtle ny-button--sm" type="button" onclick={() => onClear(slot)}>
        <Trash class="ny-icon ny-icon--sm" aria-hidden="true" />
        비우기
      </button>
    {/if}
  </div>

  {#if record}
    <div class="app-record-meta">
      <strong>{record.label}</strong>
      <span class="ny-caption app-muted">
        {formatLabel(record.format)} · {formatDateTime(record.savedAt)}
      </span>
      <div class="app-badge-row">
        <span class="ny-badge">폴링 {record.decoded.pollingHz.toLocaleString('ko-KR')} Hz</span>
        <span class="ny-badge">
          LOD {record.decoded.lodMm === null ? '—' : `${record.decoded.lodMm.toFixed(1)} mm`}
        </span>
        <span class="ny-badge">{record.decoded.cpiStageCount}단계 CPI</span>
        {#if !record.decoded.warnings.leftClickPresent}
          <span class="ny-badge ny-badge--warn">왼쪽 클릭 없음</span>
        {/if}
      </div>
      {#if record.notes.length > 0}
        <span class="ny-caption app-muted">{record.notes.join(' · ')}</span>
      {/if}
    </div>
  {:else}
    <p class="app-caption">
      파일을 불러오거나 현재 세션 값을 저장해 비교 기준을 만들어 보세요. 파일은 최대 16 MiB까지 읽습니다.
    </p>
  {/if}
</section>
