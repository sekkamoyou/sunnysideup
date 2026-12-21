<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { ChevronDown } from '@lucide/svelte';
  import { normalizeCpi, resolveLodMm, type DecodedConfig } from 'libyolk';
  import type { DriverDraft } from '../lib/driver-draft.js';

  type TabId = 'performance' | 'sensor' | 'switches';

  interface Props {
    draft: DriverDraft;
    base: DecodedConfig;
    readOnlyPreview: boolean;
    onUpdate: (mutator: (draft: DriverDraft) => void) => void;
  }

  let { draft, base, readOnlyPreview, onUpdate }: Props = $props();

  let activeTab = $state<TabId>('performance');
  let tablistEl: HTMLDivElement;

  const tabs: readonly { id: TabId; label: string }[] = [
    { id: 'performance', label: '성능' },
    { id: 'sensor', label: '센서' },
    { id: 'switches', label: '스위치 · 클릭' },
  ];

  const pollingRates = [1000, 2000, 4000, 8000] as const;
  const cpiPresets = [400, 800, 1600, 3200] as const;
  const switchModes = [
    { mode: 'gx-speed', label: 'GX Speed' },
    { mode: 'gx-safe', label: 'GX Safe' },
    { mode: 'off', label: '끄기 (멀티클릭)' },
  ] as const;

  function moveTab(event: KeyboardEvent, index: number): void {
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const tab = tabs[index];
      if (tab) activeTab = tab.id;
      return;
    } else {
      return;
    }
    event.preventDefault();
    tablistEl?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  function valueOf(event: Event): number {
    return Number.parseInt((event.currentTarget as HTMLInputElement).value, 10);
  }

  function clampInteger(value: number, min: number, max: number, fallback: number): number {
    if (!Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, Math.round(value)));
  }

  function setStageCpi(index: number, value: number, axis: 'both' | 'x' | 'y'): void {
    if (!Number.isFinite(value)) return;
    const normalized = normalizeCpi(value);
    onUpdate((next) => {
      const stage = next.stages[index];
      if (!stage) return;
      if (!stage.xySplit || axis === 'both') {
        stage.x = normalized;
        stage.y = normalized;
      } else if (axis === 'x') {
        stage.x = normalized;
        if (!stage.xySplit) stage.y = normalized;
      } else {
        stage.y = normalized;
        if (!stage.xySplit) stage.x = normalized;
      }
    });
  }

  function toggleSplit(index: number, split: boolean): void {
    onUpdate((next) => {
      const stage = next.stages[index];
      if (!stage) return;
      stage.xySplit = split;
      if (!split) {
        stage.x = stage.x;
        stage.y = stage.x;
      }
    });
  }

  function toggleGlass(checked: boolean): void {
    onUpdate((next) => {
      next.glassMode = checked;
      if (checked && next.lodIndex > 1) next.lodIndex = 0;
      if (!checked && next.lodIndex <= 1) next.lodIndex = 3;
    });
  }

  function setMulticlick(slot: number, value: number): void {
    const clamped = clampInteger(value, 0, 25, 0);
    onUpdate((next) => {
      const button = next.buttons[slot];
      if (button) button.multiclick = clamped;
    });
  }

  function setAngleTuning(value: number): void {
    const clamped = clampInteger(value, -127, 127, 0);
    onUpdate((next) => {
      next.angleTuning = clamped;
    });
  }

  const lodOptions = $derived(
    draft.glassMode
      ? [
          { value: 0, label: '1.0 mm' },
          { value: 1, label: '2.0 mm' },
        ]
      : Array.from({ length: 11 }, (_, index) => ({
          value: index,
          label: `${(resolveLodMm(index, false) ?? 0).toFixed(1)} mm`,
        })),
  );

  const smoothingOptions = $derived([
    { value: 0, label: 'Ripple Control 끄기' },
    { value: 1, label: 'Ripple Control 켜기' },
    { value: 2, label: '강제 끄기' },
    ...(base.smoothingBits === 3
      ? [{ value: 3, label: '강제 끄기 (기본 대체 · raw 3)' }]
      : []),
  ]);

  const downshiftOptions = [
    { value: 0, label: '기본값' },
    { value: 1, label: '중간 타이머만' },
    { value: 2, label: '강제 끄기' },
    { value: 3, label: '짧은 타이머만' },
  ] as const;
</script>

<div class="ssu-settings">
  {#if readOnlyPreview}
    <div class="ny-alert" role="note">
      <div>
        <p>
          현재 실물 마우스는 읽기·미리보기 모드예요. 설정을 자유롭게 바꿔 보며 차이를 확인할 수 있고, USBPcap
          검증이 끝나면 실제 적용이 열립니다.
        </p>
      </div>
    </div>
  {/if}

  <div class="ssu-tabs-scroll">
    <div
      class="ny-tabs"
      role="tablist"
      tabindex="-1"
      aria-label="OP1 8K v2 설정"
      bind:this={tablistEl}
      onkeydown={(event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement) || target.getAttribute('role') !== 'tab') return;
        const index = tabs.findIndex((tab) => tab.id === target.dataset['tab']);
        if (index >= 0) moveTab(event, index);
      }}
    >
      {#each tabs as tab, index (tab.id)}
        <button
          class="ny-tab"
          type="button"
          role="tab"
          id={`driver-tab-${tab.id}`}
          aria-selected={activeTab === tab.id}
          aria-controls={`driver-panel-${tab.id}`}
          tabindex={activeTab === tab.id ? 0 : -1}
          data-tab={tab.id}
          onclick={() => (activeTab = tab.id)}
          onkeydown={(event) => moveTab(event, index)}
        >
          {tab.label}
        </button>
      {/each}
    </div>
  </div>

  <div
    class="ny-tabpanel ssu-driver-panel"
    role="tabpanel"
    id="driver-panel-performance"
    aria-labelledby="driver-tab-performance"
    tabindex="0"
    hidden={activeTab !== 'performance'}
  >
    <div class="ny-sections">
      <section class="ny-section" aria-labelledby="cpi-panel-title">
          <div class="ny-panel ny-material--layer">
        <div class="ssu-panel-head">
          <div class="ny-stack">
            <h2 id="cpi-panel-title" class="ny-section-title">CPI 단계</h2>
            <p class="ny-caption">단계 수를 고르고 각 단계의 감도를 조정해요.</p>
          </div>
        </div>

        <div class="ny-field">
          <span class="ny-field__label" id="cpi-count-label">활성 CPI 단계 수</span>
          <div class="ny-button-group" role="group" aria-label="활성 CPI 단계 수">
            {#each [1, 2, 3, 4] as count (count)}
              <button
                class="ny-button ny-button--secondary ny-button--sm"
                type="button"
                aria-pressed={draft.cpiStageCount === count}
                onclick={() =>
                  onUpdate((next) => {
                    next.cpiStageCount = count;
                    if (next.activeStageIndex >= count) next.activeStageIndex = count - 1;
                  })}
              >
                {count}단계
              </button>
            {/each}
          </div>
        </div>

        <ul class="ny-list--compact ssu-cpi-list" aria-label="CPI 단계 설정">
          {#each draft.stages as stage, index (index)}
            <li
              class="ny-list-row ny-list-row--top ssu-cpi-row"
              class:ssu-cpi-row--inactive={index >= draft.cpiStageCount}
            >
              <div class="ssu-cpi-head">
                <label class="ny-choice">
                  <input
                    class="ny-radio"
                    type="radio"
                    name="active-cpi-stage"
                    checked={draft.activeStageIndex === index}
                    disabled={index >= draft.cpiStageCount}
                    onchange={() =>
                      onUpdate((next) => {
                        next.activeStageIndex = index;
                      })}
                  />
                  <span>{index + 1}단계</span>
                </label>
                <label class="ny-choice">
                  <input
                    class="ny-checkbox"
                    type="checkbox"
                    checked={stage.xySplit}
                    onchange={(event) => toggleSplit(index, event.currentTarget.checked)}
                  />
                  X/Y 분리
                </label>
              </div>

              <div class="ssu-cpi-controls">
                {#if stage.xySplit}
                  <div class="ny-field ssu-cpi-axis">
                    <label class="ny-field__label" for={`cpi-${index}-x-range`}>X</label>
                    <div class="ssu-slider-row">
                      <input
                        id={`cpi-${index}-x-range`}
                        class="ssu-range"
                        type="range"
                        min="10"
                        max="30000"
                        step="10"
                        value={stage.x}
                        oninput={(event) => setStageCpi(index, valueOf(event), 'x')}
                      />
                      <input
                        class="ny-input ny-input--mono ssu-number-input"
                        type="number"
                        min="10"
                        max="30000"
                        step="10"
                        value={stage.x}
                        aria-label={`${index + 1}단계 X CPI`}
                        onchange={(event) => setStageCpi(index, valueOf(event), 'x')}
                      />
                    </div>
                  </div>
                  <div class="ny-field ssu-cpi-axis">
                    <label class="ny-field__label" for={`cpi-${index}-y-range`}>Y</label>
                    <div class="ssu-slider-row">
                      <input
                        id={`cpi-${index}-y-range`}
                        class="ssu-range"
                        type="range"
                        min="10"
                        max="30000"
                        step="10"
                        value={stage.y}
                        oninput={(event) => setStageCpi(index, valueOf(event), 'y')}
                      />
                      <input
                        class="ny-input ny-input--mono ssu-number-input"
                        type="number"
                        min="10"
                        max="30000"
                        step="10"
                        value={stage.y}
                        aria-label={`${index + 1}단계 Y CPI`}
                        onchange={(event) => setStageCpi(index, valueOf(event), 'y')}
                      />
                    </div>
                  </div>
                {:else}
                  <div class="ny-field ssu-cpi-axis">
                    <label class="ny-field__label" for={`cpi-${index}-range`}>CPI</label>
                    <div class="ssu-slider-row">
                      <input
                        id={`cpi-${index}-range`}
                        class="ssu-range"
                        type="range"
                        min="10"
                        max="30000"
                        step="10"
                        value={stage.x}
                        oninput={(event) => setStageCpi(index, valueOf(event), 'both')}
                      />
                      <input
                        class="ny-input ny-input--mono ssu-number-input"
                        type="number"
                        min="10"
                        max="30000"
                        step="10"
                        value={stage.x}
                        aria-label={`${index + 1}단계 CPI`}
                        onchange={(event) => setStageCpi(index, valueOf(event), 'both')}
                      />
                    </div>
                  </div>
                {/if}
                <div class="ny-actions ssu-preset-row" role="group" aria-label={`${index + 1}단계 빠른 프리셋`}>
                  {#each cpiPresets as preset (preset)}
                    <button
                      class="ny-button ny-button--subtle ny-button--sm"
                      type="button"
                      onclick={() => setStageCpi(index, preset, 'both')}
                    >
                      {preset}
                    </button>
                  {/each}
                </div>
              </div>
            </li>
          {/each}
        </ul>
      </div>
        </section>

      <section class="ny-section" aria-labelledby="polling-panel-title">
          <div class="ny-panel ny-material--layer">
        <div class="ny-stack">
          <h2 id="polling-panel-title" class="ny-section-title">폴링레이트</h2>
          <p class="ny-caption">마우스가 PC에 위치를 보고하는 주기를 선택해요. 글래스 모드에서는 폴링레이트가 고정돼요.</p>
        </div>
        <div class="ny-button-group" role="group" aria-label="폴링레이트">
          {#each pollingRates as rate (rate)}
            <button
              class="ny-button ny-button--secondary ny-button--sm"
              type="button"
              aria-pressed={draft.pollingHz === rate}
              disabled={draft.glassMode}
              onclick={() =>
                onUpdate((next) => {
                  next.pollingHz = rate;
                })}
            >
              {rate.toLocaleString('ko-KR')} Hz
            </button>
          {/each}
        </div>
        {#if draft.glassMode}
          <p class="ny-field__hint">글래스 모드가 켜져 있어 폴링레이트를 바꿀 수 없어요.</p>
        {/if}
      </div>
        </section>
    </div>
  </div>

  <div
    class="ny-tabpanel ssu-driver-panel"
    role="tabpanel"
    id="driver-panel-sensor"
    aria-labelledby="driver-tab-sensor"
    tabindex="0"
    hidden={activeTab !== 'sensor'}
  >
    <div class="ny-sections">
      <section class="ny-section" aria-labelledby="lod-panel-title">
          <div class="ny-panel ny-material--layer">
        <div class="ny-stack">
          <h2 id="lod-panel-title" class="ny-section-title">리프트오프 거리 · 글래스 모드</h2>
          <p class="ny-caption">표면에서 들어 올렸을 때 센서가 반응을 멈추는 높이를 정해요.</p>
        </div>

        <label class="ny-choice">
          <input
            class="ny-checkbox"
            type="checkbox"
            checked={draft.glassMode}
            onchange={(event) => toggleGlass(event.currentTarget.checked)}
          />
          글래스 모드
        </label>
        <p class="ny-field__hint">
          {#if draft.glassMode}
            글래스 모드에서는 LOD가 1.0 mm 또는 2.0 mm로 동작하고 폴링레이트가 고정돼요.
          {:else}
            유리 패드처럼 반사되는 표면에서도 안정적으로 추적해요.
          {/if}
        </p>

        <label class="ny-field" for="lod-select">
          <span class="ny-field__label">리프트오프 거리 (LOD)</span>
          <span class="ny-select">
            <select
              id="lod-select"
              value={draft.lodIndex}
              onchange={(event) =>
                onUpdate((next) => {
                  next.lodIndex = Number(event.currentTarget.value);
                })}
            >
              {#each lodOptions as option (option.value)}
                <option value={option.value}>{option.label}</option>
              {/each}
            </select>
            <ChevronDown class="ny-icon" aria-hidden="true" />
          </span>
        </label>

        <label class="ny-choice">
          <input
            class="ny-checkbox"
            type="checkbox"
            checked={draft.liftOffLedDisableOnLift}
            onchange={(event) =>
              onUpdate((next) => {
                next.liftOffLedDisableOnLift = event.currentTarget.checked;
              })}
          />
          리프트오프 시 LED 끄기
        </label>
      </div>
        </section>

      <section class="ny-section" aria-labelledby="sensor-tuning-title">
          <div class="ny-panel ny-material--layer">
        <div class="ny-stack">
          <h2 id="sensor-tuning-title" class="ny-section-title">센서 보정 · 튜닝</h2>
          <p class="ny-caption">센서의 반응 방식과 각도 보정을 세밀하게 맞춰요.</p>
        </div>

        <div class="ny-form-grid">
          <label class="ny-choice">
            <input
              class="ny-checkbox"
              type="checkbox"
              checked={draft.motionSync}
              onchange={(event) =>
                onUpdate((next) => {
                  next.motionSync = event.currentTarget.checked;
                })}
            />
            Motion Sync
          </label>
          <label class="ny-choice">
            <input
              class="ny-checkbox"
              type="checkbox"
              checked={draft.angleSnapping}
              onchange={(event) =>
                onUpdate((next) => {
                  next.angleSnapping = event.currentTarget.checked;
                })}
            />
            Angle Snapping
          </label>
          <label class="ny-choice">
            <input
              class="ny-checkbox"
              type="checkbox"
              checked={draft.forceMaxSensorFps}
              onchange={(event) =>
                onUpdate((next) => {
                  next.forceMaxSensorFps = event.currentTarget.checked;
                })}
            />
            최대 센서 FPS 유지
          </label>
        </div>

        <div class="ny-field">
          <div class="ny-field__meta">
            <label class="ny-field__label" for="angle-tuning-range">센서 각도 보정</label>
            <span class="ny-field__hint">{draft.angleTuning}°</span>
          </div>
          <div class="ssu-slider-row">
            <input
              id="angle-tuning-range"
              class="ssu-range"
              type="range"
              min="-127"
              max="127"
              step="1"
              value={draft.angleTuning}
              oninput={(event) => setAngleTuning(valueOf(event))}
            />
            <input
              class="ny-input ny-input--mono ssu-number-input"
              type="number"
              min="-127"
              max="127"
              step="1"
              value={draft.angleTuning}
              aria-label="센서 각도 보정"
              onchange={(event) => setAngleTuning(valueOf(event))}
            />
            <button
              class="ny-button ny-button--secondary ny-button--sm"
              type="button"
              onclick={() => setAngleTuning(0)}
            >
              0°로 초기화
            </button>
          </div>
        </div>

        <label class="ny-field" for="smoothing-select">
          <span class="ny-field__label">스무딩 튜닝 (Smoothing)</span>
          <span class="ny-select">
            <select
              id="smoothing-select"
              value={draft.smoothingBits}
              onchange={(event) =>
                onUpdate((next) => {
                  next.smoothingBits = Number(event.currentTarget.value);
                })}
            >
              {#each smoothingOptions as option (option.value)}
                <option value={option.value}>{option.label}</option>
              {/each}
            </select>
            <ChevronDown class="ny-icon" aria-hidden="true" />
          </span>
        </label>

        <label class="ny-field" for="downshift-select">
          <span class="ny-field__label">CPI 다운시프트 튜닝</span>
          <span class="ny-select">
            <select
              id="downshift-select"
              value={draft.cpiDownshiftBits}
              onchange={(event) =>
                onUpdate((next) => {
                  next.cpiDownshiftBits = Number(event.currentTarget.value);
                })}
            >
              {#each downshiftOptions as option (option.value)}
                <option value={option.value}>{option.label}</option>
              {/each}
            </select>
            <ChevronDown class="ny-icon" aria-hidden="true" />
          </span>
        </label>
      </div>
        </section>
    </div>
  </div>

  <div
    class="ny-tabpanel ssu-driver-panel"
    role="tabpanel"
    id="driver-panel-switches"
    aria-labelledby="driver-tab-switches"
    tabindex="0"
    hidden={activeTab !== 'switches'}
  >
    <div class="ny-sections">
      <section class="ny-section" aria-labelledby="spdt-panel-title">
          <div class="ny-panel ny-material--layer">
        <div class="ny-stack">
          <h2 id="spdt-panel-title" class="ny-section-title">메인 스위치 SPDT 모드</h2>
          <p class="ny-caption">좌클릭과 우클릭의 클릭 반응을 고를 수 있어요.</p>
        </div>

        {#each [0, 1] as slot (slot)}
          {@const button = draft.buttons[slot]!}
          <div class="ny-field">
            <span class="ny-field__label">{slot === 0 ? '좌클릭' : '우클릭'}</span>
            <div class="ny-button-group" role="group" aria-label={`${slot === 0 ? '좌클릭' : '우클릭'} 스위치 모드`}>
              {#each switchModes as option (option.mode)}
                <button
                  class="ny-button ny-button--secondary ny-button--sm"
                  type="button"
                  aria-pressed={button.spdtMode === option.mode}
                  onclick={() =>
                    onUpdate((next) => {
                      const target = next.buttons[slot];
                      if (target) target.spdtMode = option.mode;
                    })}
                >
                  {option.label}
                </button>
              {/each}
            </div>
            {#if button.spdtMode === 'off'}
              <div class="ny-field ssu-multiclick-field">
                <label class="ny-field__label" for={`spdt-multiclick-range-${slot}`}>
                  멀티클릭 필터 {button.multiclick}
                </label>
                <div class="ssu-slider-row">
                  <input
                    id={`spdt-multiclick-range-${slot}`}
                    class="ssu-range"
                    type="range"
                    min="0"
                    max="25"
                    step="1"
                    value={button.multiclick}
                    oninput={(event) => setMulticlick(slot, valueOf(event))}
                  />
                  <input
                    class="ny-input ny-input--mono ssu-number-input"
                    type="number"
                    min="0"
                    max="25"
                    step="1"
                    value={button.multiclick}
                    aria-label={`${slot === 0 ? '좌클릭' : '우클릭'} 멀티클릭 필터`}
                    onchange={(event) => setMulticlick(slot, valueOf(event))}
                  />
                </div>
              </div>
            {/if}
          </div>
        {/each}
      </div>
        </section>

      <section class="ny-section" aria-labelledby="aux-multiclick-title">
          <div class="ny-panel ny-material--layer">
        <div class="ny-stack">
          <h2 id="aux-multiclick-title" class="ny-section-title">보조 버튼 멀티클릭 필터</h2>
          <p class="ny-caption">보조 버튼이 짧게 여러 번 눌리는 현상을 줄여요.</p>
        </div>
        {#each [2, 3, 4] as slot (slot)}
          {@const button = draft.buttons[slot]!}
          <div class="ny-field">
            <label class="ny-field__label" for={`aux-multiclick-range-${slot}`}>
              {button.name} · {button.multiclick}
            </label>
            <div class="ssu-slider-row">
              <input
                id={`aux-multiclick-range-${slot}`}
                class="ssu-range"
                type="range"
                min="0"
                max="25"
                step="1"
                value={button.multiclick}
                oninput={(event) => setMulticlick(slot, valueOf(event))}
              />
              <input
                class="ny-input ny-input--mono ssu-number-input"
                type="number"
                min="0"
                max="25"
                step="1"
                value={button.multiclick}
                aria-label={`${button.name} 멀티클릭 필터`}
                onchange={(event) => setMulticlick(slot, valueOf(event))}
              />
            </div>
          </div>
        {/each}
      </div>
        </section>

      <section class="ny-section" aria-labelledby="click-filter-title">
          <div class="ny-panel ny-material--layer">
        <div class="ny-stack">
          <h2 id="click-filter-title" class="ny-section-title">클릭 · 모션 필터</h2>
          <p class="ny-caption">불필요한 클릭과 손떨림을 걸러내요.</p>
        </div>
        <div class="ny-form-grid">
          <label class="ny-choice">
            <input
              class="ny-checkbox"
              type="checkbox"
              checked={draft.slamclick}
              onchange={(event) =>
                onUpdate((next) => {
                  next.slamclick = event.currentTarget.checked;
                })}
            />
            Slamclick 필터
          </label>
          <label class="ny-choice">
            <input
              class="ny-checkbox"
              type="checkbox"
              checked={draft.motionJitter}
              onchange={(event) =>
                onUpdate((next) => {
                  next.motionJitter = event.currentTarget.checked;
                })}
            />
            Motion Jitter 필터
          </label>
        </div>
      </div>
        </section>
    </div>
  </div>
</div>
