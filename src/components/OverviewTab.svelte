<script lang="ts">
  import { CircleExclamationPoint as CircleAlert, Mouse, RefreshCw, Usb } from '@lucide/svelte';
  import type { MouseSessionSnapshot } from 'libyolk';
  import type { SunnyStorePhase } from '../lib/session-store.js';
  import {
    buttonActionLabelKo,
    buttonControlLabelKo,
    buttonSlotNameKo,
    byteHex,
    downshiftLabelKo,
    onOffKorean,
    smoothingLabelKo,
  } from '../lib/format.js';

  interface WarningItem {
    readonly title: string;
    readonly body: string;
  }

  interface Props {
    snapshot: MouseSessionSnapshot | null;
    phase: SunnyStorePhase;
    busy: boolean;
    webHidSupported: boolean;
    onRefresh: () => void;
    onStartVirtual: () => void;
    onConnectReal: () => void;
  }

  let { snapshot, phase, busy, webHidSupported, onRefresh, onStartVirtual, onConnectReal }: Props =
    $props();

  const mirror = $derived(snapshot?.mirror ?? null);
  const decoded = $derived(mirror?.decoded ?? null);
  const activeStage = $derived(
    decoded ? (decoded.cpiStages[decoded.activeStageIndex] ?? null) : null,
  );
  const liveState = $derived(snapshot?.liveState ?? null);
  const isConnecting = $derived(phase === 'connecting');
  const isPoisoned = $derived(snapshot?.poisoned ?? false);

  const sensorRows = $derived(
    decoded
      ? [
          { label: '앵글 스내핑', value: onOffKorean(decoded.angleSnapping) },
          { label: '모션 싱크', value: onOffKorean(decoded.motionSync) },
          { label: '앵글 튜닝', value: `${decoded.angleTuning}°` },
          { label: '최대 센서 FPS 고정', value: onOffKorean(decoded.forceMaxSensorFps) },
          { label: '슬램클릭', value: onOffKorean(decoded.slamclick) },
          { label: '모션 지터', value: onOffKorean(decoded.motionJitter) },
          { label: '스무딩', value: smoothingLabelKo(decoded.smoothing) },
          { label: 'CPI 다운시프트', value: downshiftLabelKo(decoded.cpiDownshift) },
          {
            label: '리프트오프 LED',
            value: decoded.liftOffLed.ledKeptOnDuringLift ? '들었을 때 켜짐 유지' : '들었을 때 끔',
          },
          { label: '글래스 모드', value: onOffKorean(decoded.glassMode) },
          {
            label: 'LOD',
            value:
              decoded.lodMm === null
                ? '알 수 없음'
                : `${decoded.lodMm.toFixed(1)} mm (인덱스 ${decoded.lodIndex})`,
          },
        ]
      : [],
  );

  const warningItems = $derived.by((): WarningItem[] => {
    if (!decoded) return [];
    const items: WarningItem[] = [];
    if (!decoded.warnings.leftClickPresent) {
      items.push({
        title: '왼쪽 클릭이 지정된 물리 버튼이 없습니다',
        body: '읽기 실패가 아니라 진단 경고입니다. 버튼 매핑이 왼손잡이 구성인지 원본 버튼 테이블을 확인해 보세요.',
      });
    }
    if (decoded.warnings.unknownActionSlots.length > 0) {
      items.push({
        title: `알 수 없는 버튼 동작이 있습니다 (슬롯 ${decoded.warnings.unknownActionSlots.join(', ')})`,
        body: '동작 바이트가 알려진 왼쪽/오른쪽/휠/앞으로/뒤로 클릭 코드와 다릅니다. 원본 바이트를 보존하고 확인이 필요합니다.',
      });
    }
    if (decoded.warnings.spdtIgnoredSlots.length > 0) {
      items.push({
        title: `SPDT 제어 값이 물리 슬롯 밖에 있습니다 (슬롯 ${decoded.warnings.spdtIgnoredSlots.join(', ')})`,
        body: 'SPDT(GX Safe/GX Speed)는 슬롯 0–1에만 의미가 있습니다. 슬롯 2–4의 0xF0/0xF1은 해석하지 않았습니다.',
      });
    }
    if (decoded.warnings.glassModeLodRemapActive) {
      items.push({
        title: '글래스 모드 LOD 해석이 적용되었습니다',
        body: '글래스 모드가 켜져 있어 LOD 인덱스 0/1을 1.0/2.0 mm로 해석했습니다.',
      });
    }
    if (decoded.warnings.unknownReservedNonZeroOffsets.length > 0) {
      items.push({
        title: `예약 영역 [131..1039]에 0이 아닌 바이트가 ${decoded.warnings.unknownReservedNonZeroOffsets.length}개 있습니다`,
        body: '이 영역은 보존 대상입니다. 진단 탭의 Hex 덤프에서 오프셋을 확인할 수 있습니다.',
      });
    }
    return items;
  });
</script>

{#if !snapshot || !mirror || !decoded}
  {#if isConnecting}
    <div class="app-empty" aria-busy="true">
      <span class="ny-spinner" aria-hidden="true"></span>
      <h2 class="ny-section-title app-section-title">설정을 읽는 중입니다</h2>
      <p>OP1 8K v2의 펌웨어를 확인하고 1,040바이트 설정 프레임을 불러오고 있습니다.</p>
    </div>
  {:else}
    <div class="app-empty">
      <h2 class="ny-section-title app-section-title">아직 읽은 설정이 없습니다</h2>
      <p>
        가상 기기로 실측 덤프를 바로 살펴보거나, Chrome·Edge에서 실물 OP1 8K v2를 WebHID로 연결해 설정을 읽어
        보세요.
      </p>
      <div class="ny-actions">
        <button class="ny-button ny-button--secondary" type="button" onclick={onStartVirtual} disabled={busy}>
          <Mouse class="ny-icon" aria-hidden="true" />
          가상 기기로 보기
        </button>
        <button
          class="ny-button"
          type="button"
          onclick={onConnectReal}
          disabled={busy || !webHidSupported}
        >
          <Usb class="ny-icon" aria-hidden="true" />
          실물 기기 연결
        </button>
      </div>
      {#if !webHidSupported}
        <p>이 브라우저에서는 실물 기기 연결을 지원하지 않습니다. 가상 기기와 스냅샷 비교는 그대로 쓸 수 있습니다.</p>
      {/if}
    </div>
  {/if}
{:else}
  {#if mirror.stale}
    <div class="ny-alert ny-alert--warn">
      <CircleAlert class="ny-icon" aria-hidden="true" />
      <div>
        <strong>실시간 이벤트가 도착했습니다</strong>
        <p>
          마지막으로 읽은 설정이 실제 기기 상태와 다를 수 있습니다. 다시 읽어 최신 값으로 맞춰 주세요.
          {#if mirror.staleSinceEventSeq !== null}
            (이벤트 #{mirror.staleSinceEventSeq})
          {/if}
        </p>
        <div class="ny-actions app-mt-2">
          <button class="ny-button ny-button--secondary ny-button--sm" type="button" onclick={onRefresh} disabled={busy}>
            <RefreshCw class="ny-icon ny-icon--sm" aria-hidden="true" />
            다시 읽기
          </button>
        </div>
      </div>
    </div>
  {/if}

  {#if isPoisoned}
    <div class="ny-alert ny-alert--danger">
      <CircleAlert class="ny-icon" aria-hidden="true" />
      <div>
        <strong>세션이 안전하게 격리되었습니다</strong>
        <p>응답 시간 초과로 세션이 잠겼습니다. 연결을 끊고 다시 연결해 주세요.</p>
      </div>
    </div>
  {/if}

  {#each warningItems as item (item.title)}
    <div class="ny-alert ny-alert--warn">
      <CircleAlert class="ny-icon" aria-hidden="true" />
      <div>
        <strong>{item.title}</strong>
        <p>{item.body}</p>
      </div>
    </div>
  {/each}

  <section class="app-card" aria-label="설정 요약">
    <div class="app-section-head">
      <div class="app-badge-row">
        <h2 class="ny-section-title app-section-title">
          {snapshot.device?.displayName ?? 'OP1 8K v2'}
        </h2>
        <span class="ny-badge">FW {snapshot.firmware?.display ?? '—'}</span>
        <span class="ny-badge">정규 프레임 1,040B</span>
        {#if mirror.usedFallback}
          <span class="ny-badge ny-badge--warn">A1 폴백 사용</span>
        {/if}
      </div>
      <span class="ny-caption app-muted">
        {mirror.shape} · 응답 {mirror.rawLength}바이트
        {#if mirror.generation !== snapshot.generation}
          · 이전 세대 미러
        {/if}
      </span>
    </div>

    <div class="app-grid app-grid--stats">
      <div class="app-stat">
        <span class="app-stat__label">폴링레이트</span>
        <span class="ny-data-value">{decoded.pollingHz.toLocaleString('ko-KR')} Hz</span>
        <span class="app-stat__hint">divider {decoded.pollingDivider} · 최대 8,000 Hz</span>
      </div>
      <div class="app-stat">
        <span class="app-stat__label">활성 CPI</span>
        <span class="ny-data-value">
          {activeStage ? `${activeStage.x} × ${activeStage.y}` : '—'}
        </span>
        <span class="app-stat__hint">
          {decoded.activeStageIndex + 1} / {decoded.cpiStageCount}단계
          {#if activeStage?.xySplit}
            · X/Y 분리
          {/if}
        </span>
      </div>
      <div class="app-stat">
        <span class="app-stat__label">LOD</span>
        <span class="ny-data-value">
          {decoded.lodMm === null ? '—' : `${decoded.lodMm.toFixed(1)} mm`}
        </span>
        <span class="app-stat__hint">
          인덱스 {decoded.lodIndex}
          {#if decoded.glassMode}
            · 글래스 모드
          {/if}
        </span>
      </div>
      <div class="app-stat">
        <span class="app-stat__label">스무딩 · CPI 다운시프트</span>
        <span class="app-stat__value">{smoothingLabelKo(decoded.smoothing)}</span>
        <span class="app-stat__hint">
          다운시프트 {downshiftLabelKo(decoded.cpiDownshift)} · raw {byteHex(decoded.byte27Raw)}
        </span>
      </div>
      <div class="app-stat">
        <span class="app-stat__label">리프트오프 LED</span>
        <span class="app-stat__value">
          {decoded.liftOffLed.ledKeptOnDuringLift ? '들었을 때 켜짐 유지' : '들었을 때 끔'}
        </span>
        <span class="app-stat__hint">raw {byteHex(decoded.liftOffLedRaw)} · 반전 비트</span>
      </div>
      <div class="app-stat">
        <span class="app-stat__label">왼쪽 클릭 확인</span>
        <span class="app-stat__value">{decoded.warnings.leftClickPresent ? '확인됨' : '없음'}</span>
        <span class="app-stat__hint">
          {decoded.warnings.leftHandedLikely ? '왼손잡이 배치로 보입니다' : '물리 5버튼 기준'}
        </span>
      </div>
    </div>

    {#if liveState}
      <div class="app-card--flat">
        <div class="app-section-head">
          <h3 class="ny-feed-title app-section-title">실시간 상태</h3>
          <span class="ny-caption app-muted">갱신 #{liveState.revision}</span>
        </div>
        <dl class="app-kv">
          <dt>활성 CPI 단계</dt>
          <dd>
            {liveState.activeStageIndex === null ? '—' : `${liveState.activeStageIndex + 1}단계`}
            {#if liveState.cpiStageCount !== null}
              / {liveState.cpiStageCount}단계
            {/if}
          </dd>
          <dt>폴링레이트</dt>
          <dd>{liveState.pollingHz === null ? '—' : `${liveState.pollingHz.toLocaleString('ko-KR')} Hz`}</dd>
          <dt>활성 CPI 값</dt>
          <dd>
            {liveState.cpiX === null || liveState.cpiY === null ? '—' : `${liveState.cpiX} × ${liveState.cpiY}`}
          </dd>
          <dt>마지막 이벤트</dt>
          <dd>{liveState.lastEventSeq === null ? '없음' : `#${liveState.lastEventSeq}`}</dd>
        </dl>
      </div>
    {/if}
  </section>

  <div class="app-grid app-grid--two">
    <section class="app-card" aria-label="센서 및 클릭 설정">
      <h2 class="ny-section-title app-section-title">센서 · 클릭 설정</h2>
      <dl class="app-kv">
        {#each sensorRows as row (row.label)}
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        {/each}
      </dl>
    </section>

    <section class="app-card" aria-label="CPI 단계">
      <div class="app-section-head">
        <h2 class="ny-section-title app-section-title">CPI 단계</h2>
        <span class="ny-caption app-muted">{decoded.cpiStageCount}단계 활성</span>
      </div>
      <div class="app-table-scroll">
        <table class="app-table">
          <thead>
            <tr>
              <th scope="col">단계</th>
              <th scope="col">상태</th>
              <th scope="col" class="app-num">X</th>
              <th scope="col" class="app-num">Y</th>
              <th scope="col">분리</th>
            </tr>
          </thead>
          <tbody>
            {#each decoded.cpiStages as stage (stage.index)}
              <tr>
                <th scope="row">{stage.index + 1}단계</th>
                <td>
                  {#if stage.active}
                    <span class="ny-badge ny-badge--accent">활성</span>
                  {:else}
                    <span class="ny-badge">비활성</span>
                  {/if}
                </td>
                <td class="app-num">{stage.x.toLocaleString('ko-KR')}</td>
                <td class="app-num">{stage.y.toLocaleString('ko-KR')}</td>
                <td>{stage.xySplit ? 'X/Y 분리' : '동일'}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  </div>

  <section class="app-card" aria-label="버튼 테이블">
    <div class="app-section-head">
      <h2 class="ny-section-title app-section-title">버튼 테이블 (8 × 7바이트)</h2>
      <span class="ny-caption app-muted">SPDT는 슬롯 0–1, 멀티클릭은 슬롯 0–4에만 의미가 있습니다</span>
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (scrollable read-only region) -->
    <div class="app-table-scroll" tabindex="0" role="region" aria-label="버튼 슬롯 표">
      <table class="app-table">
        <thead>
          <tr>
            <th scope="col">슬롯</th>
            <th scope="col">이름</th>
            <th scope="col">동작</th>
            <th scope="col">제어</th>
            <th scope="col">동작 바이트</th>
            <th scope="col">제어 raw</th>
          </tr>
        </thead>
        <tbody>
          {#each decoded.buttonSlots as slot (slot.slot)}
            <tr>
              <td class="app-num">{slot.slot}</td>
              <td class="app-nowrap">
                {buttonSlotNameKo(slot.name)}
                {#if slot.preserved}
                  <span class="ny-badge ny-badge--warn app-ml-inline">보존</span>
                {/if}
              </td>
              <td>{buttonActionLabelKo(slot.action)}</td>
              <td>
                {buttonControlLabelKo(slot.control)}
                {#if slot.controlPreserved && !slot.preserved}
                  <span class="ny-badge ny-badge--warn app-ml-inline">제어 보존</span>
                {/if}
              </td>
              <td class="app-mono">{slot.actionHex}</td>
              <td class="app-num">{byteHex(slot.controlRaw)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="ny-caption app-muted">
      슬롯 5는 숨김 CPI 순환 레코드로 보존하고, 슬롯 6–7의 휠 위/아래 동작은 해석하되 제어 바이트([112],
      [119], [126])만 보존합니다. 숨김 CPI Loop 파라미터 [107]과 멀티클릭 확인 [130]도 원본 그대로 보존합니다.
    </p>
  </section>
{/if}
