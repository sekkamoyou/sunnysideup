// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from './lib/i18n.js';
import { flushSync, mount, unmount } from 'svelte';
import { OP1_8K_V2_FW0111_FIXTURE } from 'libyolk';
import type { MockTransport } from 'libyolk/mock';

const hoisted = vi.hoisted(() => ({
  transports: [] as MockTransport[],
  pickCount: 0,
  configFrame: null as Uint8Array | null,
}));

vi.mock('./lib/adapters.js', async () => {
  const { createMockOp1Transport } = await import('libyolk/mock');
  const makeTransport = () =>
    createMockOp1Transport({
      writeScope: 'read-only',
      ...(hoisted.configFrame ? { configFrame: hoisted.configFrame } : {}),
    });
  return {
    browserAdapters: {
      isWebHidSupported: () => true,
      getLocks: () => null,
      createMockTransport: () => makeTransport(),
      pickRealDevice: async () => {
        hoisted.pickCount += 1;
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
  hoisted.configFrame = null;
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/');
  document.body.innerHTML = '';
});

afterEach(() => {
  setLocale(null);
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
    (item) => item.getAttribute('aria-label') === label || item.closest('label')?.textContent?.trim() === label,
  );
  if (!input) throw new Error(`radio not found: ${label}`);
  return input;
}

async function connectReal(component: ReturnType<typeof mount>): Promise<void> {
  const connect = findButton('.ssu-stage button', '디바이스 연결하기');
  connect.click();
  flushSync();
  await waitFor(() => document.querySelector('.ssu-main--connected') !== null);
  await waitFor(() => document.querySelector('.ssu-stage-card') !== null);
  flushSync();
  void component;
}

describe('Read-only real device integration', () => {
  it('never exposes device writes, keeps a local baseline for save/load/cancel, and reverts to device values from the menu', async () => {
    const component = mount(App, { target: document.body });
    flushSync();
    await connectReal(component);
    expect(document.querySelector('.ssu-mode-badge')?.textContent?.trim()).toBe('읽기 전용');
    expect(document.body.textContent).not.toContain('마우스에 적용');
    expect(document.querySelector('.ssu-apply-bar')).toBeNull();

    radioByLabel('4000 Hz').click();
    flushSync();
    expect(document.querySelector('.ssu-changes-badge')?.textContent).toContain('변경 1건');
    expect(document.querySelectorAll('.ssu-apply-bar')).toHaveLength(0);
    expect(document.body.textContent).not.toContain('마우스에 적용');

    // Saving a preset on read-only hardware clears unsaved changes (local baseline).
    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    findButton('dialog[open] button', '현재 설정 저장').click();
    flushSync();
    const nameInput = document.getElementById('profile-name') as HTMLInputElement;
    nameInput.value = '실물용';
    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    document
      .querySelector<HTMLFormElement>('dialog[open] .ssu-preset-save-form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await waitFor(() => document.querySelector('.ssu-preset-save-form') === null);
    expect(document.querySelector('.ssu-changes-badge')).toBeNull();
    expect(document.querySelectorAll('.ssu-topbar-right button')).toHaveLength(2);
    expect(document.querySelector('dialog[open]')?.textContent).toContain('실물용');
    findButton('dialog[open] button', '프리셋 닫기').click();
    flushSync();

    // Editing then cancelling returns to the last saved baseline, not the device value.
    radioByLabel('2000 Hz').click();
    flushSync();
    expect(document.querySelector('.ssu-changes-badge')?.textContent).toContain('변경 1건');
    findButton('.ssu-topbar-right button', '변경 취소').click();
    flushSync();
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('마지막으로 저장하거나 불러온 설정');
    [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')]
      .find((button) => button.textContent?.trim() === '변경 취소')!
      .click();
    flushSync();
    expect(radioByLabel('4000 Hz').checked).toBe(true);
    expect(document.querySelector('.ssu-changes-badge')).toBeNull();

    // Device values are restored explicitly from the device menu.
    document.getElementById('device-menu-trigger')!.click();
    flushSync();
    const menu = document.getElementById('device-menu')!;
    const revert = [...menu.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === '기기 값으로 되돌리기',
    )!;
    expect(revert.disabled).toBe(false);
    revert.click();
    flushSync();
    expect(radioByLabel('8000 Hz').checked).toBe(true);
    expect(document.querySelector('.ssu-changes-badge')).toBeNull();
    expect([...document.querySelectorAll('.ny-toast')].at(-1)?.textContent).toContain('기기 값으로 되돌림');

    // Loading a saved preset becomes the new baseline for unsaved changes and cancel.
    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    findButton('dialog[open] button', '불러오기').click();
    flushSync();
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(radioByLabel('4000 Hz').checked).toBe(true);
    expect(document.querySelector('.ssu-changes-badge')).toBeNull();
    expect([...document.querySelectorAll('.ny-toast')].at(-1)?.textContent).toContain('불러옴');

    radioByLabel('2000 Hz').click();
    flushSync();
    expect(document.querySelector('.ssu-changes-badge')?.textContent).toContain('변경 1건');
    findButton('.ssu-topbar-right button', '변경 취소').click();
    flushSync();
    [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')]
      .find((button) => button.textContent?.trim() === '변경 취소')!
      .click();
    flushSync();
    expect(radioByLabel('4000 Hz').checked).toBe(true);
    expect(document.querySelector('.ssu-changes-badge')).toBeNull();
    unmount(component);
  }, 15000);

  it('reflects a transport disconnect as disconnected, warns about unsaved changes, and allows reconnecting', async () => {
    const component = mount(App, { target: document.body });
    flushSync();
    await connectReal(component);
    expect(hoisted.pickCount).toBe(1);
    expect(hoisted.transports).toHaveLength(1);

    radioByLabel('4000 Hz').click();
    flushSync();
    expect(document.querySelector('.ssu-changes-badge')?.textContent).toContain('변경 1건');

    hoisted.transports[0]!.emitDisconnect();
    flushSync();
    await waitFor(() => document.querySelector('.ssu-stage--idle') !== null);
    expect(document.querySelector('.ssu-main--connected')).toBeNull();
    expect(document.querySelector('.ssu-mode-badge')).toBeNull();
    expect(document.querySelector('.ssu-driver-grid--idle')).not.toBeNull();
    expect(document.body.textContent).toContain('연결이 끊겼습니다');
    expect(document.body.textContent).toContain('저장하지 않은 변경 1건');
    const connect = findButton('.ssu-stage button', '디바이스 연결하기');
    expect(connect.disabled).toBe(false);
    const idleSettings = document.querySelector('.ssu-settings')!;
    for (const control of idleSettings.querySelectorAll<HTMLInputElement | HTMLButtonElement>('button, input, select')) {
      expect(control.disabled).toBe(true);
    }

    connect.click();
    flushSync();
    await waitFor(() => document.querySelector('.ssu-main--connected') !== null);
    await waitFor(() => document.querySelector('.ssu-mode-badge')?.textContent?.trim() === '읽기 전용');
    expect(hoisted.pickCount).toBe(2);
    expect(hoisted.transports).toHaveLength(2);
    expect(document.querySelector('.ssu-changes-badge')).toBeNull();
    expect(radioByLabel('8000 Hz').checked).toBe(true);
    expect(document.body.textContent).not.toContain('연결이 끊겼습니다');
    unmount(component);
  }, 15000);

  it('saves and reloads Glass Mode presets on a 4000 Hz device without locking an invalid polling patch', async () => {
    const frame = OP1_8K_V2_FW0111_FIXTURE.configWebHid.slice();
    frame[21] = 2; // 4000 Hz device
    hoisted.configFrame = frame;
    const component = mount(App, { target: document.body });
    flushSync();
    await connectReal(component);
    expect(radioByLabel('4000 Hz').checked).toBe(true);

    radioByLabel('8000 Hz').click();
    flushSync();
    document.getElementById('section-tab-sensor')!.click();
    flushSync();
    const glassLabel = [...document.querySelectorAll<HTMLLabelElement>('label')].find(
      (label) => label.textContent?.trim() === 'Glass Mode',
    )!;
    glassLabel.querySelector<HTMLInputElement>('input')!.click();
    flushSync();
    document.getElementById('section-tab-performance')!.click();
    flushSync();
    expect(radioByLabel('4000 Hz').checked).toBe(true);
    expect(radioByLabel('4000 Hz').disabled).toBe(true);
    expect(document.querySelector('.ssu-changes-badge')?.textContent).toContain('변경 2건');

    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    findButton('dialog[open] button', '현재 설정 저장').click();
    flushSync();
    const nameInput = document.getElementById('profile-name') as HTMLInputElement;
    nameInput.value = '글래스';
    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    document
      .querySelector<HTMLFormElement>('dialog[open] .ssu-preset-save-form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await waitFor(() => document.querySelector('.ssu-preset-save-form') === null);
    const sheet = document.querySelector<HTMLDialogElement>('dialog[open]')!;
    expect(sheet.querySelector('.ny-alert--danger')).toBeNull();
    expect(sheet.textContent).toContain('글래스');
    expect(sheet.textContent).toContain('폴링 고정');
    expect(document.querySelector('.ssu-changes-badge')).toBeNull();
    const stored = JSON.parse(window.localStorage.getItem('sunnysideup:profiles') ?? '[]') as Array<{
      name: string;
      patch: { pollingHz?: number; glassMode?: boolean };
    }>;
    expect(stored[0]?.name).toBe('글래스');
    expect(stored[0]?.patch.glassMode).toBe(true);
    expect(stored[0]?.patch.pollingHz).toBeUndefined();

    findButton('dialog[open] button', '프리셋 닫기').click();
    flushSync();
    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    findButton('dialog[open] button', '불러오기').click();
    flushSync();
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(document.querySelector('.ny-toast[data-tone="danger"]')).toBeNull();
    expect(document.querySelector('.ssu-changes-badge')).toBeNull();
    expect(radioByLabel('4000 Hz').checked).toBe(true);
    expect(radioByLabel('4000 Hz').disabled).toBe(true);
    document.getElementById('section-tab-sensor')!.click();
    flushSync();
    const glassAgain = [...document.querySelectorAll<HTMLLabelElement>('label')].find(
      (label) => label.textContent?.trim() === 'Glass Mode',
    )!;
    expect(glassAgain.querySelector<HTMLInputElement>('input')!.checked).toBe(true);
    unmount(component);
  }, 15000);

  it('asks for confirmation before refreshing or reverting to device values while dirty', async () => {
    const component = mount(App, { target: document.body });
    flushSync();
    await connectReal(component);
    radioByLabel('4000 Hz').click();
    flushSync();
    expect(document.querySelector('.ssu-changes-badge')?.textContent).toContain('변경 1건');

    const openMenuAndClick = (name: string) => {
      document.getElementById('device-menu-trigger')!.click();
      flushSync();
      const item = [...document.querySelectorAll<HTMLButtonElement>('#device-menu button')].find(
        (button) => button.textContent?.trim() === name,
      )!;
      item.click();
      flushSync();
    };

    openMenuAndClick('마우스에서 다시 읽기');
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('다시 읽기 확인');
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('변경 1건');
    [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')]
      .find((button) => button.textContent?.trim() === '취소')!
      .click();
    flushSync();
    expect(radioByLabel('4000 Hz').checked).toBe(true);
    expect(document.querySelector('.ssu-changes-badge')?.textContent).toContain('변경 1건');

    openMenuAndClick('기기 값으로 되돌리기');
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('기기 값으로 되돌리기 확인');
    [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')]
      .find((button) => button.textContent?.trim() === '취소')!
      .click();
    flushSync();
    expect(radioByLabel('4000 Hz').checked).toBe(true);

    openMenuAndClick('기기 값으로 되돌리기');
    [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')]
      .find((button) => button.textContent?.trim() === '기기 값으로 되돌리기')!
      .click();
    flushSync();
    expect(radioByLabel('8000 Hz').checked).toBe(true);
    expect(document.querySelector('.ssu-changes-badge')).toBeNull();
    unmount(component);
  }, 15000);
});
