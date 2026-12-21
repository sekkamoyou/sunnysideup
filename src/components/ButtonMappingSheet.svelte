<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { ChevronDown, X } from '@lucide/svelte';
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
  import { decodedButtonActionLabelKo, keyCodeLabelKo } from '../lib/format.js';

  type Category = 'mouse' | 'scroll' | 'keyboard' | 'cpi' | 'media-system' | 'disabled';

  interface Props {
    open: boolean;
    slot: number | null;
    slotLabel: string;
    currentAction: DecodedButtonAction | null;
    onlyLeftClickSlot: boolean;
    onApply: (action: EditableButtonAction) => void;
    onClose: () => void;
  }

  let { open, slot, slotLabel, currentAction, onlyLeftClickSlot, onApply, onClose }: Props =
    $props();

  let dialogEl: HTMLDialogElement | null = $state(null);
  let suppressClose = false;
  let initializedFor = '';
  let localError = $state<string | null>(null);

  let category = $state<Category>('mouse');
  let selected = $state<EditableButtonAction | null>(null);
  let keyboardKey = $state(0x04);
  let modCtrl = $state(false);
  let modShift = $state(false);
  let modAlt = $state(false);
  let modWin = $state(false);
  let fixedX = $state(1600);
  let fixedY = $state(1600);

  const categories: readonly { id: Category; label: string }[] = [
    { id: 'mouse', label: '마우스 버튼' },
    { id: 'scroll', label: '스크롤' },
    { id: 'keyboard', label: '키보드 단축키' },
    { id: 'cpi', label: 'CPI 전환' },
    { id: 'media-system', label: '미디어 · 시스템' },
    { id: 'disabled', label: '사용 안 함' },
  ];

  const mouseButtons: readonly { button: MouseButtonName; label: string }[] = [
    { button: 'left', label: '좌클릭' },
    { button: 'right', label: '우클릭' },
    { button: 'middle', label: '휠 클릭' },
    { button: 'forward', label: '앞으로' },
    { button: 'back', label: '뒤로' },
  ];

  const mediaKeys: readonly { key: MediaKeyName; label: string }[] = [
    { key: 'play-pause', label: '재생 · 일시정지' },
    { key: 'next-track', label: '다음 곡' },
    { key: 'prev-track', label: '이전 곡' },
    { key: 'mute', label: '음소거' },
    { key: 'volume-up', label: '볼륨 올리기' },
    { key: 'volume-down', label: '볼륨 내리기' },
  ];

  const systemActions: readonly { action: SystemActionName; label: string }[] = [
    { action: 'browser-home', label: '브라우저 홈' },
    { action: 'file-explorer', label: '파일 탐색기' },
  ];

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
        return 'media-system';
      case 'disabled':
        return 'disabled';
      case 'raw':
        return 'mouse';
    }
  }

  function modifiersFromState(): KeyboardModifiers | undefined {
    const modifiers: { -readonly [K in keyof KeyboardModifiers]: boolean } = {};
    if (modCtrl) modifiers.ctrl = true;
    if (modShift) modifiers.shift = true;
    if (modAlt) modifiers.alt = true;
    if (modWin) modifiers.win = true;
    return Object.keys(modifiers).length > 0 ? modifiers : undefined;
  }

  function applyKeyboardSelection(): void {
    const modifiers = modifiersFromState();
    selected = modifiers
      ? { type: 'keyboard', keyCode: keyboardKey, modifiers }
      : { type: 'keyboard', keyCode: keyboardKey };
  }

  function resetState(): void {
    localError = null;
    category = categoryFor(currentAction);
    if (currentAction && currentAction.type !== 'raw') {
      selected = { ...currentAction };
    } else {
      selected = null;
    }
    if (currentAction?.type === 'keyboard') {
      keyboardKey = currentAction.keyCode;
      modCtrl = currentAction.modifiers?.ctrl === true;
      modShift = currentAction.modifiers?.shift === true;
      modAlt = currentAction.modifiers?.alt === true;
      modWin = currentAction.modifiers?.win === true;
    } else {
      keyboardKey = 0x04;
      modCtrl = false;
      modShift = false;
      modAlt = false;
      modWin = false;
    }
    if (currentAction?.type === 'fixed-cpi') {
      fixedX = currentAction.x;
      fixedY = currentAction.y;
    } else {
      fixedX = 1600;
      fixedY = 1600;
    }
  }

  $effect(() => {
    if (open) {
      const key = `${slot ?? ''}:${currentAction ? JSON.stringify(currentAction) : ''}`;
      if (initializedFor !== key) {
        initializedFor = key;
        resetState();
      }
    } else {
      initializedFor = '';
    }
  });

  $effect(() => {
    const isOpen = open;
    const dialog = dialogEl;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) dialog.showModal();
      const active = dialog.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      active?.focus();
    } else if (dialog.open) {
      suppressClose = true;
      dialog.close();
    }
  });

  function close(): void {
    suppressClose = true;
    dialogEl?.close();
    onClose();
  }

  function handleClose(): void {
    if (suppressClose) {
      suppressClose = false;
      return;
    }
    if (open) onClose();
  }

  function chooseCategory(next: Category): void {
    category = next;
    localError = null;
    if (next === 'keyboard' && selected?.type !== 'keyboard') {
      keyboardKey = 0x04;
      modCtrl = false;
      modShift = false;
      modAlt = false;
      modWin = false;
      applyKeyboardSelection();
    } else if (next === 'cpi' && selected?.type !== 'cpi-loop' && selected?.type !== 'fixed-cpi') {
      selected = { type: 'cpi-loop' };
    } else if (
      next === 'media-system' &&
      selected?.type !== 'media' &&
      selected?.type !== 'system'
    ) {
      selected = { type: 'media', key: 'play-pause' };
    } else if (next === 'disabled') {
      selected = { type: 'disabled' };
    }
  }

  function chooseMouse(button: MouseButtonName): void {
    selected = { type: 'mouse', button };
  }

  function chooseFixedCpi(): void {
    selected = { type: 'fixed-cpi', x: fixedX, y: fixedY };
  }

  function setFixedAxis(axis: 'x' | 'y', rawValue: number): void {
    if (!Number.isFinite(rawValue)) return;
    const value = normalizeCpi(rawValue);
    if (axis === 'x') fixedX = value;
    else fixedY = value;
    selected = { type: 'fixed-cpi', x: fixedX, y: fixedY };
  }

  function mediaLabel(action: DecodedButtonAction | null): string {
    return action ? decodedButtonActionLabelKo(action) : '';
  }

  const removesLeftClick = $derived(
    onlyLeftClickSlot &&
      (selected !== null && !(selected.type === 'mouse' && selected.button === 'left')),
  );
  const canApply = $derived(selected !== null && !removesLeftClick);

  function apply(): void {
    if (!selected || removesLeftClick) return;
    const action = selected;
    try {
      encodeButtonAction(action);
    } catch (error) {
      localError = error instanceof Error ? error.message : String(error);
      return;
    }
    suppressClose = true;
    dialogEl?.close();
    onApply(action);
  }

  function tabKey(event: KeyboardEvent, index: number): void {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      let next = index;
      if (event.key === 'ArrowRight') next = (index + 1) % categories.length;
      else if (event.key === 'ArrowLeft') next = (index + categories.length - 1) % categories.length;
      else if (event.key === 'Home') next = 0;
      else next = categories.length - 1;
      const tab = categories[next];
      if (tab) chooseCategory(tab.id);
      dialogEl?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const tab = categories[index];
      if (tab) chooseCategory(tab.id);
    }
  }
</script>

<dialog
  class="ny-sheet"
  aria-labelledby="mapping-sheet-title"
  aria-describedby="mapping-sheet-desc"
  bind:this={dialogEl}
  onclose={handleClose}
>
  <div class="ssu-sheet-head">
    <div class="ny-stack ssu-stack-tight">
      <h2 id="mapping-sheet-title" class="ny-section-title">{slotLabel} 버튼 매핑</h2>
      <p id="mapping-sheet-desc" class="ny-caption">
        이 버튼을 눌렀을 때 실행할 동작을 골라 주세요. 적용하기 전까지 초안에만 반영돼요.
      </p>
    </div>
    <button class="ny-button ny-button--icon" type="button" aria-label="버튼 매핑 닫기" onclick={close}>
      <X class="ny-icon" aria-hidden="true" />
    </button>
  </div>

  <div class="ny-overlay-body ny-stack">
    {#if currentAction?.type === 'raw'}
      <div class="ny-alert ny-alert--warn">
        <div>
          <strong>아직 알 수 없는 동작이 저장되어 있어요</strong>
          <p>원본 바이트: {currentAction.raw.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ')}</p>
          <p>다른 동작을 직접 고르기 전까지는 원본을 그대로 둬요.</p>
        </div>
      </div>
    {/if}

    <div class="ssu-tabs-scroll">
      <div class="ny-tabs" role="tablist" tabindex="-1" aria-label="버튼 동작 종류">
        {#each categories as item, index (item.id)}
          <button
            class="ny-tab"
            type="button"
            role="tab"
            id={`mapping-tab-${item.id}`}
            aria-selected={category === item.id}
            aria-controls="mapping-panel"
            tabindex={category === item.id ? 0 : -1}
            onclick={() => chooseCategory(item.id)}
            onkeydown={(event) => tabKey(event, index)}
          >
            {item.label}
          </button>
        {/each}
      </div>
    </div>

    <div class="ny-stack" id="mapping-panel" role="tabpanel" aria-labelledby={`mapping-tab-${category}`}>
      {#if category === 'mouse'}
        <fieldset class="ssu-fieldset">
          <legend class="ny-field__label">마우스 버튼</legend>
          {#each mouseButtons as option (option.button)}
            <label class="ny-choice">
              <input
                class="ny-radio"
                type="radio"
                name="mapping-mouse"
                checked={selected?.type === 'mouse' && selected.button === option.button}
                onchange={() => chooseMouse(option.button)}
              />
              {option.label}
            </label>
          {/each}
        </fieldset>
      {:else if category === 'scroll'}
        <fieldset class="ssu-fieldset">
          <legend class="ny-field__label">스크롤</legend>
          {#each [{ direction: 'up', label: '휠 위로' }, { direction: 'down', label: '휠 아래로' }] as option (option.direction)}
            <label class="ny-choice">
              <input
                class="ny-radio"
                type="radio"
                name="mapping-scroll"
                checked={selected?.type === 'scroll' && selected.direction === option.direction}
                onchange={() => (selected = { type: 'scroll', direction: option.direction as 'up' | 'down' })}
              />
              {option.label}
            </label>
          {/each}
        </fieldset>
      {:else if category === 'keyboard'}
        <label class="ny-field" for="mapping-key">
          <span class="ny-field__label">키</span>
          <span class="ny-select">
            <select
              id="mapping-key"
              value={keyboardKey}
              onchange={(event) => {
                keyboardKey = Number(event.currentTarget.value);
                applyKeyboardSelection();
              }}
            >
              {#each SUPPORTED_HID_KEY_CODES as code (code)}
                <option value={code}>{keyCodeLabelKo(code)}</option>
              {/each}
            </select>
            <ChevronDown class="ny-icon" aria-hidden="true" />
          </span>
        </label>
        <fieldset class="ssu-fieldset">
          <legend class="ny-field__label">수정 키</legend>
          <div class="ny-form-grid">
            <label class="ny-choice">
              <input
                class="ny-checkbox"
                type="checkbox"
                checked={modCtrl}
                onchange={(event) => {
                  modCtrl = event.currentTarget.checked;
                  applyKeyboardSelection();
                }}
              />
              Ctrl
            </label>
            <label class="ny-choice">
              <input
                class="ny-checkbox"
                type="checkbox"
                checked={modShift}
                onchange={(event) => {
                  modShift = event.currentTarget.checked;
                  applyKeyboardSelection();
                }}
              />
              Shift
            </label>
            <label class="ny-choice">
              <input
                class="ny-checkbox"
                type="checkbox"
                checked={modAlt}
                onchange={(event) => {
                  modAlt = event.currentTarget.checked;
                  applyKeyboardSelection();
                }}
              />
              Alt
            </label>
            <label class="ny-choice">
              <input
                class="ny-checkbox"
                type="checkbox"
                checked={modWin}
                onchange={(event) => {
                  modWin = event.currentTarget.checked;
                  applyKeyboardSelection();
                }}
              />
              Win
            </label>
          </div>
        </fieldset>
      {:else if category === 'cpi'}
        <fieldset class="ssu-fieldset">
          <legend class="ny-field__label">CPI 전환</legend>
          <label class="ny-choice">
            <input
              class="ny-radio"
              type="radio"
              name="mapping-cpi"
              checked={selected?.type === 'cpi-loop'}
              onchange={() => (selected = { type: 'cpi-loop' })}
            />
            다음 CPI 단계로 전환
          </label>
          <label class="ny-choice">
            <input
              class="ny-radio"
              type="radio"
              name="mapping-cpi"
              checked={selected?.type === 'fixed-cpi'}
              onchange={chooseFixedCpi}
            />
            고정 CPI
          </label>
          <div class="ny-form-grid">
            <label class="ny-field" for="mapping-fixed-x">
              <span class="ny-field__label">X CPI</span>
              <input
                id="mapping-fixed-x"
                class="ny-input ny-input--mono"
                type="number"
                min="10"
                max="30000"
                step="10"
                value={fixedX}
                onchange={(event) => setFixedAxis('x', Number(event.currentTarget.value))}
              />
            </label>
            <label class="ny-field" for="mapping-fixed-y">
              <span class="ny-field__label">Y CPI</span>
              <input
                id="mapping-fixed-y"
                class="ny-input ny-input--mono"
                type="number"
                min="10"
                max="30000"
                step="10"
                value={fixedY}
                onchange={(event) => setFixedAxis('y', Number(event.currentTarget.value))}
              />
            </label>
          </div>
          {#if fixedX !== fixedY}
            <p class="ny-field__hint">
              X와 Y를 다르게 쓰는 고정 CPI는 커뮤니티에서 확인된 값이에요. 가상 기기에서는 그대로 시험해 볼 수
              있어요.
            </p>
          {/if}
        </fieldset>
      {:else if category === 'media-system'}
        <fieldset class="ssu-fieldset">
          <legend class="ny-field__label">미디어</legend>
          {#each mediaKeys as option (option.key)}
            <label class="ny-choice">
              <input
                class="ny-radio"
                type="radio"
                name="mapping-media"
                checked={selected?.type === 'media' && selected.key === option.key}
                onchange={() => (selected = { type: 'media', key: option.key })}
              />
              {option.label}
            </label>
          {/each}
        </fieldset>
        <fieldset class="ssu-fieldset">
          <legend class="ny-field__label">시스템</legend>
          {#each systemActions as option (option.action)}
            <label class="ny-choice">
              <input
                class="ny-radio"
                type="radio"
                name="mapping-media"
                checked={selected?.type === 'system' && selected.action === option.action}
                onchange={() => (selected = { type: 'system', action: option.action })}
              />
              {option.label}
            </label>
          {/each}
          <p class="ny-field__hint">시스템 동작은 커뮤니티에서 확인된 값이에요.</p>
        </fieldset>
      {:else}
        <label class="ny-choice">
          <input
            class="ny-radio"
            type="radio"
            name="mapping-disabled"
            checked={selected?.type === 'disabled'}
            onchange={() => (selected = { type: 'disabled' })}
          />
          사용 안 함
        </label>
      {/if}

      {#if selected}
        <p class="ny-caption">선택한 동작: {mediaLabel(selected)}</p>
      {/if}
      {#if removesLeftClick}
        <div class="ny-alert ny-alert--warn">
          <div>
            <strong>좌클릭은 하나 이상 남겨야 해요</strong>
            <p>다른 버튼에 좌클릭을 지정하거나 이 버튼을 좌클릭으로 유지해 주세요.</p>
          </div>
        </div>
      {/if}
      {#if localError}
        <div class="ny-alert ny-alert--danger" role="alert">
          <div>
            <strong>동작을 저장할 수 없어요</strong>
            <p>{localError}</p>
          </div>
        </div>
      {/if}
    </div>
  </div>

  <div class="ny-actions ssu-sheet-footer">
    <button class="ny-button ny-button--secondary" type="button" onclick={close}>취소</button>
    <button class="ny-button" type="button" disabled={!canApply} onclick={apply}>적용</button>
  </div>
</dialog>
