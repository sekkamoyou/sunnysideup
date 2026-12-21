// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { MockTransport, MockTransportOptions } from 'libyolk/mock';
import { setLocale } from './lib/i18n.js';

const hoisted = vi.hoisted(() => ({
  transports: [] as MockTransport[],
  pickCount: 0,
  transportOptions: {} as MockTransportOptions,
  cancelPicker: false,
}));

vi.mock('./lib/adapters.js', async () => {
  const { createMockOp1Transport } = await import('libyolk/mock');
  const makeTransport = () =>
    createMockOp1Transport({ writeScope: 'config-write', ...hoisted.transportOptions });
  return {
    browserAdapters: {
      isWebHidSupported: () => true,
      getLocks: () => ({
        async request<T>(
          _name: string,
          _options: { readonly mode: 'exclusive' },
          callback: () => Promise<T>,
        ): Promise<T> {
          return callback();
        },
      }),
      createMockTransport: () => makeTransport(),
      pickRealDevice: async () => {
        hoisted.pickCount += 1;
        if (hoisted.cancelPicker) return null;
        return {
          open: async () => {
            const transport = makeTransport();
            hoisted.transports.push(transport);
            return transport;
          },
        };
      },
    },
  };
});

import App from './App.svelte';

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

beforeEach(() => {
  setLocale('ko');
  hoisted.transports.length = 0;
  hoisted.pickCount = 0;
  hoisted.transportOptions = {};
  hoisted.cancelPicker = false;
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/');
  document.body.innerHTML = '';
});

afterEach(() => {
  setLocale(null);
  window.history.replaceState({}, '', '/');
  document.body.innerHTML = '';
});

async function waitFor(predicate: () => boolean, timeout = 5000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    flushSync();
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('waitFor timed out');
}

function findButton(selector: string, text: string): HTMLButtonElement {
  const button = [...document.querySelectorAll<HTMLButtonElement>(selector)].find(
    (item) => item.textContent?.trim().includes(text) || item.getAttribute('aria-label') === text,
  );
  if (!button) throw new Error(`button not found: ${selector} ${text}`);
  return button;
}

function radioByLabel(label: string): HTMLInputElement {
  const input = [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(
    (item) =>
      item.getAttribute('aria-label') === label || item.closest('label')?.textContent?.trim() === label,
  );
  if (!input) throw new Error(`radio not found: ${label}`);
  return input;
}

async function connectReal(connectLabel = '디바이스 연결하기'): Promise<ReturnType<typeof mount>> {
  const component = mount(App, { target: document.body });
  flushSync();
  const connect = findButton('.ssu-stage button', connectLabel);
  connect.click();
  flushSync();
  await waitFor(() => document.querySelector('.ssu-main--connected') !== null);
  await waitFor(() => document.querySelector('.ssu-stage-card') !== null);
  flushSync();
  return component;
}

describe('Writable WebHID device integration', () => {
  it('applies from the header without a bottom bar or writable badge', async () => {
    const component = await connectReal();
    expect(hoisted.pickCount).toBe(1);
    expect(hoisted.transports).toHaveLength(1);
    expect(document.querySelector('.ssu-mode-badge')).toBeNull();
    expect(document.body.textContent).not.toContain('읽기 전용');
    expect(document.body.textContent).not.toContain('가상 기기');
    expect(document.querySelector('.ssu-apply-bar')).toBeNull();

    document.getElementById('device-menu-trigger')!.click();
    flushSync();
    await waitFor(() => document.querySelector<HTMLDivElement>('#device-menu')?.hidden === false);
    const factoryReset = [
      ...document.querySelectorAll<HTMLButtonElement>('#device-menu button'),
    ].find((button) => button.textContent?.includes('공장 초기화'));
    expect(factoryReset?.disabled).toBe(true);
    document.getElementById('device-menu-trigger')!.click();
    flushSync();

    radioByLabel('4000 Hz').click();
    flushSync();
    const changesBadge = document.querySelector('.ssu-changes-badge');
    expect(changesBadge?.textContent).toContain('변경 1건');
    expect(changesBadge?.parentElement?.classList.contains('ssu-device-group')).toBe(true);
    expect(changesBadge?.previousElementSibling?.classList.contains('ssu-device-menu-anchor')).toBe(
      true,
    );
    expect(document.querySelector('.ssu-apply-bar')).toBeNull();
    const headerButtons = [...document.querySelectorAll<HTMLButtonElement>('.ssu-topbar-right button')];
    expect(headerButtons.some((button) => button.textContent?.includes('프리셋으로 저장'))).toBe(false);
    const apply = document.querySelector<HTMLButtonElement>('.ssu-topbar-right .ssu-header-apply-btn');
    expect(apply).not.toBeNull();
    expect(apply?.textContent?.trim()).toContain('마우스에 적용');
    expect(apply?.classList.contains('ny-button--sm')).toBe(true);
    expect(apply?.disabled).toBe(false);

    apply!.click();
    flushSync();
    expect(apply?.disabled).toBe(true);
    await waitFor(() => hoisted.transports[0]!.getStats().writes.store === 1);
    await waitFor(() => document.querySelectorAll('.ny-toast').length === 1);
    expect(document.querySelector('.ny-toast > div')?.textContent?.trim()).toBe('적용 완료');
    expect(radioByLabel('4000 Hz').checked).toBe(true);
    expect(document.querySelector('.ssu-changes-badge')).toBeNull();
    expect(document.querySelector('.ssu-header-apply-btn')).toBeNull();

    const close = document.querySelector<HTMLButtonElement>('.ny-toast button[aria-label="알림 닫기"]');
    expect(close).not.toBeNull();
    expect(close?.classList.contains('ny-button--icon')).toBe(true);
    expect(close?.textContent?.trim()).toBe('');
    expect(close?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');

    // A visible success toast must not block a second apply while it is shown.
    await new Promise((resolve) => setTimeout(resolve, 2000));
    radioByLabel('2000 Hz').click();
    flushSync();
    const secondApply = document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn');
    expect(secondApply).not.toBeNull();
    secondApply!.click();
    flushSync();
    await waitFor(() => hoisted.transports[0]!.getStats().writes.store === 2);
    await waitFor(() => document.querySelectorAll('.ny-toast').length >= 1);

    // The same message does not stack, refreshes its 3s timer, and auto-dismisses.
    expect(document.querySelectorAll('.ny-toast')).toHaveLength(1);
    expect(document.querySelector('.ny-toast > div')?.textContent?.trim()).toBe('적용 완료');
    await new Promise((resolve) => setTimeout(resolve, 2000));
    flushSync();
    expect(document.querySelectorAll('.ny-toast')).toHaveLength(1);
    await waitFor(() => document.querySelectorAll('.ny-toast').length === 0, 1800);
    expect(
      document.querySelector<HTMLElement>(
        '.ny-visually-hidden[role="status"][aria-live="polite"][aria-atomic="true"]',
      )?.textContent,
    ).toBe('');
    expect(hoisted.transports[0]!.getStats().writes.reset).toBe(0);
    unmount(component);
  }, 15000);

  it('keeps cancel and preset save/load local until the user explicitly applies', async () => {
    const component = await connectReal();
    const transport = hoisted.transports[0]!;

    radioByLabel('4000 Hz').click();
    flushSync();
    findButton('.ssu-topbar-right button', '변경 취소').click();
    flushSync();
    const cancelDialog = document.querySelector('[role="alertdialog"]');
    expect(cancelDialog?.textContent).toContain('변경 취소 확인');
    [...cancelDialog!.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent?.trim() === '변경 취소')!
      .click();
    flushSync();
    expect(radioByLabel('8000 Hz').checked).toBe(true);
    expect(document.querySelector('.ssu-changes-badge')).toBeNull();
    expect(transport.getStats().writes.store).toBe(0);

    radioByLabel('4000 Hz').click();
    flushSync();
    expect(document.querySelector('.ssu-changes-badge')?.textContent).toContain('변경 1건');

    // The preset sheet's "Save current settings" saves the edited draft.
    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    findButton('dialog[open] button', '현재 설정 저장').click();
    flushSync();
    const nameInput = document.getElementById('profile-name') as HTMLInputElement;
    expect(nameInput).not.toBeNull();
    nameInput.value = '실물 초안';
    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    document
      .querySelector<HTMLFormElement>('dialog[open] .ssu-preset-save-form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    flushSync();
    const stored = JSON.parse(window.localStorage.getItem('sunnysideup:profiles') ?? '[]') as Array<{
      name: string;
      patch: { pollingHz?: number };
    }>;
    expect(stored[0]?.name).toBe('실물 초안');
    expect(stored[0]?.patch.pollingHz).toBe(4000);
    expect(transport.getStats().writes.store).toBe(0);
    expect(document.querySelector('.ssu-changes-badge')?.textContent).toContain('변경 1건');
    findButton('dialog[open] button', '프리셋 닫기').click();
    flushSync();

    // Load the saved preset into the draft; still no device write.
    radioByLabel('2000 Hz').click();
    flushSync();
    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    findButton('dialog[open] button', '불러오기').click();
    flushSync();
    const overwriteDialog = document.querySelector('[role="alertdialog"]');
    expect(overwriteDialog?.textContent).toContain('변경 사항 덮어쓰기');
    [...overwriteDialog!.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent?.trim() === '불러오기')!
      .click();
    flushSync();
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(radioByLabel('4000 Hz').checked).toBe(true);
    expect(transport.getStats().writes.store).toBe(0);
    expect(transport.getStats().writes.reset).toBe(0);
    expect(document.querySelector('.ssu-changes-badge')?.textContent).toContain('변경 1건');
    unmount(component);
  }, 15000);

  it('blocks apply after commit-unknown until the mouse is read again', async () => {
    hoisted.transportOptions = { writeFault: { ack: [0x02] } };
    const component = await connectReal();
    const transport = hoisted.transports[0]!;
    radioByLabel('4000 Hz').click();
    flushSync();
    const sensorTab = document.getElementById('section-tab-sensor') as HTMLButtonElement;
    sensorTab.focus();
    document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')!.click();
    flushSync();
    await waitFor(() =>
      document.body.textContent?.includes('마지막 적용 결과 확인 실패') ?? false,
    );
    expect(transport.getStats().writes.store).toBeGreaterThanOrEqual(1);
    expect(document.querySelector('.ssu-workspace')?.textContent).toContain(
      '마지막 적용 결과 확인 실패',
    );
    const apply = document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn');
    expect(apply?.disabled).toBe(true);
    const errorToast = document.querySelector<HTMLElement>('.ny-toast');
    expect(errorToast?.textContent).toContain('적용 결과 확인 실패');
    expect(errorToast?.textContent).toContain('마우스에서 다시 읽어 실제 설정 확인 후 다시 적용');
    expect(document.activeElement).toBe(sensorTab);
    expect(document.querySelector('.ssu-apply-bar')).toBeNull();
    expect(transport.getStats().writes.reset).toBe(0);

    // Error toasts use the 8s auto-dismiss timer and remain past 3s.
    await new Promise((resolve) => setTimeout(resolve, 3200));
    flushSync();
    expect(document.querySelector('.ny-toast')).not.toBeNull();
    await waitFor(() => document.querySelector('.ny-toast') === null, 5500);
    const close = errorToast!.querySelector<HTMLButtonElement>('button[aria-label="알림 닫기"]')!;
    expect(close.textContent?.trim()).toBe('');
    expect(close.classList.contains('ny-button')).toBe(true);
    expect(close.classList.contains('ny-button--icon')).toBe(true);
    expect(close.querySelector('svg')?.classList.contains('ny-icon')).toBe(true);
    expect(close.querySelector('svg')?.classList.contains('ny-icon--lg')).toBe(true);
    expect(close.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    unmount(component);
  }, 15000);

  it('shows English apply copy, hides read-only claims, and localizes diagnostics', async () => {
    setLocale('en');
    const component = await connectReal('Connect device');
    expect(document.querySelector('.ssu-mode-badge')).toBeNull();
    radioByLabel('4000 Hz').click();
    flushSync();
    const apply = document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn');
    expect(apply?.textContent?.trim()).toContain('Apply to mouse');
    expect(document.querySelector('.ssu-apply-bar')).toBeNull();
    const headerButtons = [...document.querySelectorAll<HTMLButtonElement>('.ssu-topbar-right button')];
    expect(headerButtons.some((button) => button.textContent?.includes('Save preset'))).toBe(false);

    document.getElementById('device-menu-trigger')!.click();
    flushSync();
    findButton('#device-menu button', 'Diagnostics').click();
    flushSync();
    const sheet = document.querySelector('dialog[open]');
    expect(sheet).not.toBeNull();
    expect(sheet?.textContent?.toLowerCase()).not.toContain('read-only');
    findButton('dialog[open] button', 'Close diagnostics').click();
    flushSync();

    document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')!.click();
    flushSync();
    await waitFor(() => hoisted.transports[0]!.getStats().writes.store === 1);
    await waitFor(() => document.querySelectorAll('.ny-toast').length === 1);
    const toast = document.querySelector('.ny-toast')!;
    expect(toast.querySelector('div')?.textContent?.trim()).toBe('Applied');
    const close = toast.querySelector<HTMLButtonElement>('button[aria-label="Dismiss notification"]')!;
    expect(close.textContent?.trim()).toBe('');
    expect(close.classList.contains('ny-button--icon')).toBe(true);
    expect(close.querySelector('svg')?.classList.contains('ny-icon')).toBe(true);
    expect(close.querySelector('svg')?.classList.contains('ny-icon--lg')).toBe(true);
    expect(close.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    unmount(component);
  }, 15000);
});
