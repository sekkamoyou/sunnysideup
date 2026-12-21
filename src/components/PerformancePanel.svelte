<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { RotateCcw } from '@lucide/svelte';
  import { normalizeCpi, type DecodedConfig } from 'libyolk';
  import {
    isCpiSectionDirty,
    isPollingSectionDirty,
    revertCpiSection,
    revertPollingSection,
    type DriverDraft,
  } from '../lib/driver-draft.js';
  import { MOUSE_LED_COLORS } from '../lib/design-vectors.js';
  import { formatNumber, t } from '../lib/i18n.js';

  interface Props {
    draft: DriverDraft | null;
    base: DecodedConfig | null;
    selectedStage: number;
    onSelectStage: (index: number) => void;
    onUpdate: (mutator: (draft: DriverDraft) => void) => void;
  }

  let { draft, base, selectedStage, onSelectStage, onUpdate }: Props = $props();

  const pollingRates = [1000, 2000, 4000, 8000] as const;
  const quickValues = [400, 800, 1600, 3200, 6400] as const;

  const SCALE_ANCHORS = [
    { value: 10, ratio: 0 },
    { value: 400, ratio: 0.12 },
    { value: 800, ratio: 0.32 },
    { value: 1600, ratio: 0.52 },
    { value: 3200, ratio: 0.72 },
    { value: 10000, ratio: 0.86 },
    { value: 30000, ratio: 1 },
  ] as const;

  const SCALE_LABELS = [
    { value: 10, align: 'center' },
    { value: 400, align: 'center' },
    { value: 800, align: 'center' },
    { value: 1600, align: 'center' },
    { value: 3200, align: 'center' },
    { value: 10000, align: 'center' },
    { value: 30000, align: 'right' },
  ] as const;

  function cpiToRatio(value: number): number {
    const clamped = Math.min(30000, Math.max(10, value));
    for (let index = 0; index < SCALE_ANCHORS.length - 1; index += 1) {
      const current = SCALE_ANCHORS[index]!;
      const next = SCALE_ANCHORS[index + 1]!;
      if (clamped <= next.value) {
        const t =
          (Math.log(clamped) - Math.log(current.value)) /
          (Math.log(next.value) - Math.log(current.value));
        return current.ratio + (next.ratio - current.ratio) * Math.min(1, Math.max(0, t));
      }
    }
    return 1;
  }

  function ratioToCpi(ratio: number): number {
    const clamped = Math.min(1, Math.max(0, ratio));
    for (let index = 0; index < SCALE_ANCHORS.length - 1; index += 1) {
      const current = SCALE_ANCHORS[index]!;
      const next = SCALE_ANCHORS[index + 1]!;
      if (clamped <= next.ratio) {
        const t = (clamped - current.ratio) / (next.ratio - current.ratio);
        const value = Math.exp(
          Math.log(current.value) + Math.min(1, Math.max(0, t)) * (Math.log(next.value) - Math.log(current.value)),
        );
        return normalizeCpi(value);
      }
    }
    return normalizeCpi(30000);
  }

  const TICK_MARKS: readonly { readonly ratio: number; readonly major: boolean }[] = (() => {
    const marks: { ratio: number; major: boolean }[] = [];
    const minorsPerSegment = [6, 10, 10, 10, 7, 6];
    for (let index = 0; index < SCALE_ANCHORS.length; index += 1) {
      const anchor = SCALE_ANCHORS[index]!;
      marks.push({ ratio: anchor.ratio, major: true });
      const next = SCALE_ANCHORS[index + 1];
      if (!next) break;
      const minors = minorsPerSegment[index] ?? 6;
      for (let minor = 1; minor <= minors; minor += 1) {
        marks.push({
          ratio: anchor.ratio + ((next.ratio - anchor.ratio) * minor) / (minors + 1),
          major: false,
        });
      }
    }
    return marks;
  })();

  const disabled = $derived(draft === null || base === null);
  const selected = $derived(Math.min(3, Math.max(0, selectedStage)));
  const selectedDraftStage = $derived(draft?.stages[selected] ?? null);
  const count = $derived(draft?.cpiStageCount ?? 0);
  const activeIndex = $derived(
    draft ? Math.min(Math.max(0, draft.activeStageIndex), Math.max(0, draft.cpiStageCount - 1)) : 0,
  );
  const cpiDirty = $derived(base && draft ? isCpiSectionDirty(base, draft) : false);
  const showSetActive = $derived(!disabled && selected !== activeIndex && selected < count);
  const pollingDirty = $derived(base && draft ? isPollingSectionDirty(base, draft) : false);
  const glassMode = $derived(draft?.glassMode ?? false);

  function stageIsDirty(index: number): boolean {
    if (!base || !draft) return false;
    const original = base.cpiStages[index];
    const stage = draft.stages[index];
    if (!original || !stage) return false;
    return stage.xySplit !== original.xySplit || stage.x !== original.x || stage.y !== original.y;
  }

  function formatCpi(value: number): string {
    return formatNumber(value);
  }

  function scaleLabel(value: number): string {
    if (value === 10000) return '10K';
    if (value === 30000) return '30K';
    return formatNumber(value);
  }

  function setStageCpi(index: number, value: number, axis: 'both' | 'x' | 'y'): void {
    if (!Number.isFinite(value)) return;
    let normalized: number;
    try {
      normalized = normalizeCpi(value);
    } catch {
      return;
    }
    onUpdate((next) => {
      const stage = next.stages[index];
      if (!stage) return;
      if (!stage.xySplit || axis === 'both') {
        stage.x = normalized;
        stage.y = normalized;
      } else if (axis === 'x') {
        stage.x = normalized;
      } else {
        stage.y = normalized;
      }
    });
  }

  function handleCpiInput(event: Event, index: number, axis: 'both' | 'x' | 'y'): void {
    const input = event.currentTarget as HTMLInputElement;
    const digits = input.value.replace(/[^\d]/g, '');
    const stage = draft?.stages[index];
    const current = !stage ? 0 : axis === 'y' ? stage.y : stage.x;
    if (digits.length === 0) {
      input.value = formatCpi(current);
      return;
    }
    const parsed = Number.parseInt(digits, 10);
    if (!Number.isFinite(parsed)) {
      input.value = formatCpi(current);
      return;
    }
    let normalized: number;
    try {
      normalized = normalizeCpi(parsed);
    } catch {
      input.value = formatCpi(current);
      return;
    }
    input.value = formatCpi(normalized);
    setStageCpi(index, normalized, axis);
  }

  function handleSliderInput(event: Event, index: number, axis: 'both' | 'x' | 'y'): void {
    const input = event.currentTarget as HTMLInputElement;
    const ratio = Number(input.value) / 1000;
    if (!Number.isFinite(ratio)) return;
    setStageCpi(index, ratioToCpi(ratio), axis);
  }

  function toggleSplit(index: number, split: boolean): void {
    onUpdate((next) => {
      const stage = next.stages[index];
      if (!stage) return;
      stage.xySplit = split;
      if (!split) stage.y = stage.x;
    });
  }

  function setStageCount(nextCount: number): void {
    onUpdate((next) => {
      next.cpiStageCount = nextCount;
      if (next.activeStageIndex >= nextCount) next.activeStageIndex = nextCount - 1;
    });
    if (selectedStage >= nextCount) onSelectStage(nextCount - 1);
  }

  function handleCountKeydown(event: KeyboardEvent, option: number): void {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!disabled) setStageCount(option);
  }

  function setActiveStage(index: number): void {
    onUpdate((next) => {
      next.activeStageIndex = index;
    });
  }

  function revertCpi(): void {
    if (!base || !draft) return;
    const reverted = revertCpiSection(base, draft);
    onUpdate((next) => {
      next.cpiStageCount = reverted.cpiStageCount;
      next.activeStageIndex = reverted.activeStageIndex;
      next.stages = reverted.stages.map((stage) => ({ ...stage }));
    });
  }

  function revertPolling(): void {
    if (!base || !draft) return;
    const reverted = revertPollingSection(base, draft);
    onUpdate((next) => {
      next.pollingHz = reverted.pollingHz;
      next.liftOffLedDisableOnLift = reverted.liftOffLedDisableOnLift;
    });
  }

  function quickSelected(preset: number): boolean {
    if (!selectedDraftStage) return false;
    return selectedDraftStage.xySplit
      ? selectedDraftStage.x === preset && selectedDraftStage.y === preset
      : selectedDraftStage.x === preset;
  }

  interface StagePosition {
    readonly index: number;
    readonly value: number;
    readonly ratio: number;
  }

  function stagePositions(axis: 'both' | 'x' | 'y'): StagePosition[] {
    if (!draft) return [];
    const positions: StagePosition[] = [];
    const indices = new Set<number>();
    for (let index = 0; index < Math.min(4, draft.cpiStageCount); index += 1) indices.add(index);
    if (selected < 4) indices.add(selected);
    const sorted = [...indices].sort((a, b) => a - b);
    for (const index of sorted) {
      const stage = draft.stages[index];
      if (!stage) continue;
      const value = axis === 'y' ? stage.y : stage.x;
      positions.push({ index, value, ratio: cpiToRatio(value) });
    }
    return positions;
  }

  const sliderMode = $derived(selectedDraftStage?.xySplit ? 'xy' : 'single');
  const positionsX = $derived(stagePositions('x'));
  const positionsY = $derived(stagePositions('y'));
  const selectedAxisLed = $derived(MOUSE_LED_COLORS[selected] ?? MOUSE_LED_COLORS[0]);
</script>

<div class="ssu-panels">
  <section class="ny-panel ssu-card ssu-cpi-card" aria-labelledby="cpi-panel-title">
    <div class="ssu-card-head ssu-cpi-head">
      <div class="ssu-card-title-group">
        <h2 id="cpi-panel-title" class="ssu-card-title">CPI</h2>
        {#if cpiDirty}
          <span class="ssu-pending-dot" aria-hidden="true"></span>
        {/if}
      </div>
      <div class="ssu-card-actions">
        {#if cpiDirty && !disabled}
          <button class="ny-button ny-button--subtle ny-button--sm ssu-revert-btn" type="button" onclick={revertCpi}>
            <RotateCcw class="ny-icon" aria-hidden="true" />
            {t('perf.revert')}
          </button>
        {/if}
        {#if showSetActive}
          <button
            class="ny-button ny-button--outline ny-button--sm ssu-set-active-btn"
            type="button"
            onclick={() => setActiveStage(selected)}
          >
            {t('perf.setActive', { n: selected + 1 })}
          </button>
        {/if}
        {#if (cpiDirty || showSetActive) && !disabled}
          <span
            class="ssu-v-divider"
            class:ssu-cpi-divider--outline={showSetActive}
            aria-hidden="true"
          ></span>
        {/if}
        <div class="ssu-count-field" role="group" aria-labelledby="cpi-count-legend">
          <span id="cpi-count-legend" class="ssu-count-legend">{t('perf.countLegend')}</span>
          <div class="ssu-count-options">
            {#each [1, 2, 3, 4] as option (option)}
              <label class="ny-choice ssu-count-choice">
                <input
                  class="ny-radio"
                  type="radio"
                  name={`cpi-count-${option}`}
                  value={option}
                  checked={!disabled && option <= count}
                  disabled={disabled}
                  aria-label={t('perf.countAria', { n: option })}
                  onclick={() => {
                    if (!disabled) setStageCount(option);
                  }}
                  onkeydown={(event) => handleCountKeydown(event, option)}
                />
                <span class="ssu-count-digit" aria-hidden="true">{option}</span>
              </label>
            {/each}
          </div>
        </div>
      </div>
    </div>

    <div class="ssu-stages" role="radiogroup" aria-label={t('perf.stagesAria')}>
      {#each [0, 1, 2, 3] as index (index)}
        {@const stage = draft?.stages[index] ?? null}
        {@const stageColor = MOUSE_LED_COLORS[index] ?? MOUSE_LED_COLORS[0]}
        {@const unused = !disabled && index >= count}
        {@const cardSelected = !disabled && selected === index}
        <label
          class="ssu-stage-card"
          class:is-selected={cardSelected}
          class:is-unused={unused}
          class:is-active={!disabled && activeIndex === index}
          data-stage={index + 1}
        >
          <span class="ssu-stage-card__meta">
            <span class="ssu-stage-card__radio-label">
              <input
                class="ny-radio ssu-stage-card__radio"
                type="radio"
                name="cpi-stage-select"
                checked={cardSelected}
                disabled={disabled}
                aria-label={t('perf.stageSelectAria', { n: index + 1 })}
                onchange={() => onSelectStage(index)}
              />
              <span class="ssu-stage-card__label">
                <span
                  class="ssu-stage-card__led"
                  class:is-unused-led={unused}
                  style={disabled
                    ? 'background:var(--border-strong)'
                    : unused
                      ? `background:transparent;border:1px solid ${stageColor}`
                      : `background:${stageColor}`}
                  aria-hidden="true"
                ></span>
                <span class="ssu-stage-card__name">{t('perf.stageName', { n: index + 1 })}</span>
                {#if stageIsDirty(index)}
                  <span class="ssu-pending-dot" aria-hidden="true"></span>
                {/if}
              </span>
            </span>
            {#if !disabled && activeIndex === index}
              <span class="ny-badge ny-badge--ok ssu-stage-badge">{t('perf.current')}</span>
            {:else if unused}
              <span class="ny-badge ssu-stage-badge">{t('perf.unused')}</span>
            {/if}
          </span>
          <span class="ssu-stage-card__value">
            {#if disabled || !stage}
              <span class="ssu-stage-card__single">—</span>
            {:else if stage.xySplit}
              <span class="ssu-stage-card__axis">
                <span class="ssu-stage-card__axis-label">X</span>
                <span class="ssu-stage-card__number">{formatCpi(stage.x)}</span>
              </span>
              <span class="ssu-stage-card__axis">
                <span class="ssu-stage-card__axis-label">Y</span>
                <span class="ssu-stage-card__number">{formatCpi(stage.y)}</span>
              </span>
            {:else}
              <span class="ssu-stage-card__single">{formatCpi(stage.x)}</span>
            {/if}
          </span>
        </label>
      {/each}
    </div>

    <div class="ssu-cpi-editor" class:ssu-cpi-editor--disabled={disabled}>
      {#if !disabled}
        <div class="ssu-cpi-editor__notch-row" aria-hidden="true">
          {#each [0, 1, 2, 3] as column (column)}
            <span class="ssu-cpi-editor__notch-cell">
              {#if column === selected}
                <span class="ssu-cpi-editor__notch"></span>
              {/if}
            </span>
          {/each}
        </div>
      {/if}

      <div class="ssu-quick-row">
        <div class="ssu-quick" role="group" aria-label={t('perf.quickAria')}>
          {#if !disabled && sliderMode === 'xy'}
            <span class="ssu-quick__scope">{t('perf.xyTogether')}</span>
          {/if}
          {#each quickValues as preset (preset)}
            <button
              class="ny-chip ny-chip--sm ssu-quick-chip"
              type="button"
              aria-pressed={quickSelected(preset)}
              disabled={disabled}
              onclick={() => setStageCpi(selected, preset, 'both')}
            >
              {formatCpi(preset)}
            </button>
          {/each}
        </div>
        <label class="ny-choice ssu-xy-choice">
          <input
            class="ny-checkbox"
            type="checkbox"
            checked={!disabled && (selectedDraftStage?.xySplit ?? false)}
            disabled={disabled}
            onchange={(event) => toggleSplit(selected, event.currentTarget.checked)}
          />
          {t('perf.xySplit')}
        </label>
      </div>

      <div class="ssu-slider-wrap">
        {#if disabled || !selectedDraftStage}
          <div class="ssu-cpi-slider ssu-cpi-slider--single">
            <div class="ssu-cpi-slider__row">
              <input
                class="ny-input ssu-cpi-number"
                type="text"
                value="—"
                disabled
                aria-label={t('perf.cpiAria', { n: 1 })}
              />
              <div class="ssu-slider-row__track-area">
                <div class="ssu-slider-track" aria-hidden="true"></div>
                <div class="ssu-slider-scale" aria-hidden="true">
                  {#each SCALE_LABELS as item (item.value)}
                    <span
                      class="ssu-slider-scale__label"
                      class:is-right={item.align === 'right'}
                      style={`left:${cpiToRatio(item.value) * 100}%`}
                    >
                      {scaleLabel(item.value)}
                    </span>
                  {/each}
                </div>
              </div>
            </div>
          </div>
        {:else if sliderMode === 'single'}
          <div class="ssu-cpi-slider ssu-cpi-slider--single">
            <div class="ssu-cpi-slider__row">
              <input
                class="ny-input ssu-cpi-number"
                type="text"
                inputmode="numeric"
                value={formatCpi(selectedDraftStage.x)}
                aria-label={t('perf.cpiAria', { n: selected + 1 })}
                onchange={(event) => handleCpiInput(event, selected, 'both')}
              />
              <div class="ssu-slider-row__track-area">
                <div class="ssu-slider-numbers" aria-hidden="true">
                  {#each positionsX as position (position.index)}
                    <span class="ssu-slider-number" style={`left:${position.ratio * 100}%`}>{position.index + 1}</span>
                  {/each}
                </div>
                <div class="ssu-slider-track" aria-hidden="true">
                  <span
                    class="ssu-slider-track__active"
                    style={`width:${cpiToRatio(selectedDraftStage.x) * 100}%`}
                  ></span>
                </div>
                <div class="ssu-slider-ticks" aria-hidden="true">
                  {#each TICK_MARKS as tick, tickIndex (tickIndex)}
                    <span
                      class="ssu-slider-tick"
                      class:is-major={tick.major}
                      style={`left:${tick.ratio * 100}%`}
                    ></span>
                  {/each}
                </div>
                <div class="ssu-slider-pins" aria-hidden="true">
                  {#each positionsX as position (position.index)}
                    {#if position.index === selected}
                      <span
                        class="ssu-slider-knob"
                        style={`left:${position.ratio * 100}%`}
                      >
                        <span class="ssu-slider-knob__led" style={`background:${selectedAxisLed}`}></span>
                      </span>
                    {:else}
                      <span
                        class="ssu-slider-pin"
                        style={`left:${position.ratio * 100}%;background:${MOUSE_LED_COLORS[position.index] ?? MOUSE_LED_COLORS[0]}`}
                      ></span>
                    {/if}
                  {/each}
                </div>
                <input
                  class="ssu-cpi-range"
                  type="range"
                  min="0"
                  max="1000"
                  step="1"
                  value={Math.round(cpiToRatio(selectedDraftStage.x) * 1000)}
                  aria-label={t('perf.cpiSliderAria', { n: selected + 1 })}
                  aria-valuetext={`${formatCpi(selectedDraftStage.x)} CPI`}
                  oninput={(event) => handleSliderInput(event, selected, 'both')}
                />
                <div class="ssu-slider-scale" aria-hidden="true">
                  {#each SCALE_LABELS as item (item.value)}
                    <span
                      class="ssu-slider-scale__label"
                      class:is-right={item.align === 'right'}
                      class:is-current={cpiToRatio(selectedDraftStage.x) === cpiToRatio(item.value)}
                      style={`left:${cpiToRatio(item.value) * 100}%`}
                    >
                      {scaleLabel(item.value)}
                    </span>
                  {/each}
                </div>
              </div>
            </div>
          </div>
        {:else}
          <div class="ssu-cpi-slider ssu-cpi-slider--xy">
            <div class="ssu-cpi-slider__row ssu-cpi-slider__row--x">
              <span class="ssu-axis-label" aria-hidden="true">X</span>
              <input
                class="ny-input ssu-cpi-number"
                type="text"
                inputmode="numeric"
                value={formatCpi(selectedDraftStage.x)}
                aria-label={t('perf.cpiXAria', { n: selected + 1 })}
                onchange={(event) => handleCpiInput(event, selected, 'x')}
              />
              <div class="ssu-slider-row__track-area">
                <div class="ssu-slider-numbers" aria-hidden="true">
                  {#each positionsX as position (position.index)}
                    <span class="ssu-slider-number" style={`left:${position.ratio * 100}%`}>{position.index + 1}</span>
                  {/each}
                </div>
                <div class="ssu-slider-track" aria-hidden="true">
                  <span
                    class="ssu-slider-track__active"
                    style={`width:${cpiToRatio(selectedDraftStage.x) * 100}%`}
                  ></span>
                </div>
                <div class="ssu-slider-pins" aria-hidden="true">
                  {#each positionsX as position (position.index)}
                    {#if position.index === selected}
                      <span class="ssu-slider-knob" style={`left:${position.ratio * 100}%`}>
                        <span class="ssu-slider-knob__led" style={`background:${selectedAxisLed}`}></span>
                      </span>
                    {:else}
                      <span
                        class="ssu-slider-pin"
                        style={`left:${position.ratio * 100}%;background:${MOUSE_LED_COLORS[position.index] ?? MOUSE_LED_COLORS[0]}`}
                      ></span>
                    {/if}
                  {/each}
                </div>
                <input
                  class="ssu-cpi-range"
                  type="range"
                  min="0"
                  max="1000"
                  step="1"
                  value={Math.round(cpiToRatio(selectedDraftStage.x) * 1000)}
                  aria-label={t('perf.cpiXSliderAria', { n: selected + 1 })}
                  aria-valuetext={`${formatCpi(selectedDraftStage.x)} CPI`}
                  oninput={(event) => handleSliderInput(event, selected, 'x')}
                />
              </div>
            </div>
            <div class="ssu-cpi-slider__row ssu-cpi-slider__row--y">
              <span class="ssu-axis-label" aria-hidden="true">Y</span>
              <input
                class="ny-input ssu-cpi-number"
                type="text"
                inputmode="numeric"
                value={formatCpi(selectedDraftStage.y)}
                aria-label={t('perf.cpiYAria', { n: selected + 1 })}
                onchange={(event) => handleCpiInput(event, selected, 'y')}
              />
              <div class="ssu-slider-row__track-area">
                <div class="ssu-slider-track" aria-hidden="true">
                  <span
                    class="ssu-slider-track__active"
                    style={`width:${cpiToRatio(selectedDraftStage.y) * 100}%`}
                  ></span>
                </div>
                <div class="ssu-slider-pins" aria-hidden="true">
                  {#each positionsY as position (position.index)}
                    {#if position.index === selected}
                      <span class="ssu-slider-knob" style={`left:${position.ratio * 100}%`}>
                        <span class="ssu-slider-knob__led" style={`background:${selectedAxisLed}`}></span>
                      </span>
                    {:else}
                      <span
                        class="ssu-slider-pin"
                        style={`left:${position.ratio * 100}%;background:${MOUSE_LED_COLORS[position.index] ?? MOUSE_LED_COLORS[0]}`}
                      ></span>
                    {/if}
                  {/each}
                </div>
                <input
                  class="ssu-cpi-range"
                  type="range"
                  min="0"
                  max="1000"
                  step="1"
                  value={Math.round(cpiToRatio(selectedDraftStage.y) * 1000)}
                  aria-label={t('perf.cpiYSliderAria', { n: selected + 1 })}
                  aria-valuetext={`${formatCpi(selectedDraftStage.y)} CPI`}
                  oninput={(event) => handleSliderInput(event, selected, 'y')}
                />
                <div class="ssu-slider-scale" aria-hidden="true">
                  {#each SCALE_LABELS as item (item.value)}
                    <span
                      class="ssu-slider-scale__label"
                      class:is-right={item.align === 'right'}
                      class:is-current={cpiToRatio(selectedDraftStage.x) === cpiToRatio(item.value)}
                      style={`left:${cpiToRatio(item.value) * 100}%`}
                    >
                      {scaleLabel(item.value)}
                    </span>
                  {/each}
                </div>
              </div>
            </div>
          </div>
        {/if}
      </div>
    </div>
  </section>

  <section class="ny-panel ssu-card ssu-polling-card" aria-labelledby="polling-panel-title">
    <div class="ssu-card-head ssu-polling-head">
      <div class="ssu-card-title-group">
        <h2 id="polling-panel-title" class="ssu-card-title">{t('perf.pollingTitle')}</h2>
        {#if pollingDirty}
          <span class="ssu-pending-dot" aria-hidden="true"></span>
        {/if}
      </div>
      {#if pollingDirty && !disabled}
        <div class="ssu-card-actions">
          <button
            class="ny-button ny-button--subtle ny-button--sm ssu-revert-btn"
            type="button"
            onclick={revertPolling}
          >
            <RotateCcw class="ny-icon" aria-hidden="true" />
            {t('perf.revert')}
          </button>
        </div>
      {/if}
    </div>

    <div class="ssu-polling__controls">
      <div class="ssu-polling__radios" role="radiogroup" aria-label={t('perf.pollingAria')}>
        {#each pollingRates as rate (rate)}
          <label class="ny-choice ssu-polling-choice">
            <input
              class="ny-radio"
              type="radio"
              name="polling-rate"
              value={rate}
              checked={!disabled && draft?.pollingHz === rate}
              disabled={disabled || glassMode}
              onchange={() =>
                onUpdate((next) => {
                  next.pollingHz = rate;
                })}
            />
            {t('common.hz', { value: formatNumber(rate) })}
          </label>
        {/each}
      </div>
      <hr class="ny-divider ssu-polling__divider" />
      <label class="ny-choice ssu-polling-led">
        <input
          class="ny-checkbox"
          type="checkbox"
          checked={!disabled && (draft?.liftOffLedDisableOnLift ?? false)}
          disabled={disabled}
          onchange={(event) => {
            const checked = event.currentTarget.checked;
            onUpdate((next) => {
              next.liftOffLedDisableOnLift = checked;
            });
          }}
        />
        {t('perf.ledOff')}
      </label>
    </div>
    {#if glassMode && !disabled}
      <p class="ny-field__hint ssu-polling__hint">{t('perf.glassLockedHint')}</p>
    {/if}
  </section>
</div>
