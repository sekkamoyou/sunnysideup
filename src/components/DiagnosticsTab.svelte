<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import {
    CircleExclamationPoint as CircleAlert,
    ClipboardCopy,
    Download,
    FileBraces as FileJson,
    RefreshCw,
    Unplug,
  } from '@lucide/svelte';
  import type { HidCollectionInfo, HidReportInfo, MouseSessionSnapshot } from 'libyolk';
  import type { SunnyStorePhase } from '../lib/session-store.js';
  import { buildDiagnosticsBundle } from '../lib/diagnostics-export.js';
  import {
    byteHex,
    bytesToHex,
    formatDateTime,
    formatTime,
    sha256Hex,
  } from '../lib/format.js';
  import { formatNumber, t } from '../lib/i18n.js';

  interface Props {
    snapshot: MouseSessionSnapshot | null;
    /** Stable across input reports. Export always reads the full live snapshot. */
    canonicalFrame: Uint8Array | null;
    phase: SunnyStorePhase;
    busy: boolean;
    onRefresh: () => void;
    onDisconnect: () => void;
  }

  let { snapshot, canonicalFrame, phase, busy, onRefresh, onDisconnect }: Props = $props();

  let sha = $state<string | null>(null);
  let copied = $state(false);
  let copyFailed = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;
  let exporting = $state(false);
  let exportError = $state<string | null>(null);

  const mirror = $derived(snapshot?.mirror ?? null);
  const hexText = $derived.by(() => {
    const bytes = canonicalFrame;
    if (!bytes) return '';
    const lines: string[] = [];
    for (let offset = 0; offset < bytes.length; offset += 16) {
      const chunk = bytesToHex(bytes.subarray(offset, offset + 16));
      const address = offset.toString(16).toUpperCase().padStart(4, '0');
      lines.push(`${address}  ${chunk}`);
    }
    return lines.join('\n');
  });

  $effect(() => {
    sha = null;
    if (!canonicalFrame) return;
    let cancelled = false;
    void sha256Hex(canonicalFrame).then((value) => {
      if (!cancelled) sha = value;
    });
    return () => {
      cancelled = true;
    };
  });

  onDestroy(() => {
    if (copyTimer) clearTimeout(copyTimer);
  });

  async function copyHex(): Promise<void> {
    if (!hexText) return;
    try {
      await navigator.clipboard.writeText(hexText);
      copied = true;
      copyFailed = false;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copied = false;
      }, 1800);
    } catch {
      copied = false;
      copyFailed = true;
    }
  }

  function downloadJson(fileName: string, data: unknown): void {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function exportBundle(): Promise<void> {
    const snap = snapshot;
    if (!snap) return;
    exporting = true;
    exportError = null;
    try {
      // SHA-256 is computed on demand from the exported bytes (never cached).
      const bundle = await buildDiagnosticsBundle(snap);
      downloadJson('sunnysideup-op1-8k-v2-bundle.json', bundle);
    } catch (error) {
      exportError = error instanceof Error ? error.message : String(error);
    } finally {
      exporting = false;
    }
  }

  function sourceLabel(source: string): string {
    if (source === 'webhid') return t('diagTab.sourceWebhid');
    if (source === 'mock') return t('diagTab.sourceMock');
    return t('common.unknown');
  }

  function writeScopeLabel(scope: string | undefined): string {
    switch (scope) {
      case 'read-only':
        return t('diagTab.scopeReadOnly');
      case 'identity-only':
        return t('diagTab.scopeIdentity');
      case 'config-write':
        return t('diagTab.scopeConfig');
      case 'factory-reset':
        return t('diagTab.scopeFactory');
      default:
        return t('diagTab.scopeReadOnly');
    }
  }

  function hexUsage(value: number | undefined): string {
    if (value === undefined) return '—';
    return `0x${value.toString(16).toUpperCase().padStart(4, '0')}`;
  }

  function reportGroups(collection: HidCollectionInfo): readonly {
    readonly kind: string;
    readonly label: string;
    readonly reports: readonly HidReportInfo[];
  }[] {
    return [
      { kind: 'feature', label: t('diagTab.reportFeature'), reports: collection.featureReports ?? [] },
      { kind: 'input', label: t('diagTab.reportInput'), reports: collection.inputReports ?? [] },
      { kind: 'output', label: t('diagTab.reportOutput'), reports: collection.outputReports ?? [] },
    ];
  }
</script>

{#if !snapshot}
  <div class="ny-empty">
    <h2 class="ny-section-title">{t('diagTab.emptyTitle')}</h2>
    <p>{t('diagTab.emptyBody')}</p>
  </div>
{:else}
  <div class="ny-stack">
    {#if !snapshot.locks.supported && snapshot.source === 'webhid'}
      <div class="ny-alert ny-alert--warn">
        <CircleAlert class="ny-icon" aria-hidden="true" />
        <div>
          <strong>{t('diagTab.webLocksTitle')}</strong>
          <p>{t('diagTab.webLocksBody')}</p>
        </div>
      </div>
    {/if}

    <section class="ny-panel ny-material--layer" aria-label={t('diagTab.sessionState')}>
      <div class="ssu-section-head">
        <h2 class="ny-section-title">{t('diagTab.sessionState')}</h2>
        <div class="ny-actions">
          <button
            class="ny-button ny-button--secondary ny-button--sm"
            type="button"
            onclick={onRefresh}
            disabled={busy || phase === 'requesting' || phase === 'connecting'}
          >
            <RefreshCw class="ny-icon ny-icon--sm" aria-hidden="true" />
            {t('app.reRead')}
          </button>
          <button
            class="ny-button ny-button--subtle ny-button--sm"
            type="button"
            onclick={onDisconnect}
            disabled={phase === 'disconnected' && snapshot.status === 'disconnected'}
          >
            <Unplug class="ny-icon ny-icon--sm" aria-hidden="true" />
            {t('menu.disconnect')}
          </button>
        </div>
      </div>
      <div class="ny-form-grid">
        <dl class="ssu-kv">
          <dt>{t('diagTab.connectionState')}</dt>
          <dd><span class="ny-badge">{phase}</span></dd>
          <dt>{t('diagTab.sessionState')}</dt>
          <dd><span class="ny-badge">{snapshot.status}</span></dd>
          <dt>{t('diagTab.source')}</dt>
          <dd>{sourceLabel(snapshot.source)}</dd>
          <dt>{t('diagTab.sessionGeneration')}</dt>
          <dd class="ssu-mono">{snapshot.generation}</dd>
          <dt>{t('diagTab.device')}</dt>
          <dd>{snapshot.device?.displayName ?? '—'}</dd>
          <dt>{t('diagTab.modelId')}</dt>
          <dd class="ssu-mono">{snapshot.device?.modelId ?? '—'}</dd>
          <dt>VID / PID</dt>
          <dd class="ssu-mono">
            {snapshot.device
              ? `${snapshot.device.vendorId.toString(16).toUpperCase().padStart(4, '0')} / ${snapshot.device.productId.toString(16).toUpperCase().padStart(4, '0')}`
              : '—'}
          </dd>
        </dl>
        <dl class="ssu-kv">
          <dt>{t('diagTab.firmware')}</dt>
          <dd>
            <span class="ny-badge">{snapshot.firmware?.display ?? '—'}</span>
            {#if snapshot.firmware}
              <span class="ssu-mono">raw 0x{snapshot.firmware.firmwareRaw.toString(16).toUpperCase().padStart(4, '0')}</span>
            {/if}
          </dd>
          <dt>{t('diagTab.firmwareRecognition')}</dt>
          <dd>{snapshot.capabilities
              ? snapshot.capabilities.firmwareKnown
                ? t('diagTab.firmwareKnown')
                : t('diagTab.firmwareUnknown')
              : '—'}</dd>
          <dt>{t('diagTab.writeScope')}</dt>
          <dd>
            <span class="ny-badge">{writeScopeLabel(snapshot.writeScope)}</span>
          </dd>
          <dt>{t('diagTab.pendingWrite')}</dt>
          <dd>
            {#if snapshot.commitUnknown}
              <span class="ny-badge ny-badge--warn">{t('diagTab.needsConfirm')}</span>
            {:else if snapshot.commitPending}
              <span class="ny-badge">{t('diagTab.waitingResponse')}</span>
            {:else}
              {t('common.none')}
            {/if}
          </dd>
          <dt>{t('diagTab.commandQueue')}</dt>
          <dd>{snapshot.poisoned ? t('diagTab.quarantined') : t('diagTab.normal')}</dd>
          <dt>Web Locks</dt>
          <dd>
            {snapshot.locks.supported ? t('diagTab.supported') : t('diagTab.notSupported')}
            {#if snapshot.locks.key}
              <span class="ssu-mono"> · {snapshot.locks.key}</span>
            {/if}
          </dd>
          <dt>{t('diagTab.eventSequence')}</dt>
          <dd class="ssu-mono">{snapshot.eventSeq}</dd>
        </dl>
      </div>
      {#if snapshot.lastError}
        <div class="ny-alert ny-alert--danger">
          <CircleAlert class="ny-icon" aria-hidden="true" />
          <div>
            <strong>{t('diagTab.lastError', { code: snapshot.lastError.code })}</strong>
            <p>{snapshot.lastError.message}</p>
          </div>
        </div>
      {/if}
    </section>

    {#if mirror}
      <section class="ny-panel ny-material--layer" aria-label={t('diagTab.mirrorMeta')}>
        <div class="ssu-section-head">
          <h2 class="ny-section-title">{t('diagTab.mirrorMeta')}</h2>
          <div class="ny-actions">
            <button class="ny-button ny-button--secondary ny-button--sm" type="button" onclick={copyHex}>
              <ClipboardCopy class="ny-icon ny-icon--sm" aria-hidden="true" />
              {copied ? t('diagTab.copied') : t('diagTab.copyHex')}
            </button>
            <button
              class="ny-button ny-button--outline ny-button--sm"
              type="button"
              onclick={exportBundle}
              disabled={exporting}
              aria-busy={exporting}
            >
              {#if !exporting}
                <Download class="ny-icon ny-icon--sm" aria-hidden="true" />
              {/if}
              <span class="ny-button__label">{t('diagTab.exportBundle')}</span>
              {#if exporting}
                <span class="ny-spinner" aria-hidden="true"></span>
              {/if}
            </button>
          </div>
        </div>
        {#if copyFailed}
          <p class="ny-caption ssu-muted">{t('diagTab.copyFailed')}</p>
        {/if}
        {#if exportError}
          <div class="ny-alert ny-alert--danger">
            <CircleAlert class="ny-icon" aria-hidden="true" />
            <div>
              <strong>{t('diagTab.exportFailed')}</strong>
              <p>{exportError}</p>
            </div>
          </div>
        {/if}
        <div class="ny-form-grid">
          <dl class="ssu-kv">
            <dt>{t('diagTab.receivedShape')}</dt>
            <dd class="ssu-mono">{mirror.shape}</dd>
            <dt>{t('diagTab.responseId')}</dt>
            <dd class="ssu-mono">{byteHex(mirror.reportId)}</dd>
            <dt>{t('diagTab.rawLength')}</dt>
            <dd class="ssu-mono">{t('common.bytes', { count: formatNumber(mirror.rawLength) })}</dd>
            <dt>{t('diagTab.lastByte')}</dt>
            <dd class="ssu-mono">{mirror.trailingByte === null ? t('common.none') : byteHex(mirror.trailingByte)}</dd>
          </dl>
          <dl class="ssu-kv">
            <dt>{t('diagTab.a1Fallback')}</dt>
            <dd>{mirror.usedFallback ? t('diagTab.fallbackUsed') : t('diagTab.fallbackUnused')}</dd>
            <dt>{t('diagTab.mirrorGeneration')}</dt>
            <dd class="ssu-mono">{mirror.generation}</dd>
            <dt>{t('diagTab.syncState')}</dt>
            <dd>
              {#if mirror.stale}
                <span class="ny-badge ny-badge--warn">{t('diagTab.needsRefresh')}</span>
                {#if mirror.staleSinceEventSeq !== null}
                  <span class="ssu-mono"> {t('diagTab.eventNumber', { n: mirror.staleSinceEventSeq })}</span>
                {/if}
              {:else}
                <span class="ny-badge">{t('diagTab.latest')}</span>
              {/if}
            </dd>
            <dt>SHA-256</dt>
            <dd class="ssu-mono">{sha ?? t('diagTab.calculating')}</dd>
          </dl>
        </div>
      </section>

      <section class="ny-panel ny-material--layer" aria-label={t('diagTab.canonicalDump')}>
        <div class="ssu-section-head">
          <h2 class="ny-section-title">{t('diagTab.canonicalDump')}</h2>
          <span class="ny-caption ssu-muted">{t('diagTab.canonicalCaption')}</span>
        </div>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
        <pre class="ssu-hexbox" tabindex="0" aria-label={t('diagTab.canonicalDump')}>{hexText}</pre>
      </section>
    {/if}

    <section class="ny-panel ny-material--layer" aria-label={t('diagTab.liveState')}>
      <h2 class="ny-section-title">{t('diagTab.liveState')}</h2>
      {#if snapshot.liveState}
        <dl class="ssu-kv">
          <dt>{t('diagTab.currentCpi')}</dt>
          <dd>
            {snapshot.liveState.activeStageIndex === null
              ? '—'
              : t('diagTab.liveCpiValue', {
                  n: snapshot.liveState.activeStageIndex + 1,
                  count: snapshot.liveState.cpiStageCount ?? '—',
                })}
          </dd>
          <dt>{t('diagTab.pollingRate')}</dt>
          <dd>
            {snapshot.liveState.pollingHz === null
              ? '—'
              : t('common.hz', { value: formatNumber(snapshot.liveState.pollingHz) })}
          </dd>
          <dt>CPI X × Y</dt>
          <dd>
            {snapshot.liveState.cpiX === null || snapshot.liveState.cpiY === null
              ? '—'
              : `${formatNumber(snapshot.liveState.cpiX)} × ${formatNumber(snapshot.liveState.cpiY)}`}
          </dd>
          <dt>{t('diagTab.updateCount')}</dt>
          <dd class="ssu-mono">{snapshot.liveState.revision}</dd>
          <dt>{t('diagTab.lastKnownEvent')}</dt>
          <dd class="ssu-mono">
            {snapshot.liveState.lastEventSeq === null ? t('common.none') : `#${snapshot.liveState.lastEventSeq}`}
          </dd>
        </dl>
      {:else}
        <p class="ny-caption ssu-muted">
          {t('diagTab.liveEmpty')}
        </p>
      {/if}
    </section>

    {#if snapshot.transportInfo?.collections && snapshot.transportInfo.collections.length > 0}
      <section class="ny-panel ny-material--layer" aria-label={t('diagTab.collectionsAria')}>
        <div class="ssu-section-head">
          <h2 class="ny-section-title">{t('diagTab.collectionsTitle')}</h2>
          <span class="ny-caption ssu-muted">{t('diagTab.collectionsCaption')}</span>
        </div>
        <div class="ny-stack">
          {#each snapshot.transportInfo.collections as collection, collectionIndex (collectionIndex)}
            <div class="ssu-subpanel">
              <div class="ssu-badge-row">
                <span class="ny-badge">{t('diagTab.collectionNumber', { n: collectionIndex + 1 })}</span>
                <span class="ny-badge ssu-mono">
                  UsagePage {hexUsage(collection.usagePage)} · Usage {hexUsage(collection.usage)}
                </span>
              </div>
              {#each reportGroups(collection) as group (group.kind)}
                {#if group.reports.length > 0}
                  <div>
                    <strong class="ny-caption ssu-muted">{group.label}</strong>
                    <ul class="ssu-list">
                      {#each group.reports as report (report.reportId)}
                        <li class="ssu-mono">
                          0x{report.reportId.toString(16).toUpperCase().padStart(2, '0')}
                          {#if report.items && report.items.length > 0}
                            {#each report.items as item, itemIndex (itemIndex)}
                              {t('diagTab.itemInfo', {
                                n: itemIndex + 1,
                                size: item.reportSize ?? '—',
                                count: item.reportCount ?? '—',
                                constant: item.isConstant === undefined ? '—' : item.isConstant ? 'true' : 'false',
                              })}
                            {/each}
                          {:else}
                            {t('diagTab.itemInfoNone')}
                          {/if}
                        </li>
                      {/each}
                    </ul>
                  </div>
                {/if}
              {/each}
              {#if collection.children && collection.children.length > 0}
                <p class="ny-caption ssu-muted">{t('diagTab.childCollections', { count: collection.children.length })}</p>
              {/if}
            </div>
          {/each}
        </div>
      </section>
    {/if}

    <section class="ny-panel ny-material--layer" aria-label={t('diagTab.journalAria')}>
      <div class="ssu-section-head">
        <h2 class="ny-section-title">{t('diagTab.journalTitle')}</h2>
        <span class="ny-caption ssu-muted">{t('diagTab.journalRecent', { count: snapshot.telemetry.length })}</span>
      </div>
      {#if snapshot.telemetry.length === 0}
        <div class="ny-empty">
          <FileJson class="ny-icon ny-icon--lg" aria-hidden="true" />
          <strong>{t('diagTab.journalEmptyTitle')}</strong>
          <p>{t('diagTab.journalEmptyBody')}</p>
        </div>
      {:else}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
        <div class="ny-table-scroll" tabindex="0" role="region" aria-label={t('diagTab.journalListAria')}>
          <table class="ny-table">
            <thead>
              <tr>
                <th scope="col" class="ssu-num">#</th>
                <th scope="col">{t('diagTab.colTime')}</th>
                <th scope="col">{t('diagTab.colType')}</th>
                <th scope="col">packet</th>
                <th scope="col">inputEvent</th>
              </tr>
            </thead>
            <tbody>
              {#each snapshot.telemetry as record (record.seq)}
                {@const receivedAt = record.receivedAt}
                <tr>
                  <td class="ssu-num">{record.seq}</td>
                  <td class="ssu-mono ssu-nowrap" title={formatDateTime(receivedAt)}>
                    {formatTime(receivedAt)}
                  </td>
                  <td>
                    {#if record.classification === 'unknown'}
                      <span class="ny-badge">{t('diagTab.unknownEvent')}</span>
                    {:else if record.packet[1] === 0x02}
                      <span class="ny-badge ny-badge--warn">{t('diagTab.currentCpiChanged')}</span>
                    {:else if record.packet[1] === 0x06}
                      <span class="ny-badge ny-badge--warn">{t('diagTab.pollingChanged')}</span>
                    {:else}
                      <span class="ny-badge ny-badge--warn">{t('diagTab.stateChanged')}</span>
                    {/if}
                  </td>
                  <td class="ssu-mono">{bytesToHex(record.packet)}</td>
                  <td class="ssu-mono">{bytesToHex(record.inputEvent)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        <p class="ny-caption ssu-muted">
          {t('diagTab.journalFooter')}
        </p>
      {/if}
    </section>
  </div>
{/if}
