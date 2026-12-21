<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { Keyboard } from '@lucide/svelte';
  import {
    SUPPORTED_HID_KEY_CODES,
    encodeButtonAction,
    normalizeCpi,
    type DecodedButtonAction,
    type EditableButtonAction,
    type KeyboardModifiers,
    type MediaKeyName,
    type MouseButtonName,
    type SystemActionName,
  } from 'libyolk';
  import { keyCodeLabelKo } from '../lib/format.js';
  import { keyEventToHidCode } from '../lib/key-capture.js';
  import { formatNumber, t, type MessageKey } from '../lib/i18n.js';

  type Category = 'mouse' | 'scroll' | 'keyboard' | 'cpi' | 'media' | 'disabled';

  interface Props {
    slot: number;
    slotLabel: string;
    currentAction: DecodedButtonAction | null;
    onlyLeftClickSlot: boolean;
    onApply: (action: EditableButtonAction) => void;
    onGuardChange?: (blocked: boolean) => void;
  }

  let { slot, slotLabel, currentAction, onlyLeftClickSlot, onApply, onGuardChange }: Props = $props();

  const CATEGORY_IDS: readonly Category[] = ['mouse', 'scroll', 'keyboard', 'cpi', 'media', 'disabled'];

  function categoryLabel(id: Category): string {
    return t(`map.tab.${id}` as MessageKey);
  }

  const mouseButtons: readonly MouseButtonName[] = ['left', 'right', 'middle', 'forward', 'back'];
  const mediaKeys: readonly MediaKeyName[] = [
    'play-pause',
    'next-track',
    'prev-track',
    'mute',
    'volume-up',
    'volume-down',
  ];
  const systemActions: readonly SystemActionName[] = ['browser-home', 'file-explorer'];

  function mouseOptionLabel(button: MouseButtonName): string {
    switch (button) {
      case 'left':
        return t('action.mouse.left');
      case 'right':
        return t('action.mouse.right');
      case 'middle':
        return t('action.mouse.middle');
      case 'forward':
        return t('action.mouse.forward');
      case 'back':
        return t('action.mouse.back');
    }
  }

  function mediaOptionLabel(key: MediaKeyName): string {
    switch (key) {
      case 'play-pause':
        return t('action.media.playPause');
      case 'next-track':
        return t('action.media.next');
      case 'prev-track':
        return t('action.media.prev');
      case 'mute':
        return t('action.media.mute');
      case 'volume-up':
        return t('action.media.volumeUp');
      case 'volume-down':
        return t('action.media.volumeDown');
    }
  }

  function systemOptionLabel(action: SystemActionName): string {
    return action === 'browser-home' ? t('action.system.home') : t('action.system.explorer');
  }

  function categoryFor(action: DecodedButtonAction | null): Category {
    if (!action) return 'mouse';
    switch (action.type) {
      case 'mouse':
        return 'mouse';
      case 'scroll':
        return 'scroll';
      case 'keyboard':
        return 'keyboard';
      case 'cpi-loop':
      case 'fixed-cpi':
        return 'cpi';
      case 'media':
      case 'system':
        return 'media';
      case 'disabled':
        return 'disabled';
      case 'raw':
        return 'mouse';
    }
  }

  let category = $state<Category>('mouse');
  let guardBlocked = $state(false);
  let localError = $state<string | null>(null);
  let capturing = $state(false);
  let tablistEl: HTMLDivElement | null = $state(null);

  function setGuardBlocked(blocked: boolean): void {
    guardBlocked = blocked;
    onGuardChange?.(blocked);
  }

  let keyboardKey = $state(0x04);
  let modCtrl = $state(false);
  let modShift = $state(false);
  let modAlt = $state(false);
  let modWin = $state(false);

  let fixedX = $state(1600);
  let fixedY = $state(1600);

  let categoryInitialized = false;
  let lastSyncedAction = '';

  $effect(() => {
    const action = currentAction;
    if (!categoryInitialized) {
      categoryInitialized = true;
      category = categoryFor(action);
    }
  });

  $effect(() => {
    const action = currentAction;
    if (!action) return;
    if (action.type === 'keyboard') {
      const signature = `keyboard:${JSON.stringify(action)}`;
      if (signature !== lastSyncedAction) {
        lastSyncedAction = signature;
        keyboardKey = action.keyCode;
        modCtrl = action.modifiers?.ctrl === true;
        modShift = action.modifiers?.shift === true;
        modAlt = action.modifiers?.alt === true;
        modWin = action.modifiers?.win === true;
      }
    } else if (action.type === 'fixed-cpi') {
      const signature = `fixed:${action.x}:${action.y}`;
      if (signature !== lastSyncedAction) {
        lastSyncedAction = signature;
        fixedX = action.x;
        fixedY = action.y;
      }
    }
  });

  function matchesCurrent(action: EditableButtonAction): boolean {
    const current = currentAction;
    if (!current) return false;
    switch (action.type) {
      case 'mouse':
        return current.type === 'mouse' && current.button === action.button;
      case 'scroll':
        return current.type === 'scroll' && current.direction === action.direction;
      case 'cpi-loop':
        return current.type === 'cpi-loop';
      case 'fixed-cpi':
        return current.type === 'fixed-cpi';
      case 'media':
        return current.type === 'media' && current.key === action.key;
      case 'system':
        return current.type === 'system' && current.action === action.action;
      case 'disabled':
        return current.type === 'disabled';
      default:
        return false;
    }
  }

  function attemptApply(action: EditableButtonAction): boolean {
    localError = null;
    if (onlyLeftClickSlot && !(action.type === 'mouse' && action.button === 'left')) {
      setGuardBlocked(true);
      return false;
    }
    try {
      encodeButtonAction(action);
    } catch (error) {
      setGuardBlocked(false);
      localError = error instanceof Error ? error.message : String(error);
      return false;
    }
    setGuardBlocked(false);
    onApply(action);
    return true;
  }

  function restoreRadioGroup(input: HTMLInputElement): void {
    const scope = input.closest('[data-radio-scope]') ?? document;
    scope.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${input.name}"]`).forEach((radio) => {
      radio.checked = radio.dataset['selected'] === 'true';
    });
  }

  function handleRadio(event: Event, action: EditableButtonAction): void {
    const input = event.currentTarget as HTMLInputElement;
    if (!input.checked) return;
    if (!attemptApply(action)) {
      input.checked = false;
      restoreRadioGroup(input);
    }
  }

  function chooseCategory(next: Category): void {
    category = next;
    setGuardBlocked(false);
    localError = null;
    capturing = false;
  }

  function tabKeydown(event: KeyboardEvent, index: number): void {
    if (
      event.key === 'ArrowRight' ||
      event.key === 'ArrowLeft' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault();
      let next = index;
      if (event.key === 'ArrowRight') next = (index + 1) % CATEGORY_IDS.length;
      else if (event.key === 'ArrowLeft') next = (index + CATEGORY_IDS.length - 1) % CATEGORY_IDS.length;
      else if (event.key === 'Home') next = 0;
      else next = CATEGORY_IDS.length - 1;
      const nextTab = tablistEl?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next];
      if (nextTab) {
        nextTab.focus();
        if (typeof nextTab.scrollIntoView === 'function') {
          nextTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const tab = CATEGORY_IDS[index];
      if (tab) chooseCategory(tab);
    }
  }

  function modifiersObject(): KeyboardModifiers | undefined {
    const next: { ctrl?: boolean; shift?: boolean; alt?: boolean; win?: boolean } = {};
    if (modCtrl) next.ctrl = true;
    if (modShift) next.shift = true;
    if (modAlt) next.alt = true;
    if (modWin) next.win = true;
    return Object.keys(next).length > 0 ? next : undefined;
  }

  function keyboardActionFor(keyCode: number, modifiers: KeyboardModifiers | undefined): EditableButtonAction {
    return modifiers ? { type: 'keyboard', keyCode, modifiers } : { type: 'keyboard', keyCode };
  }

  function applyKeyboard(nextKey: number, nextModifiers: KeyboardModifiers | undefined): boolean {
    const action = keyboardActionFor(nextKey, nextModifiers);
    const applied = attemptApply(action);
    if (applied) {
      keyboardKey = nextKey;
      modCtrl = nextModifiers?.ctrl === true;
      modShift = nextModifiers?.shift === true;
      modAlt = nextModifiers?.alt === true;
      modWin = nextModifiers?.win === true;
    }
    return applied;
  }

  function handleKeySelect(event: Event): void {
    const select = event.currentTarget as HTMLSelectElement;
    const nextKey = Number.parseInt(select.value, 10);
    if (!Number.isFinite(nextKey)) return;
    const applied = applyKeyboard(nextKey, modifiersObject());
    if (!applied) select.value = String(keyboardKey);
  }

  function handleModifier(event: Event, modifier: 'ctrl' | 'shift' | 'alt' | 'win'): void {
    const input = event.currentTarget as HTMLInputElement;
    const checked = input.checked;
    const next = { ctrl: modCtrl, shift: modShift, alt: modAlt, win: modWin, [modifier]: checked };
    const modifiers: { ctrl?: boolean; shift?: boolean; alt?: boolean; win?: boolean } = {};
    if (next.ctrl) modifiers.ctrl = true;
    if (next.shift) modifiers.shift = true;
    if (next.alt) modifiers.alt = true;
    if (next.win) modifiers.win = true;
    const action = keyboardActionFor(keyboardKey, Object.keys(modifiers).length > 0 ? modifiers : undefined);
    const applied = attemptApply(action);
    if (applied) {
      modCtrl = next.ctrl;
      modShift = next.shift;
      modAlt = next.alt;
      modWin = next.win;
    } else {
      input.checked = !checked;
    }
  }

  function startCapture(): void {
    capturing = true;
    setGuardBlocked(false);
    localError = null;
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (!capturing) return;
    if (event.key === 'Tab') {
      capturing = false;
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      capturing = false;
      return;
    }
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) return;
    const code = keyEventToHidCode(event);
    if (code === null) return;
    capturing = false;
    applyKeyboard(code, modifiersObject());
  }

  function handleFixedInput(event: Event, axis: 'x' | 'y'): void {
    const input = event.currentTarget as HTMLInputElement;
    const digits = input.value.replace(/[^\d]/g, '');
    const currentX = fixedX;
    const currentY = fixedY;
    if (digits.length === 0) {
      input.value = formatNumber(axis === 'x' ? currentX : currentY);
      return;
    }
    const parsed = Number.parseInt(digits, 10);
    if (!Number.isFinite(parsed)) {
      input.value = formatNumber(axis === 'x' ? currentX : currentY);
      return;
    }
    let normalized: number;
    try {
      normalized = normalizeCpi(parsed);
    } catch {
      input.value = formatNumber(axis === 'x' ? currentX : currentY);
      return;
    }
    const nextX = axis === 'x' ? normalized : currentX;
    const nextY = axis === 'y' ? normalized : currentY;
    const applied = attemptApply({ type: 'fixed-cpi', x: nextX, y: nextY });
    if (applied) {
      fixedX = nextX;
      fixedY = nextY;
      input.value = formatNumber(normalized);
    } else {
      input.value = formatNumber(axis === 'x' ? currentX : currentY);
    }
  }

  function radioProps(action: EditableButtonAction) {
    return {
      'data-selected': matchesCurrent(action) ? 'true' : 'false',
      checked: matchesCurrent(action),
      onchange: (event: Event) => handleRadio(event, action),
    };
  }

  // Svelte templates cannot inspect the current action through a helper spread
  // with extra attributes; keep the radio attributes minimal and explicit.

  function formatCpi(value: number): string {
    return formatNumber(value);
  }

</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="ssu-mapping-editor" data-slot={slot} data-slot-label={slotLabel}>
  <div class="ssu-mapping-tabs-wrap">
    <div
      class="ny-tabs ssu-mapping-tabs"
      role="tablist"
      tabindex="-1"
      aria-label={t('map.tabsAria')}
      bind:this={tablistEl}
    >
      {#each CATEGORY_IDS as id, index (id)}
        <button
          class="ny-tab ssu-mapping-tab"
          type="button"
          role="tab"
          id={`mapping-tab-${id}`}
          aria-selected={category === id}
          aria-controls="mapping-panel"
          tabindex={category === id ? 0 : -1}
          onclick={() => chooseCategory(id)}
          onkeydown={(event) => tabKeydown(event, index)}
        >
          {categoryLabel(id)}
        </button>
      {/each}
    </div>
  </div>

  <div class="ssu-mapping-panel" id="mapping-panel" role="tabpanel" aria-labelledby={`mapping-tab-${category}`}>
    {#if currentAction?.type === 'raw'}
      <div class="ny-alert ny-alert--warn ssu-mapping-alert">
        <div>
          <strong>{t('map.rawTitle')}</strong>
          <p>{t('map.rawBytes', { bytes: currentAction.raw.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ') })}</p>
          <p>{t('map.rawNote')}</p>
        </div>
      </div>
    {/if}

    {#if category === 'mouse'}
      <fieldset class="ssu-fieldset ssu-mapping-group" data-radio-scope>
        <legend class="ny-visually-hidden">{t('map.legendMouse')}</legend>
        <div class="ssu-radio-row">
          {#each mouseButtons as button (button)}
            {@const action: EditableButtonAction = { type: 'mouse', button }}
            <label class="ny-choice ssu-inline-choice">
              <input class="ny-radio" type="radio" name="mapping-mouse" {...radioProps(action)} />
              {mouseOptionLabel(button)}
            </label>
          {/each}
        </div>
      </fieldset>
    {:else if category === 'scroll'}
      <fieldset class="ssu-fieldset ssu-mapping-group" data-radio-scope>
        <legend class="ny-visually-hidden">{t('map.legendScroll')}</legend>
        <div class="ssu-radio-row">
          {#each [{ direction: 'up', labelKey: 'action.scroll.up' }, { direction: 'down', labelKey: 'action.scroll.down' }] as option (option.direction)}
            {@const action: EditableButtonAction = {
              type: 'scroll',
              direction: option.direction as 'up' | 'down',
            }}
            <label class="ny-choice ssu-inline-choice">
              <input class="ny-radio" type="radio" name="mapping-scroll" {...radioProps(action)} />
              {t(option.labelKey as MessageKey)}
            </label>
          {/each}
        </div>
      </fieldset>
    {:else if category === 'keyboard'}
      <div class="ssu-mapping-fields ssu-mapping-fields--keyboard">
        <div class="ny-field ssu-mapping-field">
          <label class="ny-field__label" for="mapping-key">{t('map.keyLabel')}</label>
          <div class="ssu-key-control">
            <select
              id="mapping-key"
              class="ny-input ssu-key-select"
              aria-label={t('map.keyLabel')}
              value={keyboardKey}
              onchange={handleKeySelect}
            >
              {#each SUPPORTED_HID_KEY_CODES as code (code)}
                <option value={code}>{keyCodeLabelKo(code)}</option>
              {/each}
            </select>
            <button
              class="ny-button ny-button--transparent ssu-recapture-btn"
              type="button"
              onclick={startCapture}
            >
              <Keyboard class="ny-icon" aria-hidden="true" />
              {capturing ? t('map.capturing') : t('map.recapture')}
            </button>
          </div>
        </div>
        <fieldset class="ssu-fieldset ssu-mapping-field" data-radio-scope>
          <legend class="ny-field__label">{t('map.modifiers')}</legend>
          <div class="ssu-modifier-row">
            <label class="ny-choice ssu-inline-choice">
              <input
                class="ny-checkbox"
                type="checkbox"
                checked={modCtrl}
                onchange={(event) => handleModifier(event, 'ctrl')}
              />
              Ctrl
            </label>
            <label class="ny-choice ssu-inline-choice">
              <input
                class="ny-checkbox"
                type="checkbox"
                checked={modShift}
                onchange={(event) => handleModifier(event, 'shift')}
              />
              Shift
            </label>
            <label class="ny-choice ssu-inline-choice">
              <input
                class="ny-checkbox"
                type="checkbox"
                checked={modAlt}
                onchange={(event) => handleModifier(event, 'alt')}
              />
              Alt
            </label>
            <label class="ny-choice ssu-inline-choice">
              <input
                class="ny-checkbox"
                type="checkbox"
                checked={modWin}
                onchange={(event) => handleModifier(event, 'win')}
              />
              Win
            </label>
          </div>
        </fieldset>
      </div>
    {:else if category === 'cpi'}
      <div class="ssu-mapping-fields ssu-mapping-fields--cpi">
        <fieldset class="ssu-fieldset ssu-mapping-group" data-radio-scope>
          <legend class="ny-visually-hidden">{t('map.cpiLegend')}</legend>
          <div class="ssu-radio-row">
            <label class="ny-choice ssu-inline-choice">
              <input class="ny-radio" type="radio" name="mapping-cpi" {...radioProps({ type: 'cpi-loop' })} />
              {t('map.nextCpiLoop')}
            </label>
            <label class="ny-choice ssu-inline-choice">
              <input
                class="ny-radio"
                type="radio"
                name="mapping-cpi"
                {...radioProps({ type: 'fixed-cpi', x: fixedX, y: fixedY })}
              />
              {t('map.fixedCpi')}
            </label>
          </div>
        </fieldset>
        <div class="ssu-fixed-cpi-row">
          <label class="ny-field ssu-fixed-cpi-field" for="mapping-fixed-x">
            <span class="ny-field__label">{t('map.xCpi')}</span>
            <input
              id="mapping-fixed-x"
              class="ny-input ssu-fixed-cpi-input"
              type="text"
              inputmode="numeric"
              value={formatCpi(fixedX)}
              onchange={(event) => handleFixedInput(event, 'x')}
            />
          </label>
          <label class="ny-field ssu-fixed-cpi-field" for="mapping-fixed-y">
            <span class="ny-field__label">{t('map.yCpi')}</span>
            <input
              id="mapping-fixed-y"
              class="ny-input ssu-fixed-cpi-input"
              type="text"
              inputmode="numeric"
              value={formatCpi(fixedY)}
              onchange={(event) => handleFixedInput(event, 'y')}
            />
          </label>
        </div>
      </div>
    {:else if category === 'media'}
      <div class="ssu-mapping-fields ssu-mapping-fields--media">
        <fieldset class="ssu-fieldset ssu-mapping-group" data-radio-scope>
          <legend class="ny-field__label">{t('map.mediaLegend')}</legend>
          <div class="ssu-radio-grid">
            {#each mediaKeys as key (key)}
              {@const action: EditableButtonAction = { type: 'media', key }}
              <label class="ny-choice ssu-inline-choice">
                <input class="ny-radio" type="radio" name="mapping-media" {...radioProps(action)} />
                {mediaOptionLabel(key)}
              </label>
            {/each}
          </div>
        </fieldset>
        <fieldset class="ssu-fieldset ssu-mapping-group" data-radio-scope>
          <legend class="ny-field__label">{t('map.systemLegend')}</legend>
          <div class="ssu-radio-grid">
            {#each systemActions as systemAction (systemAction)}
              {@const action: EditableButtonAction = { type: 'system', action: systemAction }}
              <label class="ny-choice ssu-inline-choice">
                <input class="ny-radio" type="radio" name="mapping-system" {...radioProps(action)} />
                {systemOptionLabel(systemAction)}
              </label>
            {/each}
          </div>
        </fieldset>
      </div>
    {:else}
      <fieldset class="ssu-fieldset ssu-mapping-group" data-radio-scope>
        <legend class="ny-visually-hidden">{t('map.legendDisabled')}</legend>
        <label class="ny-choice ssu-inline-choice">
          <input class="ny-radio" type="radio" name="mapping-disabled" {...radioProps({ type: 'disabled' })} />
          {t('action.disabled')}
        </label>
      </fieldset>
    {/if}

    {#if guardBlocked && !onGuardChange}
      <p class="ny-field__error ssu-mapping-guard" role="alert">{t('map.guardHint')}</p>
    {/if}
    {#if localError}
      <div class="ny-alert ny-alert--danger ssu-mapping-alert" role="alert">
        <div>
          <strong>{t('map.errorTitle')}</strong>
          <p>{localError}</p>
        </div>
      </div>
    {/if}
  </div>
</div>
