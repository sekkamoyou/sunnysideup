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

  interface Props {
    snapshot: MouseSessionSnapshot | null;
    phase: SunnyStorePhase;
    busy: boolean;
    onRefresh: () => void;
    onDisconnect: () => void;
  }

  let { snapshot, phase, busy, onRefresh, onDisconnect }: Props = $props();

  let sha = $state<string | null>(null);
  let copied = $state(false);
  let copyFailed = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;
  let exporting = $state(false);
  let exportError = $state<string | null>(null);

  const mirror = $derived(snapshot?.mirror ?? null);
  const hexLines = $derived.by((): string[] => {
    const bytes = mirror?.canonicalFrame;
    if (!bytes) return [];
    const lines: string[] = [];
    for (let offset = 0; offset < bytes.length; offset += 16) {
      const chunk = bytesToHex(bytes.subarray(offset, offset + 16));
      const address = offset.toString(16).toUpperCase().padStart(4, '0');
      lines.push(`${address}  ${chunk}`);
    }
    return lines;
  });
  const hexText = $derived(hexLines.join('\n'));

  $effect(() => {
    const bytes = mirror?.canonicalFrame;
    if (!bytes) {
      sha = null;
      return;
    }
    let cancelled = false;
    void sha256Hex(bytes).then((value) => {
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
    if (source === 'webhid') return '실물 기기 (WebHID)';
    if (source === 'mock') return '가상 기기 (실측 덤프)';
    return '알 수 없음';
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
      { kind: 'feature', label: 'Feature 리포트', reports: collection.featureReports ?? [] },
      { kind: 'input', label: 'Input 리포트', reports: collection.inputReports ?? [] },
      { kind: 'output', label: 'Output 리포트', reports: collection.outputReports ?? [] },
    ];
  }
</script>

{#if !snapshot}
  <div class="app-empty">
    <h2 class="ny-section-title app-section-title">진단할 세션이 없습니다</h2>
    <p>가상 기기로 보거나 실물 OP1 8K v2를 연결하면 세션 상태, 명령 큐, 이벤트 저널을 여기에서 확인할 수 있습니다.</p>
  </div>
{:else}
  <div class="app-grid">
    {#if !snapshot.locks.supported && snapshot.source === 'webhid'}
      <div class="ny-alert ny-alert--warn">
        <CircleAlert class="ny-icon" aria-hidden="true" />
        <div>
          <strong>이 환경은 Web Locks를 지원하지 않습니다</strong>
          <p>같은 기기를 다른 탭에서 동시에 읽지 않도록 한 탭에서만 사용해 주세요.</p>
        </div>
      </div>
    {/if}

    <section class="app-card" aria-label="세션 상태">
      <div class="app-section-head">
        <h2 class="ny-section-title app-section-title">세션 상태</h2>
        <div class="ny-actions">
          <button
            class="ny-button ny-button--secondary ny-button--sm"
            type="button"
            onclick={onRefresh}
            disabled={busy || phase === 'requesting' || phase === 'connecting'}
          >
            <RefreshCw class="ny-icon ny-icon--sm" aria-hidden="true" />
            다시 읽기
          </button>
          <button
            class="ny-button ny-button--subtle ny-button--sm"
            type="button"
            onclick={onDisconnect}
            disabled={phase === 'disconnected' && snapshot.status === 'disconnected'}
          >
            <Unplug class="ny-icon ny-icon--sm" aria-hidden="true" />
            연결 해제
          </button>
        </div>
      </div>
      <div class="app-grid app-grid--two">
        <dl class="app-kv">
          <dt>연결 단계</dt>
          <dd><span class="ny-badge">{phase}</span></dd>
          <dt>세션 상태</dt>
          <dd><span class="ny-badge">{snapshot.status}</span></dd>
          <dt>출처</dt>
          <dd>{sourceLabel(snapshot.source)}</dd>
          <dt>세션 세대</dt>
          <dd class="app-mono">{snapshot.generation}</dd>
          <dt>기기</dt>
          <dd>{snapshot.device?.displayName ?? '—'}</dd>
          <dt>모델 ID</dt>
          <dd class="app-mono">{snapshot.device?.modelId ?? '—'}</dd>
          <dt>VID / PID</dt>
          <dd class="app-mono">
            {snapshot.device
              ? `${snapshot.device.vendorId.toString(16).toUpperCase().padStart(4, '0')} / ${snapshot.device.productId.toString(16).toUpperCase().padStart(4, '0')}`
              : '—'}
          </dd>
        </dl>
        <dl class="app-kv">
          <dt>펌웨어</dt>
          <dd>
            <span class="ny-badge">{snapshot.firmware?.display ?? '—'}</span>
            {#if snapshot.firmware}
              <span class="app-mono">raw 0x{snapshot.firmware.firmwareRaw.toString(16).toUpperCase().padStart(4, '0')}</span>
            {/if}
          </dd>
          <dt>펌웨어 인식</dt>
          <dd>{snapshot.capabilities ? (snapshot.capabilities.firmwareKnown ? '알려진 FW (읽기 전용 기준)' : '미확인 FW · 읽기 전용 기준') : '—'}</dd>
          <dt>쓰기 기능</dt>
          <dd>
            <span class="ny-badge ny-badge--warn">비활성 (Phase 1 읽기 전용)</span>
          </dd>
          <dt>명령 큐</dt>
          <dd>{snapshot.poisoned ? '격리됨 (재시도 차단)' : '정상'}</dd>
          <dt>Web Locks</dt>
          <dd>
            {snapshot.locks.supported ? '지원' : '지원 안 함'}
            {#if snapshot.locks.key}
              <span class="app-mono"> · {snapshot.locks.key}</span>
            {/if}
          </dd>
          <dt>이벤트 시퀀스</dt>
          <dd class="app-mono">{snapshot.eventSeq}</dd>
        </dl>
      </div>
      {#if snapshot.lastError}
        <div class="ny-alert ny-alert--danger">
          <CircleAlert class="ny-icon" aria-hidden="true" />
          <div>
            <strong>마지막 오류 · {snapshot.lastError.code}</strong>
            <p>{snapshot.lastError.message}</p>
          </div>
        </div>
      {/if}
    </section>

    {#if mirror}
      <section class="app-card" aria-label="미러 메타데이터">
        <div class="app-section-head">
          <h2 class="ny-section-title app-section-title">미러 메타데이터</h2>
          <div class="ny-actions">
            <button class="ny-button ny-button--secondary ny-button--sm" type="button" onclick={copyHex}>
              <ClipboardCopy class="ny-icon ny-icon--sm" aria-hidden="true" />
              {copied ? '복사됨' : 'Hex 복사'}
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
              <span class="ny-button__label">진단 번들 내보내기</span>
              {#if exporting}
                <span class="ny-spinner" aria-hidden="true"></span>
              {/if}
            </button>
          </div>
        </div>
        {#if copyFailed}
          <p class="ny-caption">클립보드에 복사하지 못했습니다. Hex 덤프를 직접 선택해 복사해 주세요.</p>
        {/if}
        {#if exportError}
          <div class="ny-alert ny-alert--danger">
            <CircleAlert class="ny-icon" aria-hidden="true" />
            <div>
              <strong>진단 번들을 내보내지 못했습니다</strong>
              <p>{exportError}</p>
            </div>
          </div>
        {/if}
        <div class="app-grid app-grid--two">
          <dl class="app-kv">
            <dt>수신 shape</dt>
            <dd class="app-mono">{mirror.shape}</dd>
            <dt>응답 ID</dt>
            <dd class="app-mono">{byteHex(mirror.reportId)}</dd>
            <dt>원본 길이</dt>
            <dd class="app-mono">{mirror.rawLength}바이트</dd>
            <dt>마지막 바이트</dt>
            <dd class="app-mono">{mirror.trailingByte === null ? '없음' : byteHex(mirror.trailingByte)}</dd>
          </dl>
          <dl class="app-kv">
            <dt>A1 폴백</dt>
            <dd>{mirror.usedFallback ? '사용됨 (fresh A1 12 → GET A1)' : '사용 안 함'}</dd>
            <dt>미러 세대</dt>
            <dd class="app-mono">{mirror.generation}</dd>
            <dt>동기화 상태</dt>
            <dd>
              {#if mirror.stale}
                <span class="ny-badge ny-badge--warn">갱신 필요</span>
                {#if mirror.staleSinceEventSeq !== null}
                  <span class="app-mono"> 이벤트 #{mirror.staleSinceEventSeq}</span>
                {/if}
              {:else}
                <span class="ny-badge">최신</span>
              {/if}
            </dd>
            <dt>SHA-256</dt>
            <dd class="app-mono">{sha ?? '계산 중…'}</dd>
          </dl>
        </div>
      </section>

      <section class="app-card" aria-label="정규 프레임 Hex 덤프">
        <div class="app-section-head">
          <h2 class="ny-section-title app-section-title">정규 프레임 Hex 덤프</h2>
          <span class="ny-caption app-muted">1,040바이트 · Report Offset 기준</span>
        </div>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
        <pre class="app-hexbox" tabindex="0" aria-label="정규 프레임 Hex 덤프">{hexLines.join('\n')}</pre>
      </section>
    {/if}

    <section class="app-card" aria-label="실시간 상태">
      <h2 class="ny-section-title app-section-title">실시간 상태</h2>
      {#if snapshot.liveState}
        <dl class="app-kv">
          <dt>활성 CPI 단계</dt>
          <dd>
            {snapshot.liveState.activeStageIndex === null
              ? '—'
              : `${snapshot.liveState.activeStageIndex + 1} / ${snapshot.liveState.cpiStageCount ?? '—'}단계`}
          </dd>
          <dt>폴링레이트</dt>
          <dd>
            {snapshot.liveState.pollingHz === null
              ? '—'
              : `${snapshot.liveState.pollingHz.toLocaleString('ko-KR')} Hz`}
          </dd>
          <dt>CPI X × Y</dt>
          <dd>
            {snapshot.liveState.cpiX === null || snapshot.liveState.cpiY === null
              ? '—'
              : `${snapshot.liveState.cpiX} × ${snapshot.liveState.cpiY}`}
          </dd>
          <dt>갱신 횟수</dt>
          <dd class="app-mono">{snapshot.liveState.revision}</dd>
          <dt>마지막 알려진 이벤트</dt>
          <dd class="app-mono">
            {snapshot.liveState.lastEventSeq === null ? '없음' : `#${snapshot.liveState.lastEventSeq}`}
          </dd>
        </dl>
      {:else}
        <p class="app-caption">
          아직 실시간 상태가 없습니다. 설정을 읽으면 활성 CPI 단계와 폴링레이트가 표시됩니다.
        </p>
      {/if}
    </section>

    {#if snapshot.transportInfo?.collections && snapshot.transportInfo.collections.length > 0}
      <section class="app-card" aria-label="HID 컬렉션 설명자">
        <div class="app-section-head">
          <h2 class="ny-section-title app-section-title">HID 컬렉션 설명자</h2>
          <span class="ny-caption app-muted">reportSize · reportCount · isConstant 보존</span>
        </div>
        <div class="app-grid">
          {#each snapshot.transportInfo.collections as collection, collectionIndex (collectionIndex)}
            <div class="app-card--flat">
              <div class="app-badge-row">
                <span class="ny-badge">컬렉션 {collectionIndex + 1}</span>
                <span class="ny-badge app-mono">
                  UsagePage {hexUsage(collection.usagePage)} · Usage {hexUsage(collection.usage)}
                </span>
              </div>
              {#each reportGroups(collection) as group (group.kind)}
                {#if group.reports.length > 0}
                  <div>
                    <strong class="ny-caption">{group.label}</strong>
                    <ul class="app-dialog-list">
                      {#each group.reports as report (report.reportId)}
                        <li class="app-mono">
                          0x{report.reportId.toString(16).toUpperCase().padStart(2, '0')}
                          {#if report.items && report.items.length > 0}
                            {#each report.items as item, itemIndex (itemIndex)}
                              · 항목 {itemIndex + 1}: size {item.reportSize ?? '—'} / count
                              {item.reportCount ?? '—'} / const
                              {item.isConstant === undefined ? '—' : item.isConstant ? 'true' : 'false'}
                            {/each}
                          {:else}
                            · 항목 정보 없음
                          {/if}
                        </li>
                      {/each}
                    </ul>
                  </div>
                {/if}
              {/each}
              {#if collection.children && collection.children.length > 0}
                <p class="ny-caption app-muted">하위 컬렉션 {collection.children.length}개</p>
              {/if}
            </div>
          {/each}
        </div>
      </section>
    {/if}

    <section class="app-card" aria-label="실시간 이벤트 저널">
      <div class="app-section-head">
        <h2 class="ny-section-title app-section-title">실시간 이벤트 저널 (Input 0x03)</h2>
        <span class="ny-caption app-muted">최근 {snapshot.telemetry.length}건</span>
      </div>
      {#if snapshot.telemetry.length === 0}
        <div class="ny-empty">
          <FileJson class="ny-icon ny-icon--lg" aria-hidden="true" />
          <strong>아직 실시간 이벤트가 없습니다</strong>
          <p>
            Windows Chromium에서는 0x03 입력 컬렉션이 노출되지 않을 수 있습니다. 그때는 ‘다시 읽기’로 최신 설정을
            확인하면 됩니다.
          </p>
        </div>
      {:else}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
        <div class="app-table-scroll" tabindex="0" role="region" aria-label="실시간 이벤트 목록">
          <table class="app-table">
            <thead>
              <tr>
                <th scope="col" class="app-num">#</th>
                <th scope="col">시각</th>
                <th scope="col">분류</th>
                <th scope="col">packet</th>
                <th scope="col">inputEvent</th>
              </tr>
            </thead>
            <tbody>
              {#each snapshot.telemetry as record (record.seq)}
                <tr>
                  <td class="app-num">{record.seq}</td>
                  <td class="app-mono app-nowrap" title={formatDateTime(record.receivedAt)}>
                    {formatTime(record.receivedAt)}
                  </td>
                  <td>
                    {#if record.classification === 'unknown'}
                      <span class="ny-badge">미확인 이벤트</span>
                    {:else if record.packet[1] === 0x02}
                      <span class="ny-badge ny-badge--warn">활성 단계 변경</span>
                    {:else if record.packet[1] === 0x06}
                      <span class="ny-badge ny-badge--warn">폴링 변경</span>
                    {:else}
                      <span class="ny-badge ny-badge--warn">상태 변경</span>
                    {/if}
                  </td>
                  <td class="app-mono">{bytesToHex(record.packet)}</td>
                  <td class="app-mono">{bytesToHex(record.inputEvent)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        <p class="ny-caption app-muted">
          검증된 0x03 하위 이벤트(0x02 활성 단계, 0x06 폴링 divider)만 동기화 상태를 갱신합니다. 03 50·Consumer
          Control 0x06·기타 리포트는 실시간 상태는 바꾸지 않고 원본 이벤트 로그로만 남깁니다.
        </p>
      {/if}
    </section>
  </div>
{/if}
