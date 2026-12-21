// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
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
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.body.innerHTML = '';
});

afterEach(() => {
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
  const button = [...document.querySelectorAll<HTMLButtonElement>(selector)].find((item) =>
    item.textContent?.trim().includes(text),
  );
  if (!button) throw new Error(`button not found: ${selector} ${text}`);
  return button;
}

describe('App integration', () => {
  it('shows the quiet landing and does not auto-connect the virtual device', () => {
    const component = mount(App, { target: document.body });
    flushSync();
    expect(document.body.textContent).toContain('OP1 8K v2를 연결해 주세요');
    expect(document.querySelector('.ssu-driver-grid')).toBeNull();
    const live = document.querySelector<HTMLElement>(
      '.ny-visually-hidden[role="status"][aria-live="polite"][aria-atomic="true"]',
    );
    expect(live).not.toBeNull();
    expect(live?.textContent).toBe('');
    expect(document.querySelector('.ny-toast-region')?.getAttribute('role')).toBeNull();
    const connect = findButton('.ssu-landing button', '마우스 연결');
    expect(connect.classList.contains('ny-button')).toBe(true);
    expect(connect.classList.contains('ny-button--secondary')).toBe(false);
    unmount(component);
  });

  it('shows the pending-commit recovery banner from persisted storage', () => {
    const record = JSON.stringify({
      operation: 'apply-config',
      source: 'mock',
      generation: 1,
      startedAt: 1700000000000,
    });
    window.localStorage.setItem('sunnysideup:pending-commit:webhid', record);
    window.sessionStorage.setItem('sunnysideup:pending-commit:webhid', record);
    const component = mount(App, { target: document.body });
    flushSync();
    expect(document.body.textContent).toContain('이전에 마우스에 적용한 설정이 끝까지 확인되지 않았어요');
    unmount(component);
  });

  it('blocks duplicate apply clicks and shows one closeable success toast', async () => {
    const component = mount(App, { target: document.body });
    flushSync();
    findButton('button', '가상 기기로 미리보기').click();
    await waitFor(() => document.querySelector('.ssu-driver-grid') !== null);
    const badgeTexts = [...document.querySelectorAll('.ssu-header .ny-badge')].map((badge) =>
      badge.textContent?.trim(),
    );
    expect(badgeTexts).toEqual(['가상 기기']);
    expect(document.querySelector('.ssu-header')?.textContent).toContain('가상 기기 · V1.11');
    findButton('.ny-button-group button', '4,000 Hz').click();
    await waitFor(() => document.querySelector('.ssu-apply-bar') !== null);

    const apply = findButton('.ssu-apply-bar button', '마우스에 적용');
    apply.click();
    apply.click();
    flushSync();
    expect(findButton('.ssu-apply-bar button', '마우스에 적용').getAttribute('aria-busy')).toBe('true');

    await waitFor(() => document.querySelectorAll('.ny-toast').length > 0, 6000);
    await new Promise((resolve) => setTimeout(resolve, 400));
    flushSync();
    const toasts = [...document.querySelectorAll('.ny-toast')];
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.textContent).toContain('마우스에 설정을 적용했어요');
    expect(document.querySelector('.ssu-apply-bar')).toBeNull();
    const message = toasts[0]!.querySelector<HTMLElement>('span')!;
    expect(message.getAttribute('role')).toBeNull();
    const live = document.querySelector<HTMLElement>(
      '.ny-visually-hidden[role="status"][aria-live="polite"][aria-atomic="true"]',
    )!;
    expect(live).not.toBeNull();
    expect(live.textContent).toContain('마우스에 설정을 적용했어요');
    const close = toasts[0]!.querySelector<HTMLButtonElement>('button[aria-label="알림 닫기"]')!;
    expect(close.closest('[role="status"]')).toBeNull();
    expect(document.querySelector('.ny-toast-region')?.getAttribute('role')).toBeNull();
    close.click();
    flushSync();
    expect(document.querySelectorAll('.ny-toast')).toHaveLength(0);
    unmount(component);
  }, 10000);
});
