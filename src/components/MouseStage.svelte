<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { Plug, Lock } from '@lucide/svelte';
  import type { DecodedConfig, LiveState } from 'libyolk';
  import type { DriverDraft } from '../lib/driver-draft.js';
  import { isOnlyLeftClickSlot, isSlotActionDirty } from '../lib/driver-draft.js';
  import {
    buttonSlotCalloutLabelKo,
    decodedButtonActionLabelKo,
  } from '../lib/format.js';
  import { MOUSE_LED_COLORS } from '../lib/design-vectors.js';
  import type { SectionTab } from '../lib/sections.js';
  import type { SunnyStorePhase } from '../lib/session-store.js';
  import { formatNumber, t } from '../lib/i18n.js';
  import MouseIllustration from './MouseIllustration.svelte';

  interface Props {
    connected: boolean;
    activeTab: SectionTab;
    draft: DriverDraft | null;
    base: DecodedConfig | null;
    selectedSlot: number;
    leftHanded: boolean;
    phase: SunnyStorePhase;
    webHidSupported: boolean;
    busy: boolean;
    stale?: boolean;
    liveState?: LiveState | null;
    onConnectReal: () => void;
    onSelectSlot: (slot: number) => void;
    onToggleLeftHanded: (checked: boolean) => void;
  }

  let {
    connected,
    activeTab,
    draft,
    base,
    selectedSlot,
    leftHanded,
    phase,
    webHidSupported,
    busy,
    stale = false,
    liveState = null,
    onConnectReal,
    onSelectSlot,
    onToggleLeftHanded,
  }: Props = $props();

  const CALLOUT_SLOTS = [0, 1, 3, 4, 6, 2, 7] as const;

  interface LeaderSpec {
    readonly slot: number;
    readonly d: string;
    readonly cx: number;
    readonly cy: number;
    readonly r: number;
  }

  const LEADERS_DESKTOP: readonly LeaderSpec[] = [
    { slot: 0, d: 'M -33 37 L 51 37', cx: 51, cy: 37, r: 4 },
    { slot: 3, d: 'M -33 157 L -25 157 L -8 152 L 10 152', cx: 10, cy: 152, r: 4 },
    { slot: 4, d: 'M -33 217 L -25 217 L -8 214 L 10 214', cx: 10, cy: 214, r: 4 },
    { slot: 6, d: 'M 239 97 L 231 97 L 209.88 52 L 103 52', cx: 103, cy: 52, r: 4 },
    { slot: 2, d: 'M 239 157 L 231 157 L 209.88 72 L 103 72', cx: 103, cy: 72, r: 4 },
    { slot: 7, d: 'M 239 217 L 231 217 L 209.88 91 L 103 91', cx: 103, cy: 91, r: 4 },
    { slot: 1, d: 'M 239 37 L 155 37', cx: 155, cy: 37, r: 4 },
  ];

  const LEADERS_COMPACT: readonly LeaderSpec[] = [
    { slot: 0, d: 'M -30 31 L 42.8 31', cx: 42.8, cy: 31, r: 3.36 },
    { slot: 3, d: 'M -30 139 L -22 139 L -10.36 127.36 L 7.36 127.36', cx: 7.36, cy: 127.36, r: 3.36 },
    { slot: 4, d: 'M -30 193 L -22 193 L -10.36 179.36 L 7.36 179.36', cx: 7.36, cy: 179.36, r: 3.36 },
    { slot: 6, d: 'M 203 85 L 195 85 L 176.94 44.36 L 86.36 44.36', cx: 86.36, cy: 44.36, r: 3.36 },
    { slot: 2, d: 'M 203 139 L 195 139 L 176.94 60.36 L 86.36 60.36', cx: 86.36, cy: 60.36, r: 3.36 },
    { slot: 7, d: 'M 203 193 L 195 193 L 176.94 77.36 L 86.36 77.36', cx: 86.36, cy: 77.36, r: 3.36 },
    { slot: 1, d: 'M 203 31 L 130.2 31', cx: 130.2, cy: 31, r: 3.36 },
  ];

  const illustration = $derived<'outline' | 'connected' | 'sensor'>(
    !connected ? 'outline' : activeTab === 'sensor' ? 'sensor' : 'connected',
  );

  function buttonFor(slot: number) {
    return draft?.buttons.find((button) => button.slot === slot) ?? null;
  }

  function actionLabel(slot: number): string {
    const button = buttonFor(slot);
    return button ? decodedButtonActionLabelKo(button.action) : '—';
  }

  function slotDirty(slot: number): boolean {
    if (!base || !draft) return false;
    return isSlotActionDirty(base, draft, slot);
  }

  function slotLocked(slot: number): boolean {
    return draft ? isOnlyLeftClickSlot(draft, slot) : false;
  }

  // Readback and LED reflect the actual device state, preferring valid live
  // events only while the read mirror is marked stale.
  const deviceStage = $derived.by(() => {
    if (!base) return null;
    const maxIndex = Math.min(4, base.cpiStages.length) - 1;
    const liveIndex =
      stale &&
      liveState &&
      typeof liveState.activeStageIndex === 'number' &&
      Number.isInteger(liveState.activeStageIndex) &&
      liveState.activeStageIndex >= 0 &&
      liveState.activeStageIndex <= maxIndex
        ? liveState.activeStageIndex
        : null;
    let index: number;
    if (liveIndex !== null) {
      index = liveIndex;
    } else {
      const count = Math.max(1, Math.min(4, base.cpiStageCount));
      index = Math.min(Math.max(0, base.activeStageIndex), count - 1);
    }
    const pollingHz =
      stale &&
      liveState &&
      typeof liveState.pollingHz === 'number' &&
      Number.isFinite(liveState.pollingHz) &&
      liveState.pollingHz > 0
        ? liveState.pollingHz
        : base.pollingHz;
    return { index, stage: base.cpiStages[index] ?? null, pollingHz };
  });

  const readback = $derived.by(() => {
    if (!deviceStage?.stage) return null;
    const { index, stage, pollingHz } = deviceStage;
    const value = stage.xySplit
      ? `${formatNumber(stage.x)} × ${formatNumber(stage.y)}`
      : formatNumber(stage.x);
    return {
      slot: index + 1,
      text: t('stage.readback', { value, hz: formatNumber(pollingHz) }),
    };
  });

  const deviceLedColor = $derived(
    deviceStage ? (MOUSE_LED_COLORS[deviceStage.index] ?? MOUSE_LED_COLORS[0]) : MOUSE_LED_COLORS[0],
  );
  const readbackColor = $derived(deviceLedColor);

  const showCallouts = $derived(connected && activeTab === 'buttons' && draft !== null && base !== null);
  const showLeftHanded = $derived(connected && activeTab === 'buttons');
  const showReadback = $derived(connected && readback !== null);
  const showSensorStage = $derived(connected && activeTab === 'sensor');
</script>

<section
  class="ssu-stage"
  class:ssu-stage--idle={!connected}
  class:ssu-stage--buttons={showCallouts}
  class:ssu-stage--sensor={showSensorStage}
  aria-label={connected ? t('stage.diagramAria') : t('stage.connectAria')}
>
  <div class="ssu-stage__inner">
    <div class="ssu-stage__mouse-area">
      <div class="ssu-stage__mouse">
        <MouseIllustration
          variant={illustration}
          ledColor={deviceLedColor}
          angleTuning={draft?.angleTuning ?? base?.angleTuning ?? 0}
        />
      </div>

      {#if showCallouts}
        <svg
          class="ssu-stage__leaders ssu-stage__leaders--desktop"
          viewBox="0 0 206 402"
          aria-hidden="true"
          focusable="false"
        >
          {#each LEADERS_DESKTOP as leader (leader.slot)}
            <g
              class="ssu-leader"
              class:is-selected={selectedSlot === leader.slot}
              data-leader-slot={leader.slot}
            >
              <path d={leader.d} />
              <circle cx={leader.cx} cy={leader.cy} r={leader.r} />
            </g>
          {/each}
        </svg>
        <svg
          class="ssu-stage__leaders ssu-stage__leaders--compact"
          viewBox="0 0 173 337"
          aria-hidden="true"
          focusable="false"
        >
          {#each LEADERS_COMPACT as leader (leader.slot)}
            <g
              class="ssu-leader"
              class:is-selected={selectedSlot === leader.slot}
              data-leader-slot={leader.slot}
            >
              <path d={leader.d} />
              <circle cx={leader.cx} cy={leader.cy} r={leader.r} />
            </g>
          {/each}
        </svg>

        <div class="ssu-callouts" role="group" aria-label={t('stage.calloutsAria')}>
          {#each CALLOUT_SLOTS as slot (slot)}
            <button
              class="ssu-callout ssu-callout--slot-{slot}"
              class:is-selected={selectedSlot === slot}
              type="button"
              data-slot={slot}
              aria-pressed={selectedSlot === slot}
              onclick={() => onSelectSlot(slot)}
            >
              <span class="ssu-callout__text">
                <span class="ssu-callout__name">{buttonSlotCalloutLabelKo(slot)}</span>
                <span class="ssu-callout__action">{actionLabel(slot)}</span>
              </span>
              {#if slotLocked(slot) || slotDirty(slot)}
                <span class="ssu-callout__status" aria-hidden="true">
                  {#if slotDirty(slot)}
                    <span class="ssu-pending-dot"></span>
                  {/if}
                  {#if slotLocked(slot)}
                    <Lock class="ny-icon ssu-callout__lock" />
                  {/if}
                </span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    {#if !connected}
      <div class="ssu-stage__footer ssu-stage__footer--connect">
        <button
          class="ny-button ssu-connect-button"
          type="button"
          onclick={onConnectReal}
          disabled={busy || !webHidSupported}
          aria-busy={phase === 'requesting'}
        >
          {#if phase !== 'requesting'}
            <Plug class="ny-icon" aria-hidden="true" />
          {/if}
          <span class="ny-button__label">{t('stage.connect')}</span>
          {#if phase === 'requesting'}
            <span class="ny-spinner" aria-hidden="true"></span>
            <span class="ny-visually-hidden">{t('stage.waitingDevice')}</span>
          {/if}
        </button>
      </div>
    {:else}
      <div class="ssu-stage__footer ssu-stage__footer--status">
        {#if showReadback && readback}
          <p class="ssu-readback">
            <span class="ssu-readback__dot" style={`background:${readbackColor}`} aria-hidden="true"></span>
            <span class="ny-visually-hidden">{t('stage.currentSlot', { n: readback.slot })}</span>
            <span class="ssu-readback__value">{readback.text}</span>
          </p>
        {/if}
        {#if showLeftHanded}
          <label class="ny-choice ssu-left-handed">
            <input
              class="ny-checkbox"
              type="checkbox"
              checked={leftHanded}
              onchange={(event) => onToggleLeftHanded(event.currentTarget.checked)}
            />
            {t('stage.leftHanded')}
          </label>
        {/if}
      </div>
    {/if}
  </div>
</section>
