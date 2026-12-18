<script lang="ts">
  import { CircleCheck, CircleExclamationPoint, GitCompareArrows } from '@lucide/svelte';
  import { diffCanonicalFrames, type MirrorSnapshot } from 'libyolk';
  import type { SnapshotStore, SnapshotStoreState, SnapshotSlot } from '../lib/snapshot-store.js';
  import {
    SnapshotImportError,
    parseSnapshotFile,
    type SnapshotCandidate,
  } from '../lib/snapshot-import.js';
  import { byteHex, fieldLabelKo, offsetLabel } from '../lib/format.js';
  import CandidateDialog from './CandidateDialog.svelte';
  import SnapshotSlotCard from './SnapshotSlotCard.svelte';

  interface HexCell {
    readonly offset: number;
    readonly hex: string;
    readonly changed: boolean;
    readonly preserved: boolean;
    readonly aHex: string;
  }

  interface HexRow {
    readonly offsetText: string;
    readonly cells: readonly HexCell[];
  }

  interface Props {
    snapshots: SnapshotStoreState;
    snapshotStore: SnapshotStore;
    mirror: MirrorSnapshot | null;
  }

  let { snapshots, snapshotStore, mirror }: Props = $props();

  let errorMessage = $state<string | null>(null);
  let noticeMessage = $state<string | null>(null);
  let skippedNote = $state<string | null>(null);

  let pendingTarget = $state<SnapshotSlot | null>(null);
  let pendingCandidates = $state<readonly SnapshotCandidate[]>([]);
  let pendingSkipped = $state<readonly string[]>([]);
  let pendingFileName = $state('');

  const diff = $derived(
    snapshots.A && snapshots.B ? diffCanonicalFrames(snapshots.A.bytes, snapshots.B.bytes) : null,
  );

  const summary = $derived.by(() => {
    if (!diff) return null;
    const fieldIds = new Set<string>();
    let preservedBytes = 0;
    for (const entry of diff.entries) {
      fieldIds.add(entry.field ? entry.field.id : `offset-${entry.offset}`);
      if (entry.preserved) preservedBytes += 1;
    }
    return {
      changedBytes: diff.entries.length,
      changedFields: fieldIds.size,
      preservedBytes,
      identical: diff.identical && !diff.lengthMismatch,
      lengthMismatch: diff.lengthMismatch,
    };
  });

  const changedHexRows = $derived.by((): HexRow[] => {
    const a = snapshots.A?.bytes;
    const b = snapshots.B?.bytes;
    if (!a || !b || !diff || diff.entries.length === 0) return [];
    const changed = new Map(diff.entries.map((entry) => [entry.offset, entry] as const));
    const rows: HexRow[] = [];
    const rowCount = Math.ceil(b.length / 16);
    for (let row = 0; row < rowCount; row += 1) {
      const rowStart = row * 16;
      const rowEnd = Math.min(rowStart + 16, b.length);
      let anyChanged = false;
      for (let offset = rowStart; offset < rowEnd; offset += 1) {
        if (changed.has(offset)) {
          anyChanged = true;
          break;
        }
      }
      if (!anyChanged) continue;
      const cells: HexCell[] = [];
      for (let offset = rowStart; offset < rowEnd; offset += 1) {
        const entry = changed.get(offset);
        const bValue = b[offset] ?? 0;
        cells.push({
          offset,
          hex: (bValue & 0xff).toString(16).toUpperCase().padStart(2, '0'),
          changed: entry !== undefined,
          preserved: entry?.preserved ?? false,
          aHex: entry ? (entry.a === null ? '없음' : byteHex(entry.a)) : '',
        });
      }
      rows.push({ offsetText: offsetLabel(rowStart), cells });
    }
    return rows;
  });

  function focusSlotButton(slot: SnapshotSlot): void {
    const button = document.getElementById(`snapshot-import-${slot}`);
    if (button instanceof HTMLElement) button.focus();
  }

  function applyCandidate(slot: SnapshotSlot, candidate: SnapshotCandidate, skipped: readonly string[]): void {
    try {
      snapshotStore.setSnapshot(slot, {
        label: candidate.label,
        format: candidate.format,
        bytes: candidate.bytes,
        notes: [
          ...candidate.notes,
          ...(skipped.length > 0 ? [`FW/SET 등 제외 ${skipped.length}개`] : []),
        ],
      });
      noticeMessage = `스냅샷 ${slot}에 불러왔습니다: ${candidate.label}`;
      skippedNote =
        skipped.length > 0 ? `FW/SET 등 제외된 버퍼 ${skipped.length}개는 가져오지 않았습니다.` : null;
      errorMessage = null;
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : String(error);
    }
  }

  async function handleFileSelected(slot: SnapshotSlot, file: File): Promise<void> {
    errorMessage = null;
    noticeMessage = null;
    skippedNote = null;
    try {
      const result = await parseSnapshotFile(file);
      if (result.candidates.length === 1) {
        applyCandidate(slot, result.candidates[0]!, result.skipped);
      } else {
        pendingTarget = slot;
        pendingCandidates = result.candidates;
        pendingSkipped = result.skipped;
        pendingFileName = file.name;
      }
    } catch (error) {
      if (error instanceof SnapshotImportError) {
        errorMessage = error.message;
      } else {
        errorMessage = `파일을 읽지 못했습니다: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
  }

  function handleSaveCurrent(slot: SnapshotSlot): void {
    if (!mirror) return;
    try {
      snapshotStore.setSnapshot(slot, {
        label: `현재 세션 값 (${mirror.shape})`,
        format: 'session',
        bytes: mirror.canonicalFrame,
        notes: [
          `세션 세대 ${mirror.generation}`,
          ...(mirror.stale ? ['갱신 필요 상태에서 저장'] : []),
        ],
      });
      noticeMessage = `현재 세션 값을 스냅샷 ${slot}에 저장했습니다.`;
      skippedNote = null;
      errorMessage = null;
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : String(error);
    }
  }

  function handleClear(slot: SnapshotSlot): void {
    snapshotStore.clear(slot);
    noticeMessage = null;
    skippedNote = null;
    errorMessage = null;
  }

  function handleCandidateSelect(candidate: SnapshotCandidate): void {
    const target = pendingTarget;
    if (!target) return;
    const skipped = pendingSkipped;
    pendingTarget = null;
    pendingCandidates = [];
    pendingSkipped = [];
    pendingFileName = '';
    applyCandidate(target, candidate, skipped);
    focusSlotButton(target);
  }

  function handleCandidateCancel(): void {
    const target = pendingTarget;
    pendingTarget = null;
    pendingCandidates = [];
    pendingSkipped = [];
    pendingFileName = '';
    if (target) focusSlotButton(target);
  }
</script>

<div class="app-grid">
  <div class="app-drop-grid">
    <SnapshotSlotCard
      slot="A"
      record={snapshots.A}
      mirrorAvailable={mirror !== null}
      onFileSelected={handleFileSelected}
      onSaveCurrent={handleSaveCurrent}
      onClear={handleClear}
    />
    <SnapshotSlotCard
      slot="B"
      record={snapshots.B}
      mirrorAvailable={mirror !== null}
      onFileSelected={handleFileSelected}
      onSaveCurrent={handleSaveCurrent}
      onClear={handleClear}
    />
  </div>

  {#if errorMessage}
    <div class="ny-alert ny-alert--danger" role="alert">
      <CircleExclamationPoint class="ny-icon" aria-hidden="true" />
      <div>
        <strong>스냅샷을 불러오지 못했습니다</strong>
        <p>{errorMessage}</p>
        <p>파일 내용을 확인하거나 1,040/1,041바이트 OP1 8K v2 스냅샷을 다시 골라 주세요.</p>
      </div>
    </div>
  {/if}

  {#if noticeMessage}
    <div class="ny-alert ny-alert--ok">
      <CircleCheck class="ny-icon" aria-hidden="true" />
      <div>
        <p>{noticeMessage}</p>
        {#if skippedNote}
          <p>{skippedNote}</p>
        {/if}
      </div>
    </div>
  {/if}

  {#if !snapshots.A || !snapshots.B}
    <div class="app-empty">
      <GitCompareArrows class="ny-icon ny-icon--lg" aria-hidden="true" />
      <h2 class="ny-section-title app-section-title">A와 B 스냅샷을 준비해 주세요</h2>
      <p>
        스냅샷 파일을 각각 불러오거나 현재 세션 값을 저장하면 바이트 단위 차이를 바로 확인할 수 있습니다.
      </p>
    </div>
  {:else if summary && diff}
    {#if summary.identical}
      <div class="ny-alert ny-alert--ok">
        <CircleCheck class="ny-icon" aria-hidden="true" />
        <div>
          <strong>두 스냅샷이 바이트 단위로 같습니다</strong>
          <p>1,040바이트 전체가 일치합니다. 헤더와 예약 영역까지 동일합니다.</p>
        </div>
      </div>
    {:else}
      {#if summary.lengthMismatch}
        <div class="ny-alert ny-alert--warn">
          <CircleExclamationPoint class="ny-icon" aria-hidden="true" />
          <div>
            <strong>스냅샷 길이가 다릅니다</strong>
            <p>A는 {diff.aLength.toLocaleString('ko-KR')}바이트, B는 {diff.bLength.toLocaleString('ko-KR')}바이트입니다.</p>
          </div>
        </div>
      {/if}
      <div class="ny-alert ny-alert--warn">
        <CircleExclamationPoint class="ny-icon" aria-hidden="true" />
        <div>
          <strong>
            바이트 {summary.changedBytes.toLocaleString('ko-KR')}개 · 필드 {summary.changedFields.toLocaleString('ko-KR')}개가
            다릅니다
          </strong>
          {#if summary.preservedBytes > 0}
            <p>
              보존 영역에서 {summary.preservedBytes.toLocaleString('ko-KR')}바이트가 바뀌었습니다. 쓰기 전에 원본
              스냅샷과 다시 대조해 주세요.
            </p>
          {:else}
            <p>보존 영역 변경은 없습니다. 아래 표에서 오프셋과 필드를 확인해 주세요.</p>
          {/if}
        </div>
      </div>

      <section class="app-card" aria-label="변경된 바이트 목록">
        <div class="app-section-head">
          <h2 class="ny-section-title app-section-title">변경된 바이트</h2>
          <span class="ny-caption app-muted">정규 1,040바이트 · Report Offset 기준</span>
        </div>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
        <div class="ny-table-scroll app-table-scroll" tabindex="0" role="region" aria-label="변경된 바이트 표">
          <table class="app-table">
            <thead>
              <tr>
                <th scope="col">오프셋</th>
                <th scope="col">필드</th>
                <th scope="col">A</th>
                <th scope="col">B</th>
                <th scope="col">구분</th>
              </tr>
            </thead>
            <tbody>
              {#each diff.entries as entry (entry.offset)}
                <tr>
                  <td class="app-mono app-nowrap">[{entry.offset}] {offsetLabel(entry.offset)}</td>
                  <td>
                    {entry.field ? fieldLabelKo(entry.field.id) : '알 수 없는 필드'}
                    {#if entry.field}
                      <span class="app-cell-note app-mono">{entry.field.encoding}</span>
                    {/if}
                  </td>
                  <td class="app-num">{entry.a === null ? '없음' : byteHex(entry.a)}</td>
                  <td class="app-num">{entry.b === null ? '없음' : byteHex(entry.b)}</td>
                  <td>
                    {#if entry.preserved}
                      <span class="ny-badge ny-badge--warn">보존 영역</span>
                    {:else}
                      <span class="ny-badge">변경</span>
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </section>

      {#if changedHexRows.length > 0}
        <section class="app-card" aria-label="변경된 행 Hex 덤프">
          <div class="app-section-head">
            <h2 class="ny-section-title app-section-title">변경된 행 Hex 덤프 (B 프레임)</h2>
            <span class="ny-caption app-muted">
              <span class="app-byte-changed app-mono">변경</span>
              <span class="app-byte-preserved-changed app-mono">보존 영역 변경</span>
            </span>
          </div>
          <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
          <div class="app-hex-lines" tabindex="0" role="region" aria-label="변경된 행 Hex 덤프">
            {#each changedHexRows as row (row.offsetText)}
              <div class="app-hex-line"><span class="app-hex-row-label">{row.offsetText}  </span>{#each row.cells as cell, index (cell.offset)}{#if index > 0}{' '}{/if}{#if cell.changed}<span class={cell.preserved ? 'app-byte-preserved-changed' : 'app-byte-changed'} title={`[${cell.offset}] ${cell.aHex} → ${byteHex(Number.parseInt(cell.hex, 16))}`}>{cell.hex}</span>{:else}<span>{cell.hex}</span>{/if}{/each}</div>
            {/each}
          </div>
          <p class="ny-caption app-muted">
            B 프레임의 변경된 행만 표시합니다. 강조된 바이트에 포인터를 올리면 A 값과 B 값을 함께 볼 수 있습니다.
          </p>
        </section>
      {/if}
    {/if}

    {#if diff.identical}
      <section class="app-card" aria-label="전체 Hex 덤프">
        <div class="app-section-head">
          <h2 class="ny-section-title app-section-title">전체 Hex 덤프 (A = B)</h2>
          <span class="ny-caption app-muted">1,040바이트</span>
        </div>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
        <pre class="app-hexbox" tabindex="0" aria-label="전체 Hex 덤프">{Array.from({ length: Math.ceil(snapshots.A.bytes.length / 16) }, (_, row) => {
            const start = row * 16;
            const chunk = Array.from(snapshots.A!.bytes.subarray(start, start + 16), (byte) =>
              byte.toString(16).toUpperCase().padStart(2, '0'),
            ).join(' ');
            return `${start.toString(16).toUpperCase().padStart(4, '0')}  ${chunk}`;
          }).join('\n')}</pre>
      </section>
    {/if}
  {/if}
</div>

<CandidateDialog
  open={pendingTarget !== null && pendingCandidates.length > 1}
  target={pendingTarget ?? 'A'}
  fileName={pendingFileName}
  candidates={pendingCandidates}
  skipped={pendingSkipped}
  onSelect={handleCandidateSelect}
  onCancel={handleCandidateCancel}
/>
