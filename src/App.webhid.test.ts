// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { RawBackupV1 } from 'libyolk';
import type { MockTransport, MockTransportOptions } from 'libyolk/mock';
import { setLocale } from './lib/i18n.js';
import { MAX_SNAPSHOT_FILE_BYTES } from './lib/snapshot-import.js';

const hoisted = vi.hoisted(() => ({
  transports: [] as MockTransport[],
  pickCount: 0,
  transportOptions: {} as MockTransportOptions,
  cancelPicker: false,
  useFakeWebHid: false,
  webHidResets: [] as Uint8Array[],
  holdNextLock: false,
  lockEntered: null as (() => void) | null,
  lockRelease: null as (() => void) | null,
}));

vi.mock('./lib/adapters.js', async () => {
  const { createMockOp1Transport } = await import('libyolk/mock');
  const { WebHidTransport } = await import('libyolk/webhid');
  const { OP1_8K_V2_FW0111_FIXTURE } = await import('libyolk');
  const dataView = (bytes: Uint8Array): DataView => {
    const copy = bytes.slice();
    return new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
  };
  const createFakeWebHidTransport = () => {
    let opened = true;
    let last: 'fw' | 'config' | 'write' | null = null;
    let storedFrame = OP1_8K_V2_FW0111_FIXTURE.configWebHid.slice();
    const firmwareFrame = OP1_8K_V2_FW0111_FIXTURE.firmwareWebHid.slice();
    const device = {
      vendorId: 0x3367,
      productId: 0x1978,
      productName: 'Endgame Gear OP1 8K v2',
      collections: [
        {
          usagePage: 0xff01,
          usage: 0x0002,
          featureReports: [{ reportId: 0xa0 }, { reportId: 0xa1 }],
        },
      ],
      get opened(): boolean {
        return opened;
      },
      async open(): Promise<void> {
        opened = true;
      },
      async close(): Promise<void> {
        opened = false;
      },
      async sendFeatureReport(reportId: number, data: Uint8Array): Promise<void> {
        if (!opened) throw Object.assign(new Error('closed'), { name: 'InvalidStateError' });
        if (reportId === 0xa1 && data[0] === 0x02) {
          last = 'fw';
          return;
        }
        if (reportId === 0xa1 && data[0] === 0x12) {
          last = 'config';
          return;
        }
        if (reportId === 0xa0 && data[0] === 0x11) {
          const frame = new Uint8Array(1040);
          frame[0] = 0xa1;
          frame[1] = 0x01;
          frame.set(data.subarray(15, 1039), 16);
          storedFrame = frame;
          last = 'write';
          return;
        }
        if (reportId === 0xa1 && data[0] === 0x13) {
          hoisted.webHidResets.push(data.slice());
          last = 'write';
          return;
        }
        throw Object.assign(new Error('unexpected write'), { name: 'NotSupportedError' });
      },
      async receiveFeatureReport(reportId: number): Promise<DataView> {
        if (!opened) throw Object.assign(new Error('closed'), { name: 'InvalidStateError' });
        if (last === 'fw' && reportId === 0xa1) return dataView(firmwareFrame);
        if (last === 'config' && reportId === 0xa0) return dataView(storedFrame);
        if (last === 'write' && reportId === 0xa1) {
          const ack = new Uint8Array(64);
          ack[0] = 0xa1;
          ack[1] = 0x01;
          last = null;
          return dataView(ack);
        }
        throw Object.assign(new Error('unexpected read'), { name: 'NotSupportedError' });
      },
      addEventListener(): void {},
      removeEventListener(): void {},
    };
    return new WebHidTransport(device, { writeScope: 'factory-reset' });
  };
  const makeTransport = () => {
    if (hoisted.useFakeWebHid) {
      return createFakeWebHidTransport() as unknown as MockTransport;
    }
    return createMockOp1Transport({ writeScope: 'factory-reset', ...hoisted.transportOptions });
  };
  return {
    browserAdapters: {
      isWebHidSupported: () => true,
      getLocks: () => ({
        async request<T>(
          _name: string,
          _options: { readonly mode: 'exclusive' },
          callback: () => Promise<T>,
        ): Promise<T> {
          if (hoisted.holdNextLock) {
            hoisted.holdNextLock = false;
            hoisted.lockEntered?.();
            await new Promise<void>((resolve) => {
              hoisted.lockRelease = resolve;
            });
          }
          return callback();
        },
      }),
      createMockTransport: () => createMockOp1Transport(hoisted.transportOptions),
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
  hoisted.useFakeWebHid = false;
  hoisted.webHidResets.length = 0;
  hoisted.holdNextLock = false;
  hoisted.lockEntered = null;
  hoisted.lockRelease = null;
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

function createConfigReceiveGate(): {
  readonly transportOptions: MockTransportOptions;
  arm(): { readonly entered: Promise<void>; release: () => void };
} {
  let active = false;
  let enteredResolve: () => void = () => {};
  let releaseResolve: () => void = () => {};
  const transportOptions: MockTransportOptions = {
    hooks: {
      beforeReceive: async (reportId) => {
        if (active && reportId === 0xa0) {
          active = false;
          enteredResolve();
          await new Promise<void>((resolve) => {
            releaseResolve = resolve;
          });
        }
      },
    },
  };
  return {
    transportOptions,
    arm() {
      active = true;
      const entered = new Promise<void>((resolve) => {
        enteredResolve = resolve;
      });
      return {
        entered,
        release: () => releaseResolve(),
      };
    },
  };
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
    expect(factoryReset?.disabled).toBe(false);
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
    await waitFor(() => document.querySelector('.ssu-preset-save-form') === null);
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

  it('renders only visible diagnostic tables and keeps live input and the journal current', async () => {
    setLocale('en');
    const component = await connectReal('Connect device');
    const transport = hoisted.transports[0]!;
    const openDiagnostics = () => {
      document.getElementById('device-menu-trigger')!.click();
      flushSync();
      findButton('#device-menu button', 'Diagnostics').click();
      flushSync();
    };
    const packets = '#diag-panel-diagnostics';
    const fields = '#diag-panel-fields';
    radioByLabel('4000 Hz').click();
    transport.emitObserved03_50();
    transport.emitInputReport(0x03, [0x02, 1]);
    flushSync();
    expect(document.querySelector('.ssu-readback__value')?.textContent).toContain('800 CPI');
    expect(document.querySelector('.ssu-header-apply-btn')).not.toBeNull();
    expect(document.querySelector(`${packets} pre, ${fields} table`)).toBeNull();
    openDiagnostics();
    expect(document.querySelector(`${packets} pre, ${fields} table`)).toBeNull();
    document.getElementById('diag-tab-diagnostics')!.click();
    flushSync();
    expect(document.querySelectorAll(`${packets} tbody tr`)).toHaveLength(2);
    expect(document.querySelector(`${packets} pre`)?.textContent).toContain('0000');
    document.getElementById('diag-tab-fields')!.click();
    flushSync();
    expect(document.querySelector(`${packets} pre`)).toBeNull();
    expect(document.querySelector(`${fields} table`)).not.toBeNull();
    findButton('dialog[open] button', 'Close diagnostics').click();
    flushSync();
    expect(document.querySelector(`${fields} table`)).toBeNull();
    transport.emitInputReport(0x03, [0x06, 4]);
    flushSync();
    expect(document.querySelector('.ssu-readback__value')?.textContent).toContain('2000 Hz');
    openDiagnostics();
    document.getElementById('diag-tab-diagnostics')!.click();
    flushSync();
    expect(document.querySelectorAll(`${packets} tbody tr`)).toHaveLength(3);
    expect(document.querySelector(`${packets} tbody tr:last-child`)?.textContent).toContain('03 06 04');
    await unmount(component);
  });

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

  it('locks real writes when the original backup cannot be saved and recovers after retry verifies storage', async () => {
    const originalSetItem = Storage.prototype.setItem;
    const setItemSpy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key: string, value: string) {
        if (key === 'sunnysideup:raw-backups') {
          const error = new Error('storage full');
          error.name = 'QuotaExceededError';
          throw error;
        }
        return originalSetItem.call(this, key, value);
      });
    const component = await connectReal();
    await waitFor(() => document.body.textContent?.includes('원본 백업 저장 안 됨') ?? false);
    const workspaceAlert = document.querySelector('.ssu-workspace .ny-alert--warn');
    expect(workspaceAlert?.textContent).toContain('원본 백업 저장 안 됨');
    expect(findButton('.ssu-workspace button', '저장소 다시 시도')).not.toBeNull();
    expect(findButton('.ssu-workspace button', '원본 백업 다운로드')).not.toBeNull();
    expect(findButton('.ssu-workspace button', '백업 파일 확인')).not.toBeNull();

    radioByLabel('4000 Hz').click();
    flushSync();
    const blockedApply = document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn');
    expect(blockedApply).not.toBeNull();
    expect(blockedApply?.disabled).toBe(true);

    setItemSpy.mockRestore();
    findButton('.ssu-workspace button', '저장소 다시 시도').click();
    flushSync();
    await waitFor(() => document.querySelector('.ssu-workspace .ny-alert--warn') === null);
    expect(document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')?.disabled).toBe(false);
    const stored = JSON.parse(window.localStorage.getItem('sunnysideup:raw-backups') ?? '[]') as Array<{
      source?: string;
    }>;
    expect(stored).toHaveLength(1);
    expect(stored[0]?.source).toBe('webhid');
    unmount(component);
  }, 15000);

  it('keeps writes locked when retry reports success but storage does not contain the original', async () => {
    const originalSetItem = Storage.prototype.setItem;
    const setItemSpy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key: string, value: string) {
        if (key === 'sunnysideup:raw-backups') return; // pretend save without persisting
        return originalSetItem.call(this, key, value);
      });
    try {
      const component = await connectReal();
      await waitFor(() => document.body.textContent?.includes('원본 백업 저장 안 됨') ?? false);
      expect(window.localStorage.getItem('sunnysideup:raw-backups')).toBeNull();
      findButton('.ssu-workspace button', '저장소 다시 시도').click();
      flushSync();
      await new Promise((resolve) => setTimeout(resolve, 30));
      flushSync();
      expect(document.querySelector('.ssu-workspace .ny-alert--warn')).not.toBeNull();
      radioByLabel('4000 Hz').click();
      flushSync();
      expect(document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')?.disabled).toBe(true);
      unmount(component);
    } finally {
      setItemSpy.mockRestore();
    }
  }, 15000);

  it('keeps writes locked and reports an error when the backup Web Lock fails', async () => {
    for (const mode of ['sync', 'async'] as const) {
      const lockError = new Error(
        mode === 'sync' ? 'synchronous lock failure' : 'SecurityError lock denied',
      );
      if (mode === 'async') lockError.name = 'SecurityError';
      vi.stubGlobal('navigator', {
        locks: {
          request() {
            if (mode === 'sync') throw lockError;
            return Promise.reject(lockError);
          },
        },
      });
      try {
        window.localStorage.clear();
        window.sessionStorage.clear();
        document.body.innerHTML = '';
        hoisted.transports.length = 0;
        hoisted.pickCount = 0;
        const component = await connectReal();
        await waitFor(
          () => document.body.textContent?.includes(lockError.message) ?? false,
        );
        expect(window.localStorage.getItem('sunnysideup:raw-backups')).toBeNull();
        const alert = document.querySelector('.ssu-workspace .ny-alert--warn');
        expect(alert?.textContent).toContain('원본 백업 저장 안 됨');
        expect(document.querySelector('.ny-toast')?.textContent).toContain(lockError.message);
        radioByLabel('4000 Hz').click();
        flushSync();
        expect(document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')?.disabled).toBe(
          true,
        );
        expect(hoisted.transports[0]!.getStats().writes.store).toBe(0);
        unmount(component);
      } finally {
        vi.unstubAllGlobals();
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }
  }, 20000);

  it('does not unlock writes on download, rejects bad files, and unlocks only after verifying the matching file', async () => {
    const { createRawBackup, OP1_8K_V2_FW0111_FIXTURE } = await import('libyolk');
    const originalSetItem = Storage.prototype.setItem;
    const setItemSpy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key: string, value: string) {
        if (key === 'sunnysideup:raw-backups') {
          const error = new Error('storage full');
          error.name = 'QuotaExceededError';
          throw error;
        }
        return originalSetItem.call(this, key, value);
      });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        // Cancelable event is prevented yet click() returns normally.
        this.dispatchEvent(new Event('click', { cancelable: true }));
      });
    const createObjectUrl = vi.fn(() => 'blob:original-backup');
    const revokeObjectUrl = vi.fn();
    const urlWithBlob = URL as unknown as {
      createObjectURL?: (blob: Blob) => string;
      revokeObjectURL?: (url: string) => void;
    };
    const previousCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const previousRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrl,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrl,
    });
    const uploadBackupFile = async (text: string): Promise<void> => {
      const input = document.querySelector<HTMLInputElement>('.ssu-workspace input[type="file"]')!;
      expect(input).not.toBeNull();
      const file = new File([text], 'backup.json', { type: 'application/json' });
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: [file],
      });
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    try {
      const component = await connectReal();
      await waitFor(() => document.body.textContent?.includes('원본 백업 저장 안 됨') ?? false);
      radioByLabel('4000 Hz').click();
      flushSync();
      expect(document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')?.disabled).toBe(true);

      findButton('.ssu-workspace button', '원본 백업 다운로드').click();
      flushSync();
      await new Promise((resolve) => setTimeout(resolve, 30));
      flushSync();
      expect(createObjectUrl).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(document.querySelector('.ssu-workspace .ny-alert--warn')).not.toBeNull();
      expect(document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')?.disabled).toBe(true);
      expect(window.localStorage.getItem('sunnysideup:raw-backups')).toBeNull();
      expect(document.body.textContent).toContain(
        '원본 백업 다운로드를 요청했습니다. 저장한 파일을 확인하면 쓰기가 열립니다.',
      );

      const mockFile = createRawBackup(OP1_8K_V2_FW0111_FIXTURE.configWebHid, {
        firmwareRaw: 0x0111,
        firmwareVersion: 'V1.11',
        source: 'mock',
      });
      await uploadBackupFile(JSON.stringify(mockFile));
      await waitFor(() => document.body.textContent?.includes('일치하지 않습니다') ?? false);
      expect(document.querySelector('.ssu-workspace .ny-alert--warn')).not.toBeNull();
      expect(document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')?.disabled).toBe(true);

      await uploadBackupFile('{not json');
      await new Promise((resolve) => setTimeout(resolve, 30));
      flushSync();
      expect(document.querySelector('.ssu-workspace .ny-alert--warn')).not.toBeNull();

      const validFile = createRawBackup(OP1_8K_V2_FW0111_FIXTURE.configWebHid, {
        firmwareRaw: 0x0111,
        firmwareVersion: 'V1.11',
        source: 'webhid',
      });
      const oversized = new File([JSON.stringify(validFile)], 'oversized.json');
      const read = vi.spyOn(oversized, 'text');
      Object.defineProperty(oversized, 'size', { value: MAX_SNAPSHOT_FILE_BYTES + 1 });
      const input = document.querySelector<HTMLInputElement>('.ssu-workspace input[type="file"]')!;
      Object.defineProperty(input, 'files', { configurable: true, value: [oversized] });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      flushSync();
      expect(read).not.toHaveBeenCalled();
      expect(document.body.textContent).toContain('16 MiB');
      expect(document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')?.disabled).toBe(true);
      await uploadBackupFile(JSON.stringify(validFile));
      await waitFor(() => document.querySelector('.ssu-workspace .ny-alert--warn') === null);
      expect(document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')?.disabled).toBe(false);
      expect(document.body.textContent).toContain('원본 백업 파일이 확인되어 쓰기가 열렸습니다.');
      expect(window.localStorage.getItem('sunnysideup:raw-backups')).toBeNull();
      unmount(component);
    } finally {
      setItemSpy.mockRestore();
      clickSpy.mockRestore();
      if (previousCreate) Object.defineProperty(URL, 'createObjectURL', previousCreate);
      else Reflect.deleteProperty(urlWithBlob, 'createObjectURL');
      if (previousRevoke) Object.defineProperty(URL, 'revokeObjectURL', previousRevoke);
      else Reflect.deleteProperty(urlWithBlob, 'revokeObjectURL');
    }
  }, 15000);

  it('re-locks when the only saved original is deleted, clears conflicts, and restores focus', async () => {
    const { createRawBackup, OP1_8K_V2_FW0111_FIXTURE } = await import('libyolk');
    const mockBackup = createRawBackup(OP1_8K_V2_FW0111_FIXTURE.configWebHid, {
      firmwareRaw: 0x0111,
      firmwareVersion: 'V1.11',
      source: 'mock',
      createdAt: 1700000000000,
    });
    window.localStorage.setItem('sunnysideup:raw-backups', JSON.stringify([mockBackup]));
    const component = await connectReal();
    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    let rows = [...document.querySelectorAll<HTMLLIElement>('.ssu-backup-row')];
    expect(rows).toHaveLength(2);
    const mockRow = rows.find((row) => row.textContent?.includes('가상 기기'))!;
    const mockDelete = [...mockRow.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === '삭제',
    )!;
    mockDelete.click();
    flushSync();
    await waitFor(() => document.querySelectorAll('.ssu-backup-row').length === 1);
    await waitFor(() => document.activeElement?.closest('.ssu-backup-row') !== null);

    rows = [...document.querySelectorAll<HTMLLIElement>('.ssu-backup-row')];
    const onlyDelete = [...rows[0]!.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === '삭제',
    )!;
    onlyDelete.click();
    flushSync();
    await waitFor(() => document.querySelectorAll('.ssu-backup-row').length === 0);
    await waitFor(() => document.activeElement?.getAttribute('aria-label') === '프리셋 닫기');
    await waitFor(() => (document.body.textContent?.includes('원본 백업 저장 안 됨') ?? false));
    findButton('dialog[open] button', '프리셋 닫기').click();
    flushSync();
    radioByLabel('4000 Hz').click();
    flushSync();
    expect(document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')?.disabled).toBe(true);
    expect(window.localStorage.getItem('sunnysideup:raw-backups')).toBe('[]');
    unmount(component);
  }, 15000);

  it('re-locks after clearing storage and reconnecting even with stale backups in memory', async () => {
    const component = await connectReal();
    expect(document.querySelector('.ssu-workspace .ny-alert--warn')).toBeNull();
    hoisted.transports[0]!.emitDisconnect();
    flushSync();
    await waitFor(() => document.querySelector('.ssu-stage--idle') !== null);
    window.localStorage.removeItem('sunnysideup:raw-backups');
    const originalSetItem = Storage.prototype.setItem;
    const setItemSpy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key: string, value: string) {
        if (key === 'sunnysideup:raw-backups') {
          const error = new Error('storage full');
          error.name = 'QuotaExceededError';
          throw error;
        }
        return originalSetItem.call(this, key, value);
      });
    try {
      findButton('.ssu-stage button', '디바이스 연결하기').click();
      flushSync();
      await waitFor(() => document.querySelector('.ssu-main--connected') !== null);
      await waitFor(() => (document.body.textContent?.includes('원본 백업 저장 안 됨') ?? false));
      radioByLabel('4000 Hz').click();
      flushSync();
      expect(document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')?.disabled).toBe(true);
      expect(window.localStorage.getItem('sunnysideup:raw-backups')).toBeNull();
      unmount(component);
    } finally {
      setItemSpy.mockRestore();
    }
  }, 15000);

  it('still creates a readable raw backup when the source frame lacks Left Click', async () => {
    const { createRawBackup, OP1_8K_V2_FW0111_FIXTURE } = await import('libyolk');
    const missingLeft = OP1_8K_V2_FW0111_FIXTURE.configWebHid.slice();
    missingLeft[71] = 0x00;
    missingLeft[72] = 0x02;
    hoisted.transportOptions = { configFrame: missingLeft };
    const component = await connectReal();
    await waitFor(() => window.localStorage.getItem('sunnysideup:raw-backups') !== null);
    const stored = JSON.parse(window.localStorage.getItem('sunnysideup:raw-backups') ?? '[]') as Array<{
      source?: string;
      sha256?: string;
    }>;
    const expected = createRawBackup(missingLeft, {
      firmwareRaw: 0x0111,
      firmwareVersion: 'V1.11',
      source: 'webhid',
    });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.source).toBe('webhid');
    expect(stored[0]?.sha256).toBe(expected.sha256);
    expect(document.querySelector('.ssu-workspace .ny-alert--warn')).toBeNull();
    unmount(component);
  }, 15000);

  it('clears an open conflict dialog and does not store when the original backup is deleted', async () => {
    const component = await connectReal();
    const transport = hoisted.transports[0]!;
    const changed = transport.getConfigFrame().slice();
    changed[21] = 4; // device changed externally to 2000 Hz
    transport.setFrames({ configFrame: changed });
    radioByLabel('4000 Hz').click();
    flushSync();
    document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')!.click();
    flushSync();
    await waitFor(() => document.querySelector('dialog[open]')?.textContent?.includes('마우스 설정 변경됨') ?? false);
    const overwriteButton = [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')].find(
      (button) => button.textContent?.trim() === '내 편집 내용으로 덮어쓰기',
    )!;
    expect(overwriteButton).not.toBeUndefined();

    // Delete the only saved original while the conflict dialog is still open.
    const row = document.querySelector<HTMLLIElement>('.ssu-backup-row')!;
    const deleteButton = [...row.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === '삭제',
    )!;
    deleteButton.click();
    overwriteButton.click();
    flushSync();
    await waitFor(() => document.querySelector('dialog[open]') === null);
    expect(transport.getStats().writes.store).toBe(0);
    expect(document.body.textContent).toContain('원본 백업 저장 안 됨');
    unmount(component);
  }, 15000);

  it('re-confirms preserved-area restore with the fresh frame hash and then restores', async () => {
    const { createRawBackup, OP1_8K_V2_FW0111_FIXTURE } = await import('libyolk');
    const frame = OP1_8K_V2_FW0111_FIXTURE.configWebHid.slice();
    frame[23] = 0x42;
    const backup = {
      ...createRawBackup(frame, {
        firmwareRaw: 0x0111,
        firmwareVersion: 'V1.11',
        source: 'webhid',
        createdAt: 1700000000000,
      }),
      id: 'webhid-preserved',
    };
    window.localStorage.setItem('sunnysideup:raw-backups', JSON.stringify([backup]));
    const component = await connectReal();
    const transport = hoisted.transports[0]!;
    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    const firstRow = document.querySelector<HTMLLIElement>('.ssu-backup-row')!;
    const restore = [...firstRow.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === '복원',
    )!;
    restore.click();
    flushSync();
    const confirmRestoreButton = [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')].find(
      (button) => button.textContent?.trim() === '백업 복원',
    )!;
    confirmRestoreButton.click();
    flushSync();
    await waitFor(() =>
      [...document.querySelectorAll('dialog[open]')].some((dialog) =>
        dialog.textContent?.includes('보존 영역이 다른 백업') ?? false,
      ),
    );
    expect(transport.getStats().writes.store).toBe(0);
    const restoreAnyway = [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')].find(
      (button) => button.textContent?.trim() === '그대로 복원',
    )!;
    restoreAnyway.click();
    flushSync();
    await waitFor(() => transport.getStats().writes.store === 1);
    await waitFor(() => document.querySelector('dialog[open]') === null);
    expect(transport.getConfigFrame()[23]).toBe(0x42);
    unmount(component);
  }, 15000);

  it('blocks Store when the original backup disappears during a delayed Fresh Load on Apply', async () => {
    const gate = createConfigReceiveGate();
    hoisted.transportOptions = gate.transportOptions;
    const component = await connectReal();
    await waitFor(() => window.localStorage.getItem('sunnysideup:raw-backups') !== null);
    const transport = hoisted.transports[0]!;
    radioByLabel('4000 Hz').click();
    flushSync();
    const armed = gate.arm();
    const apply = document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')!;
    expect(apply.disabled).toBe(false);
    apply.click();
    flushSync();
    await armed.entered;
    window.localStorage.removeItem('sunnysideup:raw-backups');
    window.dispatchEvent(new StorageEvent('storage', { key: 'sunnysideup:raw-backups' }));
    armed.release();
    flushSync();
    await waitFor(() => document.body.textContent?.includes('원본 백업 저장 안 됨') ?? false);
    await new Promise((resolve) => setTimeout(resolve, 50));
    flushSync();
    expect(transport.getStats().writes.store).toBe(0);
    expect(document.body.textContent).not.toContain('마지막 적용 결과 확인 실패');
    expect(document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')?.disabled).toBe(true);
    unmount(component);
  }, 15000);

  it('blocks Store when the original backup disappears during a delayed Fresh Load on Conflict Overwrite', async () => {
    const gate = createConfigReceiveGate();
    hoisted.transportOptions = gate.transportOptions;
    const component = await connectReal();
    await waitFor(() => window.localStorage.getItem('sunnysideup:raw-backups') !== null);
    const transport = hoisted.transports[0]!;
    const changed = transport.getConfigFrame().slice();
    changed[21] = 4;
    transport.setFrames({ configFrame: changed });
    radioByLabel('4000 Hz').click();
    flushSync();
    document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')!.click();
    flushSync();
    await waitFor(
      () =>
        [...document.querySelectorAll('dialog[open]')].some((dialog) =>
          dialog.textContent?.includes('마우스 설정 변경됨') ?? false,
        ),
    );
    const overwrite = [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')].find(
      (button) => button.textContent?.trim() === '내 편집 내용으로 덮어쓰기',
    )!;
    const armed = gate.arm();
    overwrite.click();
    flushSync();
    await armed.entered;
    window.localStorage.removeItem('sunnysideup:raw-backups');
    window.dispatchEvent(new StorageEvent('storage', { key: 'sunnysideup:raw-backups' }));
    armed.release();
    flushSync();
    await waitFor(() => document.body.textContent?.includes('원본 백업 저장 안 됨') ?? false);
    await waitFor(() => document.querySelector('dialog[open]') === null);
    await new Promise((resolve) => setTimeout(resolve, 50));
    flushSync();
    expect(transport.getStats().writes.store).toBe(0);
    expect(document.body.textContent).not.toContain('마지막 적용 결과 확인 실패');
    unmount(component);
  }, 15000);

  it('blocks Store when the original backup disappears during a delayed Fresh Load on Restore', async () => {
    const gate = createConfigReceiveGate();
    hoisted.transportOptions = gate.transportOptions;
    const component = await connectReal();
    await waitFor(() => window.localStorage.getItem('sunnysideup:raw-backups') !== null);
    const transport = hoisted.transports[0]!;
    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    const row = document.querySelector<HTMLLIElement>('.ssu-backup-row')!;
    const restore = [...row.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === '복원',
    )!;
    restore.click();
    flushSync();
    const confirm = [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')].find(
      (button) => button.textContent?.trim() === '백업 복원',
    )!;
    const armed = gate.arm();
    confirm.click();
    flushSync();
    await armed.entered;
    window.localStorage.removeItem('sunnysideup:raw-backups');
    window.dispatchEvent(new StorageEvent('storage', { key: 'sunnysideup:raw-backups' }));
    armed.release();
    flushSync();
    await waitFor(() => document.body.textContent?.includes('원본 백업 저장 안 됨') ?? false);
    await new Promise((resolve) => setTimeout(resolve, 50));
    flushSync();
    expect(transport.getStats().writes.store).toBe(0);
    expect(document.body.textContent).not.toContain('마지막 적용 결과 확인 실패');
    unmount(component);
  }, 15000);

  it('ignores a delayed backup file verification result from a previous session', async () => {
    const { createRawBackup, OP1_8K_V2_FW0111_FIXTURE } = await import('libyolk');
    const originalSetItem = Storage.prototype.setItem;
    const setItemSpy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key: string, value: string) {
        if (key === 'sunnysideup:raw-backups') {
          const error = new Error('storage full');
          error.name = 'QuotaExceededError';
          throw error;
        }
        return originalSetItem.call(this, key, value);
      });
    try {
      const component = await connectReal();
      await waitFor(() => document.body.textContent?.includes('원본 백업 저장 안 됨') ?? false);
      const backup = createRawBackup(OP1_8K_V2_FW0111_FIXTURE.configWebHid, {
        firmwareRaw: 0x0111,
        firmwareVersion: 'V1.11',
        source: 'webhid',
      });
      let resolveText!: (value: string) => void;
      const deferredText = new Promise<string>((resolve) => {
        resolveText = resolve;
      });
      const input = document.querySelector<HTMLInputElement>('.ssu-workspace input[type="file"]')!;
      const file = new File(['placeholder'], 'backup.json', { type: 'application/json' });
      Object.defineProperty(file, 'text', {
        configurable: true,
        value: () => deferredText,
      });
      Object.defineProperty(input, 'files', { configurable: true, value: [file] });
      input.dispatchEvent(new Event('change', { bubbles: true }));

      hoisted.transports[0]!.emitDisconnect();
      flushSync();
      await waitFor(() => document.querySelector('.ssu-stage--idle') !== null);
      findButton('.ssu-stage button', '디바이스 연결하기').click();
      flushSync();
      await waitFor(() => document.querySelector('.ssu-main--connected') !== null);
      await waitFor(() => document.body.textContent?.includes('원본 백업 저장 안 됨') ?? false);
      expect(hoisted.transports).toHaveLength(2);

      resolveText(JSON.stringify(backup));
      await new Promise((resolve) => setTimeout(resolve, 50));
      flushSync();
      expect(document.querySelector('.ssu-workspace .ny-alert--warn')).not.toBeNull();
      expect(document.body.textContent).not.toContain('원본 백업 파일이 확인되어 쓰기가 열렸습니다.');
      radioByLabel('4000 Hz').click();
      flushSync();
      expect(document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')?.disabled).toBe(true);
      expect(hoisted.transports[1]!.getStats().writes.store).toBe(0);
      unmount(component);
    } finally {
      setItemSpy.mockRestore();
    }
  }, 15000);

  it('re-locks on a storage event deletion and blocks apply if storage disappears right before write', async () => {
    const component = await connectReal();
    const transport = hoisted.transports[0]!;
    radioByLabel('4000 Hz').click();
    flushSync();

    window.localStorage.removeItem('sunnysideup:raw-backups');
    window.dispatchEvent(new StorageEvent('storage', { key: 'sunnysideup:raw-backups' }));
    flushSync();
    await waitFor(() => document.body.textContent?.includes('원본 백업 저장 안 됨') ?? false);
    expect(document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')?.disabled).toBe(true);
    expect(transport.getStats().writes.store).toBe(0);

    findButton('.ssu-workspace button', '저장소 다시 시도').click();
    flushSync();
    await waitFor(() => document.querySelector('.ssu-workspace .ny-alert--warn') === null);
    const readyApply = document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn');
    expect(readyApply?.disabled).toBe(false);

    // Remove without storage event: the pre-write recheck must still block.
    window.localStorage.removeItem('sunnysideup:raw-backups');
    readyApply!.click();
    flushSync();
    await new Promise((resolve) => setTimeout(resolve, 50));
    flushSync();
    expect(transport.getStats().writes.store).toBe(0);
    expect(document.querySelector('.ssu-workspace .ny-alert--warn')).not.toBeNull();
    expect(document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')?.disabled).toBe(true);
    expect(document.body.textContent).toContain('원본 백업 저장 안 됨');
    unmount(component);
  }, 15000);

  it('protects the active session original from automatic pruning at 20 backups', async () => {
    const { createRawBackup, OP1_8K_V2_FW0111_FIXTURE } = await import('libyolk');
    const component = await connectReal();
    const transport = hoisted.transports[0]!;
    const base = OP1_8K_V2_FW0111_FIXTURE.configWebHid;
    const make = (byte: number, createdAt: number, id: string): RawBackupV1 => {
      const frame = base.slice();
      frame[200] = byte;
      return {
        ...createRawBackup(frame, {
          firmwareRaw: 0x0111,
          firmwareVersion: 'V1.11',
          source: 'webhid',
          createdAt,
        }),
        id,
      };
    };
    const groupOldest = make(1, 1000, 'group-oldest');
    const activeOriginal: RawBackupV1 = {
      ...createRawBackup(base, {
        firmwareRaw: 0x0111,
        firmwareVersion: 'V1.11',
        source: 'webhid',
        createdAt: 1500,
      }),
      id: 'active-original',
    };
    const fillers: RawBackupV1[] = [];
    for (let index = 0; index < 18; index += 1) {
      fillers.push(make(2 + index, 2000 + index, `filler-${index}`));
    }
    const twenty = [groupOldest, activeOriginal, ...fillers];
    expect(twenty).toHaveLength(20);
    window.localStorage.setItem('sunnysideup:raw-backups', JSON.stringify(twenty));
    window.dispatchEvent(new StorageEvent('storage', { key: 'sunnysideup:raw-backups' }));
    flushSync();
    expect(document.querySelector('.ssu-workspace .ny-alert--warn')).toBeNull();

    radioByLabel('4000 Hz').click();
    flushSync();
    const apply = document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')!;
    expect(apply.disabled).toBe(false);
    apply.click();
    flushSync();
    await waitFor(() => transport.getStats().writes.store === 1);
    await waitFor(() => {
      const stored = JSON.parse(
        window.localStorage.getItem('sunnysideup:raw-backups') ?? '[]',
      ) as Array<{ sha256?: string }>;
      return (
        stored.length === 20 &&
        stored.some((item) => item.sha256 === activeOriginal.sha256) &&
        !stored.some((item) => item.sha256 === fillers[0]?.sha256)
      );
    });
    expect(document.querySelector('.ssu-workspace .ny-alert--warn')).toBeNull();

    await new Promise((resolve) => setTimeout(resolve, 30));
    flushSync();
    radioByLabel('2000 Hz').click();
    flushSync();
    const applyAgain = document.querySelector<HTMLButtonElement>('.ssu-header-apply-btn')!;
    expect(applyAgain.disabled).toBe(false);
    applyAgain.click();
    flushSync();
    await waitFor(() => transport.getStats().writes.store === 2);
    expect(document.querySelector('.ssu-workspace .ny-alert--warn')).toBeNull();
    unmount(component);
  }, 15000);

  it('enables and runs factory reset on real WebHID with a secured backup and shows reloaded-unverified notice', async () => {
    hoisted.useFakeWebHid = true;
    const component = await connectReal();
    await waitFor(() => window.localStorage.getItem('sunnysideup:raw-backups') !== null);
    document.getElementById('device-menu-trigger')!.click();
    flushSync();
    await waitFor(() => document.querySelector<HTMLDivElement>('#device-menu')?.hidden === false);
    const factoryItem = [
      ...document.querySelectorAll<HTMLButtonElement>('#device-menu button'),
    ].find((button) => button.textContent?.includes('공장 초기화'))!;
    expect(factoryItem.disabled).toBe(false);
    factoryItem.click();
    flushSync();
    await waitFor(() =>
      [...document.querySelectorAll('dialog[open]')].some((dialog) =>
        dialog.textContent?.includes('공장 초기화'),
      ),
    );
    const confirm = [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')].find(
      (button) => button.textContent?.trim() === '공장 초기화',
    )!;
    confirm.click();
    flushSync();
    await waitFor(() => hoisted.webHidResets.length === 1);
    const resetPayload = hoisted.webHidResets[0]!;
    expect(resetPayload).toHaveLength(63);
    expect(resetPayload[0]).toBe(0x13);
    expect([...resetPayload.slice(1)].every((byte) => byte === 0)).toBe(true);
    await waitFor(
      () =>
        [...document.querySelectorAll('.ny-toast')].some((toast) =>
          toast.textContent?.includes('초기화 명령 전송 후 설정 다시 읽음'),
        ),
    );
    expect(document.body.textContent).not.toContain('마지막 적용 결과 확인 실패');
    expect(document.querySelector('dialog[open]')).toBeNull();
    unmount(component);
  }, 15000);

  it('disables and blocks real factory reset while the original backup is not secured', async () => {
    const originalSetItem = Storage.prototype.setItem;
    const setItemSpy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key: string, value: string) {
        if (key === 'sunnysideup:raw-backups') {
          const error = new Error('storage full');
          error.name = 'QuotaExceededError';
          throw error;
        }
        return originalSetItem.call(this, key, value);
      });
    try {
      const component = await connectReal();
      await waitFor(() => document.body.textContent?.includes('원본 백업 저장 안 됨') ?? false);
      document.getElementById('device-menu-trigger')!.click();
      flushSync();
      await waitFor(() => document.querySelector<HTMLDivElement>('#device-menu')?.hidden === false);
      const factoryItem = [
        ...document.querySelectorAll<HTMLButtonElement>('#device-menu button'),
      ].find((button) => button.textContent?.includes('공장 초기화'))!;
      expect(factoryItem.disabled).toBe(true);
      factoryItem.click();
      flushSync();
      expect(document.querySelector('dialog[open]')).toBeNull();
      expect(hoisted.transports[0]!.getStats().writes.reset).toBe(0);
      unmount(component);
    } finally {
      setItemSpy.mockRestore();
    }
  }, 15000);

  it('closes the factory reset dialog when the original backup is removed via storage event', async () => {
    const component = await connectReal();
    await waitFor(() => window.localStorage.getItem('sunnysideup:raw-backups') !== null);
    document.getElementById('device-menu-trigger')!.click();
    flushSync();
    await waitFor(() => document.querySelector<HTMLDivElement>('#device-menu')?.hidden === false);
    const factoryItem = [
      ...document.querySelectorAll<HTMLButtonElement>('#device-menu button'),
    ].find((button) => button.textContent?.includes('공장 초기화'))!;
    factoryItem.click();
    flushSync();
    await waitFor(() =>
      [...document.querySelectorAll('dialog[open]')].some((dialog) =>
        dialog.textContent?.includes('공장 초기화'),
      ),
    );
    window.localStorage.removeItem('sunnysideup:raw-backups');
    window.dispatchEvent(new StorageEvent('storage', { key: 'sunnysideup:raw-backups' }));
    flushSync();
    await waitFor(() => document.querySelector('dialog[open]') === null);
    expect(document.body.textContent).toContain('원본 백업 저장 안 됨');
    expect(hoisted.transports[0]!.getStats().writes.reset).toBe(0);
    unmount(component);
  }, 15000);

  it('blocks factory reset via onBeforeRealCommit when the original disappears while waiting for the Web Lock', async () => {
    const component = await connectReal();
    await waitFor(() => window.localStorage.getItem('sunnysideup:raw-backups') !== null);
    document.getElementById('device-menu-trigger')!.click();
    flushSync();
    await waitFor(() => document.querySelector<HTMLDivElement>('#device-menu')?.hidden === false);
    const factoryItem = [
      ...document.querySelectorAll<HTMLButtonElement>('#device-menu button'),
    ].find((button) => button.textContent?.includes('공장 초기화'))!;
    factoryItem.click();
    flushSync();
    await waitFor(() =>
      [...document.querySelectorAll('dialog[open]')].some((dialog) =>
        dialog.textContent?.includes('공장 초기화'),
      ),
    );
    let markEntered!: () => void;
    const entered = new Promise<void>((resolve) => {
      markEntered = resolve;
    });
    hoisted.holdNextLock = true;
    hoisted.lockEntered = () => markEntered();
    const confirm = [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')].find(
      (button) => button.textContent?.trim() === '공장 초기화',
    )!;
    confirm.click();
    flushSync();
    await entered;
    window.localStorage.removeItem('sunnysideup:raw-backups');
    window.dispatchEvent(new StorageEvent('storage', { key: 'sunnysideup:raw-backups' }));
    flushSync();
    const release = hoisted.lockRelease;
    hoisted.lockRelease = null;
    release?.();
    await waitFor(() => document.body.textContent?.includes('원본 백업 저장 안 됨') ?? false);
    await waitFor(() =>
      [...document.querySelectorAll('.ny-toast')].some((toast) =>
        toast.textContent?.includes('원본 백업 저장 안 됨'),
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    flushSync();
    expect(hoisted.transports[0]!.getStats().writes.reset).toBe(0);
    expect(document.body.textContent).not.toContain('마지막 적용 결과 확인 실패');
    expect(document.querySelector('dialog[open]')).toBeNull();
    unmount(component);
  }, 15000);

  it('marks legacy mock and source-missing backups and blocks restoring them on a real session', async () => {
    const { createRawBackup, OP1_8K_V2_FW0111_FIXTURE } = await import('libyolk');
    const mockBackup = createRawBackup(OP1_8K_V2_FW0111_FIXTURE.configWebHid, {
      firmwareRaw: 0x0111,
      firmwareVersion: 'V1.11',
      source: 'mock',
      createdAt: 1700000000000,
    });
    const missingSource = createRawBackup(OP1_8K_V2_FW0111_FIXTURE.configWebHid, {
      firmwareRaw: 0x0111,
      firmwareVersion: 'V1.11',
      createdAt: 1700000000001,
    });
    window.localStorage.setItem(
      'sunnysideup:raw-backups',
      JSON.stringify([mockBackup, missingSource]),
    );
    const component = await connectReal();
    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    const mockRow = document
      .querySelector('[data-backup-source="mock"]')
      ?.closest<HTMLLIElement>('.ssu-backup-row');
    const unknownRow = document
      .querySelector('[data-backup-source="unknown"]')
      ?.closest<HTMLLIElement>('.ssu-backup-row');
    expect(mockRow).not.toBeNull();
    expect(unknownRow).not.toBeNull();
    expect(mockRow?.textContent).toContain('가상 기기');
    expect(unknownRow?.textContent).toContain('출처 미확인');
    for (const row of [mockRow, unknownRow]) {
      const restore = [...(row?.querySelectorAll('button') ?? [])].find(
        (button) => button.textContent?.trim() === '복원',
      );
      expect(restore?.disabled).toBe(true);
      expect(restore?.title).toContain('실물 기기에는 실물 기기 백업만 복원할 수 있습니다.');
    }
    unmount(component);
  }, 15000);
});
