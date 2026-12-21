<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { ChevronDown, Minus, Plus } from '@lucide/svelte';
  import { resolveLodMm, type DecodedConfig } from 'libyolk';
  import type { DriverDraft } from '../lib/driver-draft.js';
  import AngleRuler from './AngleRuler.svelte';
  import { t } from '../lib/i18n.js';
  import HelpTip from './HelpTip.svelte';

  interface Props {
    draft: DriverDraft;
    base: DecodedConfig;
    /** Polling rate actually read from the connected device (not the local baseline). */
    devicePollingHz: number;
    onUpdate: (mutator: (draft: DriverDraft) => void) => void;
  }

  let { draft, base, devicePollingHz, onUpdate }: Props = $props();

  let compact = $state(false);

  onMount(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(max-width: 1360px), (max-height: 880px)');
    const update = () => {
      compact = query.matches;
    };
    update();
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', update);
      return () => query.removeEventListener('change', update);
    }
    query.addListener?.(update);
    return () => query.removeListener?.(update);
  });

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

  const rippleOptions = $derived([
    { bits: 0, label: t('sensor.rippleOff') },
    { bits: 1, label: t('sensor.rippleOn') },
    { bits: 2, label: t('sensor.rippleForceOff') },
    ...(base.smoothingBits === 3 || draft.smoothingBits === 3
      ? [{ bits: 3, label: t('sensor.rippleForceOffAlt') }]
      : []),
  ]);

  const downshiftOptions = $derived([
    { value: 0, label: t('downshift.default') },
    { value: 1, label: t('downshift.medium') },
    { value: 2, label: t('downshift.force-off') },
    { value: 3, label: t('downshift.light') },
  ]);

  function toggleGlass(checked: boolean): void {
    onUpdate((next) => {
      next.glassMode = checked;
      if (checked) {
        // Glass Mode locks polling to the polling rate actually read from the device.
        next.pollingHz = devicePollingHz;
        if (next.lodIndex > 1) next.lodIndex = 0;
      }
      if (!checked && next.lodIndex <= 1) next.lodIndex = 3;
    });
  }

  function setLod(index: number): void {
    onUpdate((next) => {
      next.lodIndex = index;
    });
  }

  function clampAngle(value: number, fallback: number): number {
    if (!Number.isFinite(value)) return fallback;
    return Math.min(127, Math.max(-127, Math.round(value)));
  }

  function setAngleTuning(value: number): void {
    const fallback = draft.angleTuning;
    const clamped = clampAngle(value, fallback);
    onUpdate((next) => {
      next.angleTuning = clamped;
    });
  }

  function handleAngleInput(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const cleaned = input.value.replace(/[^\d-]/g, '');
    const parsed = cleaned === '' || cleaned === '-' ? Number.NaN : Number.parseInt(cleaned, 10);
    const next = Number.isFinite(parsed) ? clampAngle(parsed, draft.angleTuning) : draft.angleTuning;
    input.value = `${next}°`;
    if (next !== draft.angleTuning) setAngleTuning(next);
  }

  function setSmoothing(bits: number): void {
    onUpdate((next) => {
      next.smoothingBits = bits;
    });
  }

  function setDownshift(bits: number): void {
    onUpdate((next) => {
      next.cpiDownshiftBits = bits;
    });
  }
</script>

{#snippet lodControls(idPrefix: string)}
  {#if draft.glassMode}
    <div class="ssu-radio-row ssu-lod-radios" role="radiogroup" aria-label={t('sensor.lodTitle')}>
      {#each lodOptions as option (option.value)}
        <label class="ny-choice ssu-inline-choice">
          <input
            class="ny-radio"
            type="radio"
            name={`${idPrefix}-lod`}
            value={option.value}
            checked={draft.lodIndex === option.value}
            onchange={() => setLod(option.value)}
          />
          {option.label}
        </label>
      {/each}
    </div>
  {:else}
    <span class="ny-select ssu-lod-select">
      <select
        id={`${idPrefix}-lod-select`}
        aria-label={t('sensor.lodTitle')}
        value={draft.lodIndex}
        onchange={(event) => setLod(Number(event.currentTarget.value))}
      >
        {#each lodOptions as option (option.value)}
          <option value={option.value}>{option.label}</option>
        {/each}
      </select>
      <ChevronDown class="ny-icon" aria-hidden="true" />
    </span>
  {/if}
  <span class="ssu-v-divider" aria-hidden="true"></span>
  <div class="ssu-glass-toggle">
    <label class="ny-choice ssu-inline-choice">
      <input
        class="ny-checkbox"
        type="checkbox"
        checked={draft.glassMode}
        onchange={(event) => toggleGlass(event.currentTarget.checked)}
      />
      Glass Mode
    </label>
    <HelpTip
      label="Glass Mode"
      text={t('sensor.help.glass')}
    />
  </div>
{/snippet}

{#snippet angleStepper()}
  <div class="ssu-stepper ssu-angle-stepper">
    <button
      class="ny-button ny-button--outline ny-button--icon ssu-stepper__btn"
      type="button"
      aria-label={t('sensor.decAria')}
      disabled={draft.angleTuning <= -127}
      onclick={() => setAngleTuning(draft.angleTuning - 1)}
    >
      <Minus class="ny-icon" aria-hidden="true" />
    </button>
    <input
      class="ny-input ssu-stepper__input ssu-angle-input"
      type="text"
      inputmode="numeric"
      value={`${draft.angleTuning}°`}
      aria-label={t('sensor.angleInputAria')}
      onchange={handleAngleInput}
    />
    <button
      class="ny-button ny-button--outline ny-button--icon ssu-stepper__btn"
      type="button"
      aria-label={t('sensor.incAria')}
      disabled={draft.angleTuning >= 127}
      onclick={() => setAngleTuning(draft.angleTuning + 1)}
    >
      <Plus class="ny-icon" aria-hidden="true" />
    </button>
  </div>
{/snippet}

{#snippet trackingRows()}
  <div class="ssu-sensor-rows">
    <div class="ssu-sensor-row">
      <div class="ssu-track-check">
        <label class="ny-choice ssu-inline-choice">
          <input
            class="ny-checkbox"
            type="checkbox"
            checked={draft.motionSync}
            onchange={(event) => {
              const checked = event.currentTarget.checked;
              onUpdate((next) => {
                next.motionSync = checked;
              });
            }}
          />
          Motion Sync
        </label>
        <HelpTip
          label="Motion Sync"
          text={t('sensor.help.motionSync')}
        />
      </div>
    </div>
    <hr class="ny-divider" />
    <div class="ssu-sensor-row">
      <div class="ssu-track-check">
        <label class="ny-choice ssu-inline-choice">
          <input
            class="ny-checkbox"
            type="checkbox"
            checked={draft.angleSnapping}
            onchange={(event) => {
              const checked = event.currentTarget.checked;
              onUpdate((next) => {
                next.angleSnapping = checked;
              });
            }}
          />
          Angle Snapping
        </label>
        <HelpTip
          label="Angle Snapping"
          text={t('sensor.help.angleSnapping')}
        />
      </div>
    </div>
    <hr class="ny-divider" />
    <div class="ssu-sensor-row">
      <div class="ssu-track-check">
        <label class="ny-choice ssu-inline-choice">
          <input
            class="ny-checkbox"
            type="checkbox"
            checked={draft.forceMaxSensorFps}
            onchange={(event) => {
              const checked = event.currentTarget.checked;
              onUpdate((next) => {
                next.forceMaxSensorFps = checked;
              });
            }}
          />
          {t('sensor.forceMaxFps')}
        </label>
      </div>
    </div>
    <hr class="ny-divider" />
    <div class="ssu-sensor-row">
      <span class="ssu-track-label">
        <span class="ssu-track-label__text">Ripple Control</span>
        <HelpTip
          label="Ripple Control"
          text={t('sensor.help.ripple')}
        />
      </span>
      <div class="ssu-radio-row ssu-ripple-radios" role="radiogroup" aria-label="Ripple Control">
        {#each rippleOptions as option (option.bits)}
          <label class="ny-choice ssu-inline-choice">
            <input
              class="ny-radio"
              type="radio"
              name="ripple-control"
              value={option.bits}
              checked={draft.smoothingBits === option.bits}
              onchange={() => setSmoothing(option.bits)}
            />
            {option.label}
          </label>
        {/each}
      </div>
    </div>
    <hr class="ny-divider" />
    <div class="ssu-sensor-row">
      <span class="ssu-track-label">
        <span class="ssu-track-label__text">CPI Downshift</span>
        <HelpTip
          label="CPI Downshift"
          text={t('sensor.help.downshift')}
        />
      </span>
      <span class="ny-select ssu-downshift-select">
        <select
          id="downshift-select"
          value={draft.cpiDownshiftBits}
          aria-label="CPI Downshift"
          onchange={(event) => setDownshift(Number(event.currentTarget.value))}
        >
          {#each downshiftOptions as option (option.value)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
        <ChevronDown class="ny-icon" aria-hidden="true" />
      </span>
    </div>
  </div>
{/snippet}

{#if compact}
  <div class="ssu-panels ssu-panels--sensor-compact">
    <section class="ny-panel ssu-card ssu-card--compact-sensor" aria-labelledby="sensor-lod-angle-title">
      <div class="ssu-card-head">
        <div class="ssu-card-title-group">
          <h2 id="sensor-lod-angle-title" class="ssu-card-title">{t('sensor.lodAngleTitle')}</h2>
        </div>
      </div>
      <div class="ssu-sensor-rows">
        <div class="ssu-sensor-row ssu-sensor-row--lod">
          <span class="ssu-track-label">
            <span class="ssu-track-label__text">{t('sensor.lodTitle')}</span>
            <HelpTip
              label={t('sensor.lodTitle')}
              text={t('sensor.help.lod')}
            />
          </span>
          <div class="ssu-lod-controls">
            {@render lodControls('compact')}
          </div>
        </div>
        <hr class="ny-divider" />
        <div class="ssu-sensor-row ssu-sensor-row--angle">
          <span class="ssu-track-label__text">{t('sensor.angleTitle')}</span>
          <div class="ssu-sensor-angle-controls">
            <AngleRuler value={draft.angleTuning} onInput={setAngleTuning} />
            {@render angleStepper()}
          </div>
        </div>
      </div>
    </section>

    <section class="ny-panel ssu-card ssu-card--compact-sensor ssu-card--compact-tracking" aria-labelledby="sensor-tracking-title">
      <div class="ssu-card-head">
        <div class="ssu-card-title-group">
          <h2 id="sensor-tracking-title" class="ssu-card-title">{t('sensor.trackingTitle')}</h2>
        </div>
      </div>
      {@render trackingRows()}
    </section>
  </div>
{:else}
  <div class="ssu-panels">
    <section class="ny-panel ssu-card ssu-sensor-card ssu-sensor-card--lod" aria-labelledby="lod-panel-title">
      <div class="ssu-card-head ssu-lod-head">
        <div class="ssu-card-title-group">
          <h2 id="lod-panel-title" class="ssu-card-title">{t('sensor.lodTitle')}</h2>
          <HelpTip
            label={t('sensor.lodTitle')}
            text={t('sensor.help.lod')}
          />
        </div>
      </div>
      <div class="ssu-lod-controls ssu-lod-controls--desktop">
        {@render lodControls('desktop')}
      </div>
    </section>

    <section class="ny-panel ssu-card ssu-sensor-card ssu-sensor-card--angle" aria-labelledby="angle-panel-title">
      <div class="ssu-card-head ssu-angle-head">
        <div class="ssu-card-title-group">
          <h2 id="angle-panel-title" class="ssu-card-title">{t('sensor.angleTitle')}</h2>
        </div>
        <div class="ssu-card-actions">
          {@render angleStepper()}
        </div>
      </div>
      <AngleRuler value={draft.angleTuning} onInput={setAngleTuning} />
    </section>

    <section class="ny-panel ssu-card ssu-sensor-card ssu-sensor-card--tracking" aria-labelledby="tracking-panel-title">
      <div class="ssu-card-head">
        <div class="ssu-card-title-group">
          <h2 id="tracking-panel-title" class="ssu-card-title">{t('sensor.trackingTitle')}</h2>
        </div>
      </div>
      {@render trackingRows()}
    </section>
  </div>
{/if}
