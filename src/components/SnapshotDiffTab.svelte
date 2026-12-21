<!-- SPDX-License-Identifier: MPL-2.0 -->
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
  import { formatNumber, t } from '../lib/i18n.js';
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
          aHex: entry ? (entry.a === null ? t('common.none') : byteHex(entry.a)) : '',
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
          ...(skipped.length > 0 ? [t('snapshotDiff.excludedNote', { count: skipped.length })] : []),
        ],
      });
      noticeMessage = t('snapshotDiff.loaded', { slot, label: candidate.label });
      skippedNote = skipped.length > 0 ? t('snapshotDiff.skippedNote', { count: skipped.length }) : null;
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
        errorMessage = t('snapshotDiff.fileReadFailed', {
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  function handleSaveCurrent(slot: SnapshotSlot): void {
    if (!mirror) return;
    try {
      snapshotStore.setSnapshot(slot, {
        label: t('snapshotDiff.currentSession', { shape: mirror.shape }),
        format: 'session',
        bytes: mirror.canonicalFrame,
        notes: [
          t('snapshotDiff.sessionGen', { gen: mirror.generation }),
          ...(mirror.stale ? [t('snapshotDiff.staleSaved')] : []),
        ],
      });
      noticeMessage = t('snapshotDiff.savedCurrent', { slot });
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

<div class="ny-stack">
  <div class="ny-form-grid">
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
        <strong>{t('snapshotDiff.importErrorTitle')}</strong>
        <p>{errorMessage}</p>
        <p>{t('snapshotDiff.importErrorBody')}</p>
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
    <div class="ny-empty">
      <GitCompareArrows class="ny-icon ny-icon--lg" aria-hidden="true" />
      <h2 class="ny-section-title">{t('snapshotDiff.emptyTitle')}</h2>
      <p>{t('snapshotDiff.emptyBody')}</p>
    </div>
  {:else if summary && diff}
    {#if summary.identical}
      <div class="ny-alert ny-alert--ok">
        <CircleCheck class="ny-icon" aria-hidden="true" />
        <div>
          <strong>{t('snapshotDiff.identicalTitle')}</strong>
          <p>{t('snapshotDiff.identicalBody')}</p>
        </div>
      </div>
    {:else}
      {#if summary.lengthMismatch}
        <div class="ny-alert ny-alert--warn">
          <CircleExclamationPoint class="ny-icon" aria-hidden="true" />
          <div>
            <strong>{t('snapshotDiff.lengthTitle')}</strong>
            <p>{t('snapshotDiff.lengthBody', { a: formatNumber(diff.aLength), b: formatNumber(diff.bLength) })}</p>
          </div>
        </div>
      {/if}
      <div class="ny-alert ny-alert--warn">
        <CircleExclamationPoint class="ny-icon" aria-hidden="true" />
        <div>
          <strong>
            {t('snapshotDiff.diffSummary', {
              bytes: formatNumber(summary.changedBytes),
              fields: formatNumber(summary.changedFields),
            })}
          </strong>
          {#if summary.preservedBytes > 0}
            <p>{t('snapshotDiff.preservedWarning', { bytes: formatNumber(summary.preservedBytes) })}</p>
          {:else}
            <p>{t('snapshotDiff.noPreservedChange')}</p>
          {/if}
        </div>
      </div>

      <section class="ny-panel ny-material--layer" aria-label={t('snapshotDiff.changedListAria')}>
        <div class="ssu-section-head">
          <h2 class="ny-section-title">{t('snapshotDiff.changedTitle')}</h2>
          <span class="ny-caption ssu-muted">{t('snapshotDiff.reportOffsetCaption')}</span>
        </div>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
        <div class="ny-table-scroll" tabindex="0" role="region" aria-label={t('snapshotDiff.changedTableAria')}>
          <table class="ny-table">
            <thead>
              <tr>
                <th scope="col">{t('snapshotDiff.offset')}</th>
                <th scope="col">{t('snapshotDiff.field')}</th>
                <th scope="col">A</th>
                <th scope="col">B</th>
                <th scope="col">{t('snapshotDiff.kind')}</th>
              </tr>
            </thead>
            <tbody>
              {#each diff.entries as entry (entry.offset)}
                <tr>
                  <td class="ssu-mono ssu-nowrap">[{entry.offset}] {offsetLabel(entry.offset)}</td>
                  <td>
                    {entry.field ? fieldLabelKo(entry.field.id) : t('snapshotDiff.unknownField')}
                    {#if entry.field}
                      <span class="ssu-cell-note ssu-mono">{entry.field.encoding}</span>
                    {/if}
                  </td>
                  <td class="ssu-num">{entry.a === null ? t('common.none') : byteHex(entry.a)}</td>
                  <td class="ssu-num">{entry.b === null ? t('common.none') : byteHex(entry.b)}</td>
                  <td>
                    {#if entry.preserved}
                      <span class="ny-badge ny-badge--warn">{t('snapshotDiff.preservedArea')}</span>
                    {:else}
                      <span class="ny-badge">{t('snapshotDiff.changed')}</span>
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </section>

      {#if changedHexRows.length > 0}
        <section class="ny-panel ny-material--layer" aria-label={t('snapshotDiff.changedRowsAria')}>
          <div class="ssu-section-head">
            <h2 class="ny-section-title">{t('snapshotDiff.changedRowsTitle')}</h2>
            <span class="ny-caption ssu-muted">
              <span class="ssu-byte-changed ssu-mono">{t('snapshotDiff.changed')}</span>
              <span class="ssu-byte-preserved-changed ssu-mono">{t('snapshotDiff.preservedChanged')}</span>
            </span>
          </div>
          <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
          <div class="ssu-hex-lines" tabindex="0" role="region" aria-label={t('snapshotDiff.changedRowsAria')}>
            {#each changedHexRows as row (row.offsetText)}
              <div class="ssu-hex-line"><span class="ssu-hex-row-label">{row.offsetText}  </span>{#each row.cells as cell, index (cell.offset)}{#if index > 0}{' '}{/if}{#if cell.changed}<span class={cell.preserved ? 'ssu-byte-preserved-changed' : 'ssu-byte-changed'} title={`[${cell.offset}] ${cell.aHex} → ${byteHex(Number.parseInt(cell.hex, 16))}`}>{cell.hex}</span>{:else}<span>{cell.hex}</span>{/if}{/each}</div>
            {/each}
          </div>
          <p class="ny-caption ssu-muted">
            {t('snapshotDiff.changedRowsHint')}
          </p>
        </section>
      {/if}
    {/if}

    {#if diff.identical}
      <section class="ny-panel ny-material--layer" aria-label={t('snapshotDiff.fullDumpAria')}>
        <div class="ssu-section-head">
          <h2 class="ny-section-title">{t('snapshotDiff.fullDumpTitle')}</h2>
          <span class="ny-caption ssu-muted">{t('common.bytes', { count: formatNumber(1040) })}</span>
        </div>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
        <pre class="ssu-hexbox" tabindex="0" aria-label={t('snapshotDiff.fullDumpAria')}>{Array.from({ length: Math.ceil(snapshots.A.bytes.length / 16) }, (_, row) => {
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
