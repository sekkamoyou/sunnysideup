<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { Minus, Plus, RotateCcw } from '@lucide/svelte';
  import { isExactLeftClick, type DecodedConfig, type EditableButtonAction } from 'libyolk';
  import {
    applyActionToSlot,
    isOnlyLeftClickSlot,
    isSlotActionDirty,
    revertSlotAction,
    type DriverDraft,
    type SpdtMode,
  } from '../lib/driver-draft.js';
  import { buttonSlotCalloutLabelKo } from '../lib/format.js';
  import ButtonMappingSheet from './ButtonMappingSheet.svelte';
  import { t } from '../lib/i18n.js';
  import HelpTip from './HelpTip.svelte';

  interface Props {
    draft: DriverDraft;
    base: DecodedConfig;
    selectedSlot: number;
    onUpdate: (mutator: (draft: DriverDraft) => void) => void;
  }

  let { draft, base, selectedSlot, onUpdate }: Props = $props();

  const switchModes: readonly SpdtMode[] = ['gx-speed', 'gx-safe', 'off'];

  function switchModeLabel(mode: SpdtMode): string {
    if (mode === 'off') return t('btn.multiclick');
    return mode === 'gx-safe' ? 'GX Safe' : 'GX Speed';
  }

  function sideLabel(slot: number): string {
    return slot === 0 ? t('btn.left') : t('btn.right');
  }

  const selectedButton = $derived(draft.buttons.find((button) => button.slot === selectedSlot) ?? null);
  const selectedLabel = $derived(buttonSlotCalloutLabelKo(selectedSlot));
  const selectedDirty = $derived(isSlotActionDirty(base, draft, selectedSlot));
  let mappingGuardBlocked = $state(false);
  const showMappingGuard = $derived(
    mappingGuardBlocked && isOnlyLeftClickSlot(draft, selectedSlot),
  );

  $effect(() => {
    void selectedSlot;
    mappingGuardBlocked = false;
  });

  $effect(() => {
    if (!isOnlyLeftClickSlot(draft, selectedSlot)) mappingGuardBlocked = false;
  });

  function slotSwitchLabel(slot: number): string {
    if (slot <= 1) return sideLabel(slot);
    return buttonSlotCalloutLabelKo(slot);
  }

  const multiclickSlots = $derived.by(() => {
    const slots: number[] = [];
    for (const slot of [0, 1]) {
      const button = draft.buttons.find((item) => item.slot === slot);
      if (button?.spdtMode === 'off') slots.push(slot);
    }
    slots.push(2, 3, 4);
    return slots;
  });

  function applyMapping(action: EditableButtonAction): void {
    const applied = applyActionToSlot(draft, selectedSlot, action);
    const nextAction = applied.buttons.find((button) => button.slot === selectedSlot)?.action;
    if (!nextAction) return;
    onUpdate((next) => {
      const target = next.buttons.find((button) => button.slot === selectedSlot);
      if (target) target.action = nextAction;
    });
  }

  function revertMapping(): void {
    const baseSlot = base.buttonSlots.find((button) => button.slot === selectedSlot);
    if (
      isOnlyLeftClickSlot(draft, selectedSlot) &&
      !(baseSlot !== undefined && isExactLeftClick(baseSlot.actionBytes))
    ) {
      mappingGuardBlocked = true;
      return;
    }
    mappingGuardBlocked = false;
    const reverted = revertSlotAction(base, draft, selectedSlot);
    onUpdate((next) => {
      next.buttons = reverted.buttons;
    });
  }

  function setSpdtMode(slot: number, mode: SpdtMode): void {
    onUpdate((next) => {
      const target = next.buttons.find((button) => button.slot === slot);
      if (target) target.spdtMode = mode;
    });
  }

  function setMulticlick(slot: number, value: number): void {
    const clamped = Math.min(25, Math.max(0, Math.round(value)));
    onUpdate((next) => {
      const target = next.buttons.find((button) => button.slot === slot);
      if (target) target.multiclick = clamped;
    });
  }

  function handleMulticlickInput(event: Event, slot: number, current: number): void {
    const input = event.currentTarget as HTMLInputElement;
    const digits = input.value.replace(/[^\d]/g, '');
    if (digits.length === 0) {
      input.value = String(current);
      return;
    }
    const parsed = Number.parseInt(digits, 10);
    if (!Number.isFinite(parsed)) {
      input.value = String(current);
      return;
    }
    const clamped = Math.min(25, Math.max(0, Math.round(parsed)));
    input.value = String(clamped);
    if (clamped !== current) setMulticlick(slot, clamped);
  }
</script>

<div class="ssu-panels">
  <section class="ny-panel ssu-card ssu-card--mapping ssu-mapping-card" aria-labelledby="mapping-card-title">
    <div class="ssu-card-head ssu-mapping-head">
      <div class="ssu-card-title-group">
        <h2 id="mapping-card-title" class="ssu-card-title">{selectedLabel}</h2>
        {#if selectedDirty}
          <span class="ssu-pending-dot" aria-hidden="true"></span>
        {/if}
        {#if showMappingGuard}
          <span class="ny-field__error ssu-mapping-guard" role="alert">{t('map.guardHint')}</span>
        {/if}
      </div>
      {#if selectedDirty}
        <div class="ssu-card-actions">
          <button
            class="ny-button ny-button--subtle ny-button--sm ssu-revert-btn"
            type="button"
            onclick={revertMapping}
          >
            <RotateCcw class="ny-icon" aria-hidden="true" />
            {t('perf.revert')}
          </button>
        </div>
      {/if}
    </div>

    {#if selectedButton}
      {#key selectedSlot}
        <ButtonMappingSheet
          slot={selectedSlot}
          slotLabel={selectedLabel}
          currentAction={selectedButton.action}
          onlyLeftClickSlot={isOnlyLeftClickSlot(draft, selectedSlot)}
          onApply={applyMapping}
          onGuardChange={(blocked) => (mappingGuardBlocked = blocked)}
        />
      {/key}
    {/if}
  </section>

  <section class="ny-panel ssu-card ssu-card--switches ssu-switches-card" aria-labelledby="switches-card-title">
    <div class="ssu-card-head">
      <div class="ssu-card-title-group">
        <h2 id="switches-card-title" class="ssu-card-title">{t('btn.switchesTitle')}</h2>
      </div>
    </div>

    <div class="ssu-switches-cols">
      <div class="ssu-main-switch" role="group" aria-labelledby="main-switch-legend">
        <span id="main-switch-legend" class="ssu-switch-legend">{t('btn.mainSwitch')}</span>
        {#each [0, 1] as slot (slot)}
          {@const button = draft.buttons.find((item) => item.slot === slot)}
          <div class="ssu-switch-row">
            <span class="ssu-switch-row__label">{sideLabel(slot)}</span>
            <div class="ssu-switch-options" role="radiogroup" aria-label={t('btn.switchModeAria', { side: sideLabel(slot) })}>
              {#each switchModes as mode (mode)}
                <label class="ny-choice ssu-inline-choice">
                  <input
                    class="ny-radio"
                    type="radio"
                    name={`spdt-mode-${slot}`}
                    value={mode}
                    checked={button?.spdtMode === mode}
                    onchange={() => setSpdtMode(slot, mode)}
                  />
                  {switchModeLabel(mode)}
                </label>
              {/each}
            </div>
          </div>
        {/each}
      </div>

      <hr class="ny-divider ny-divider--vertical ssu-switches-vdivider" />

      <div class="ssu-multiclick-col">
        <div class="ssu-multiclick-head">
          <span class="ssu-switch-legend">{t('btn.multiclickLegend')}</span>
          <HelpTip
            label={t('btn.multiclickLegend')}
            text={t('btn.multiclickHelp')}
          />
          <span class="ssu-multiclick-range">0–25</span>
        </div>
        {#each multiclickSlots as slot (slot)}
          {@const button = draft.buttons.find((item) => item.slot === slot)}
          {@const label = slotSwitchLabel(slot)}
          {#if button}
            <div class="ssu-switch-row ssu-multiclick-row">
              <span class="ssu-switch-row__label">{label}</span>
              <div class="ssu-stepper ssu-multiclick-stepper">
                <button
                  class="ny-button ny-button--outline ny-button--icon ssu-stepper__btn"
                  type="button"
                  aria-label={t('btn.multiclickDecAria', { label })}
                  disabled={button.multiclick <= 0}
                  onclick={() => setMulticlick(slot, button.multiclick - 1)}
                >
                  <Minus class="ny-icon" aria-hidden="true" />
                </button>
                <input
                  class="ny-input ssu-stepper__input"
                  type="text"
                  inputmode="numeric"
                  value={button.multiclick}
                  aria-label={t('btn.multiclickAria', { label })}
                  onchange={(event) => handleMulticlickInput(event, slot, button.multiclick)}
                />
                <button
                  class="ny-button ny-button--outline ny-button--icon ssu-stepper__btn"
                  type="button"
                  aria-label={t('btn.multiclickIncAria', { label })}
                  disabled={button.multiclick >= 25}
                  onclick={() => setMulticlick(slot, button.multiclick + 1)}
                >
                  <Plus class="ny-icon" aria-hidden="true" />
                </button>
              </div>
            </div>
          {/if}
        {/each}
      </div>
    </div>

    <hr class="ny-divider ssu-switches-hdivider" />

    <div class="ssu-switch-toggles">
      <div class="ssu-switch-toggle">
        <label class="ny-choice ssu-inline-choice">
          <input
            class="ny-checkbox"
            type="checkbox"
            checked={draft.slamclick}
            onchange={(event) => {
              const checked = event.currentTarget.checked;
              onUpdate((next) => {
                next.slamclick = checked;
              });
            }}
          />
          {t('btn.slamclick')}
        </label>
        <HelpTip
          label={t('btn.slamclick')}
          text={t('btn.slamclickHelp')}
        />
      </div>
      <div class="ssu-switch-toggle">
        <label class="ny-choice ssu-inline-choice">
          <input
            class="ny-checkbox"
            type="checkbox"
            checked={draft.motionJitter}
            onchange={(event) => {
              const checked = event.currentTarget.checked;
              onUpdate((next) => {
                next.motionJitter = checked;
              });
            }}
          />
          {t('btn.motionJitter')}
        </label>
        <HelpTip
          label={t('btn.motionJitter')}
          text={t('btn.motionJitterHelp')}
        />
      </div>
    </div>
  </section>
</div>
