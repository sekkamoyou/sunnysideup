// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { setLocale } from '../lib/i18n.js';
import { flushSync, mount, unmount } from 'svelte';
import type { DecodedButtonAction, EditableButtonAction } from 'libyolk';
import ButtonMappingSheet from './ButtonMappingSheet.svelte';

afterEach(() => {
  setLocale(null);
  document.body.innerHTML = '';
});

function renderEditor(
  options: {
    slot?: number;
    slotLabel?: string;
    currentAction?: DecodedButtonAction;
    onlyLeftClickSlot?: boolean;
  } = {},
) {
  const onApply = vi.fn<(action: EditableButtonAction) => void>();
  const component = mount(ButtonMappingSheet, {
    target: document.body,
    props: {
      slot: options.slot ?? 4,
      slotLabel: options.slotLabel ?? '측면 뒤',
      currentAction: options.currentAction ?? { type: 'mouse', button: 'back' },
      onlyLeftClickSlot: options.onlyLeftClickSlot ?? false,
      onApply,
    },
  });
  flushSync();
  return { component, onApply };
}

function tab(label: string): HTMLButtonElement {
  return [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
    (button) => button.textContent?.trim() === label,
  )!;
}

function radioByLabel(text: string): HTMLInputElement {
  return [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(
    (input) => input.closest('label')?.textContent?.trim() === text,
  )!;
}

function inputByLabel(text: string): HTMLInputElement {
  return [...document.querySelectorAll<HTMLInputElement>('input')].find(
    (input) =>
      input.getAttribute('aria-label') === text || input.closest('label')?.textContent?.trim() === text,
  )!;
}

beforeEach(() => {
  setLocale('ko');
});

describe('Inline button mapping editor', () => {
  it('renders six inline categories without a dialog', () => {
    const { component } = renderEditor();
    expect(document.querySelector('dialog')).toBeNull();
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map((item) => item.textContent?.trim())).toEqual(['마우스', '스크롤', '키보드', 'CPI', '미디어', '끄기']);
    expect(document.querySelector('.ssu-mapping-tabs')?.classList.contains('ny-tabs')).toBe(true);
    expect(tabs.every((item) => item.classList.contains('ny-tab') && item.classList.contains('ssu-mapping-tab'))).toBe(true);
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('#mapping-panel')?.getAttribute('role')).toBe('tabpanel');
    expect(document.querySelector('.ssu-selected-action')).toBeNull();
    expect(document.body.textContent).not.toContain('선택한 동작:');
    unmount(component);
  });

  it('blocks removing the only Left Click and restores the radio state', () => {
    const { component, onApply } = renderEditor({
      slot: 0,
      slotLabel: '왼쪽 메인',
      currentAction: { type: 'mouse', button: 'left' },
      onlyLeftClickSlot: true,
    });
    tab('끄기').click();
    flushSync();
    const disabledRadio = radioByLabel('사용 안 함');
    disabledRadio.click();
    flushSync();
    const guard = document.querySelector<HTMLElement>('[role="alert"]');
    expect(guard?.classList.contains('ny-field__error')).toBe(true);
    expect(guard?.classList.contains('ssu-mapping-guard')).toBe(true);
    expect(guard?.textContent?.trim()).toBe('다른 버튼에 좌클릭을 먼저 지정하세요.');
    expect(document.querySelector('.ny-alert')).toBeNull();
    expect(onApply).not.toHaveBeenCalled();
    expect(disabledRadio.checked).toBe(false);

    tab('마우스').click();
    flushSync();
    expect(document.querySelector('.ssu-mapping-guard')).toBeNull();
    const left = radioByLabel('좌클릭');
    expect(left.checked).toBe(true);
    const right = radioByLabel('우클릭');
    right.click();
    flushSync();
    expect(onApply).not.toHaveBeenCalled();
    expect(right.checked).toBe(false);
    expect(left.checked).toBe(true);
    unmount(component);

    // When it is not the only Left Click slot, changing the mapping is allowed.
    const allowed = renderEditor({
      currentAction: { type: 'mouse', button: 'left' },
      onlyLeftClickSlot: false,
    });
    radioByLabel('우클릭').click();
    flushSync();
    expect(allowed.onApply).toHaveBeenCalledWith({ type: 'mouse', button: 'right' });
    unmount(allowed.component);
  });

  it('shows the same concise guard hint in English', () => {
    setLocale('en');
    const { component, onApply } = renderEditor({
      slot: 0,
      slotLabel: 'Left Main',
      currentAction: { type: 'mouse', button: 'left' },
      onlyLeftClickSlot: true,
    });
    tab('Disabled').click();
    flushSync();
    radioByLabel('Disabled').click();
    flushSync();
    const guard = document.querySelector<HTMLElement>('[role="alert"]');
    expect(guard?.classList.contains('ny-field__error')).toBe(true);
    expect(guard?.textContent?.trim()).toBe('Assign left click to another button first.');
    expect(onApply).not.toHaveBeenCalled();
    unmount(component);
  });

  it('keeps a raw action untouched until the user explicitly chooses a new action', () => {
    const { component, onApply } = renderEditor({
      currentAction: { type: 'raw', raw: [0x00, 0x01, 0xa5, 0x00, 0x00, 0x00] },
    });
    expect(document.body.textContent).toContain('00 01 A5 00 00 00');
    expect(onApply).not.toHaveBeenCalled();
    radioByLabel('휠 클릭').click();
    flushSync();
    expect(onApply).toHaveBeenCalledWith({ type: 'mouse', button: 'middle' });
    unmount(component);
  });

  it('edits keyboard shortcuts with allowlisted keys, modifiers, and key recapture', () => {
    const { component, onApply } = renderEditor({
      currentAction: { type: 'mouse', button: 'back' },
    });
    tab('키보드').click();
    flushSync();
    const keySelect = document.getElementById('mapping-key') as HTMLSelectElement;
    expect([...keySelect.options].some((option) => option.textContent === 'G')).toBe(true);
    // 0x53 is not in the allowlist.
    expect([...keySelect.options].some((option) => option.value === '83')).toBe(false);
    keySelect.value = '6';
    keySelect.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(onApply).toHaveBeenLastCalledWith({ type: 'keyboard', keyCode: 6 });

    const ctrl = inputByLabel('Ctrl');
    ctrl.click();
    flushSync();
    expect(onApply).toHaveBeenLastCalledWith({
      type: 'keyboard',
      keyCode: 6,
      modifiers: { ctrl: true },
    });
    unmount(component);

    const recapture = renderEditor({
      currentAction: { type: 'keyboard', keyCode: 0x06 },
    });
    const captureButton = [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
      button.textContent?.includes('다시 입력'),
    )!;
    captureButton.click();
    flushSync();
    expect(captureButton.textContent).toContain('키 입력 중');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', bubbles: true }));
    flushSync();
    expect(recapture.onApply).toHaveBeenCalledWith({ type: 'keyboard', keyCode: 0x19 });
    expect(captureButton.textContent).toContain('다시 입력');
    unmount(recapture.component);
  });

  it('supports mouse, scroll, CPI, media, system, and disabled options', () => {
    const { component, onApply } = renderEditor();
    tab('스크롤').click();
    flushSync();
    radioByLabel('스크롤 위').click();
    flushSync();
    expect(onApply).toHaveBeenLastCalledWith({ type: 'scroll', direction: 'up' });

    tab('CPI').click();
    flushSync();
    radioByLabel('다음 CPI로 전환').click();
    flushSync();
    expect(onApply).toHaveBeenLastCalledWith({ type: 'cpi-loop' });
    const fixedX = document.getElementById('mapping-fixed-x') as HTMLInputElement;
    fixedX.value = '800';
    fixedX.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(onApply).toHaveBeenLastCalledWith({ type: 'fixed-cpi', x: 800, y: 1600 });

    tab('미디어').click();
    flushSync();
    radioByLabel('음소거').click();
    flushSync();
    expect(onApply).toHaveBeenLastCalledWith({ type: 'media', key: 'mute' });
    radioByLabel('브라우저 홈').click();
    flushSync();
    expect(onApply).toHaveBeenLastCalledWith({ type: 'system', action: 'browser-home' });

    tab('끄기').click();
    flushSync();
    radioByLabel('사용 안 함').click();
    flushSync();
    expect(onApply).toHaveBeenLastCalledWith({ type: 'disabled' });
    unmount(component);
  });

  it('moves focus between tabs with arrow keys, scrolls the focused tab into view, and selects with Enter', () => {
    const { component } = renderEditor();
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const scrollSpy = vi.fn();
    for (const tabButton of tabs) {
      tabButton.scrollIntoView = scrollSpy;
    }
    tabs[0]!.focus();
    tabs[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    flushSync();
    expect(document.activeElement).toBe(tabs[1]);
    expect(scrollSpy).toHaveBeenLastCalledWith({ block: 'nearest', inline: 'nearest' });
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('true');
    tabs[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    flushSync();
    expect(document.activeElement).toBe(tabs[5]);
    expect(scrollSpy).toHaveBeenLastCalledWith({ block: 'nearest', inline: 'nearest' });
    tabs[5]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    flushSync();
    expect(document.activeElement).toBe(tabs[0]);
    tabs[1]!.focus();
    tabs[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    flushSync();
    expect(tabs[1]!.getAttribute('aria-selected')).toBe('true');
    unmount(component);
  });
});
