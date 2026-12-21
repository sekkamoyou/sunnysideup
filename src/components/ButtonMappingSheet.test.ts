// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { DecodedButtonAction, EditableButtonAction } from 'libyolk';
import ButtonMappingSheet from './ButtonMappingSheet.svelte';

beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    },
  });
});

afterEach(() => {
  document.body.innerHTML = '';
});

function renderSheet(options: {
  slot?: number;
  slotLabel?: string;
  currentAction: DecodedButtonAction;
  onlyLeftClickSlot?: boolean;
} = { currentAction: { type: 'mouse', button: 'left' } }) {
  const onApply = vi.fn<(action: EditableButtonAction) => void>();
  const onClose = vi.fn();
  const component = mount(ButtonMappingSheet, {
    target: document.body,
    props: {
      open: true,
      slot: options.slot ?? 0,
      slotLabel: options.slotLabel ?? '좌클릭',
      currentAction: options.currentAction,
      onlyLeftClickSlot: options.onlyLeftClickSlot ?? false,
      onApply,
      onClose,
    },
  });
  flushSync();
  return { component, onApply, onClose };
}

function tab(label: string): HTMLButtonElement {
  return [...document.querySelectorAll<HTMLButtonElement>('dialog [role="tab"]')].find((button) =>
    button.textContent?.includes(label),
  )!;
}

function applyButton(): HTMLButtonElement {
  return [...document.querySelectorAll<HTMLButtonElement>('dialog button')].find((button) =>
    button.textContent?.trim() === '적용',
  )!;
}

describe('ButtonMappingSheet', () => {
  it('uses ny-sheet with a direct ny-overlay-body child and six categories', () => {
    const { component } = renderSheet();
    const dialog = document.querySelector('dialog')!;
    expect(dialog.classList.contains('ny-sheet')).toBe(true);
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.querySelector(':scope > .ny-overlay-body')).not.toBeNull();
    expect(dialog.querySelectorAll('[role="tab"]')).toHaveLength(6);
    expect(dialog.textContent).toContain('마우스 버튼');
    expect(dialog.textContent).toContain('스크롤');
    expect(dialog.textContent).toContain('키보드 단축키');
    expect(dialog.textContent).toContain('CPI 전환');
    expect(dialog.textContent).toContain('미디어 · 시스템');
    expect(dialog.textContent).toContain('사용 안 함');
    unmount(component);
  });

  it('blocks removing the only Left Click and explains why', () => {
    const { component, onApply } = renderSheet({
      currentAction: { type: 'mouse', button: 'left' },
      onlyLeftClickSlot: true,
    });
    tab('사용 안 함').click();
    flushSync();
    expect(document.body.textContent).toContain('좌클릭은 하나 이상 남겨야 해요');
    expect(applyButton().disabled).toBe(true);
    applyButton().click();
    expect(onApply).not.toHaveBeenCalled();

    tab('마우스 버튼').click();
    flushSync();
    const rightRadio = [...document.querySelectorAll<HTMLInputElement>('dialog input[type="radio"]')].find(
      (input) => input.closest('label')?.textContent?.includes('우클릭'),
    )!;
    rightRadio.click();
    flushSync();
    expect(applyButton().disabled).toBe(true);
    unmount(component);
  });

  it('keeps a raw action untouched until the user explicitly chooses a new action', () => {
    const { component, onApply } = renderSheet({
      currentAction: { type: 'raw', raw: [0x00, 0x01, 0xa5, 0x00, 0x00, 0x00] },
    });
    expect(document.body.textContent).toContain('00 01 A5 00 00 00');
    expect(applyButton().disabled).toBe(true);
    tab('마우스 버튼').click();
    flushSync();
    const middleRadio = [...document.querySelectorAll<HTMLInputElement>('dialog input[type="radio"]')].find(
      (input) => input.closest('label')?.textContent?.includes('휠 클릭'),
    )!;
    middleRadio.click();
    flushSync();
    expect(applyButton().disabled).toBe(false);
    applyButton().click();
    flushSync();
    expect(onApply).toHaveBeenCalledWith({ type: 'mouse', button: 'middle' });
    unmount(component);
  });

  it('edits keyboard shortcuts with allowlisted keys and modifiers', () => {
    const { component, onApply } = renderSheet({
      currentAction: { type: 'keyboard', keyCode: 0x04 },
    });
    tab('키보드 단축키').click();
    flushSync();
    const keySelect = document.getElementById('mapping-key') as HTMLSelectElement;
    expect([...keySelect.options].some((option) => option.textContent === 'G')).toBe(true);
    // 0x53 is not in the allowlist.
    expect([...keySelect.options].some((option) => option.value === '83')).toBe(false);
    keySelect.value = '6';
    keySelect.dispatchEvent(new Event('change', { bubbles: true }));
    const ctrl = [...document.querySelectorAll<HTMLInputElement>('dialog input[type="checkbox"]')].find(
      (input) => input.closest('label')?.textContent?.trim() === 'Ctrl',
    )!;
    ctrl.click();
    flushSync();
    const enabled = applyButton();
    expect(enabled.disabled).toBe(false);
    enabled.click();
    flushSync();
    expect(onApply).toHaveBeenCalledWith({
      type: 'keyboard',
      keyCode: 6,
      modifiers: { ctrl: true },
    });
    unmount(component);
  });

  it('closes via cancel and reports close', () => {
    const { component, onClose } = renderSheet();
    const cancel = [...document.querySelectorAll<HTMLButtonElement>('dialog button')].find((button) =>
      button.textContent?.trim() === '취소',
    )!;
    cancel.click();
    flushSync();
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount(component);
  });
});
