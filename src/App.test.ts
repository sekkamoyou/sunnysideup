// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMouseProfile } from 'libyolk';
import { PROFILES_KEY } from './lib/backup-store.js';
import { setLocale } from './lib/i18n.js';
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
  setLocale('ko');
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
    (item) => item.getAttribute('aria-label') === label || item.closest('label')?.textContent?.trim() === label,
  );
  if (!input) throw new Error(`radio not found: ${label}`);
  return input;
}

function openDialogButton(name: string): HTMLButtonElement {
  const dialog = document.querySelector<HTMLDialogElement>('dialog[open]');
  if (!dialog) throw new Error('no open dialog');
  const button = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(
    (item) => item.textContent?.trim() === name,
  );
  if (!button) throw new Error(`dialog button not found: ${name}`);
  return button;
}

async function startVirtual(): Promise<ReturnType<typeof mount>> {
  window.history.replaceState({}, '', '/?virtual=1');
  const component = mount(App, { target: document.body });
  flushSync();
  await waitFor(() => document.querySelector('.ssu-main--connected') !== null);
  await waitFor(() => document.querySelector('.ssu-stage-card') !== null);
  flushSync();
  return component;
}

describe('App integration', () => {
  it('merges an imported preset with changes from another tab and preserves unreadable entries', async () => {
    const original = createMouseProfile('기존', { pollingHz: 4000 });
    const imported = createMouseProfile('가져옴', { pollingHz: 2000 });
    const skipped = { schema: 'future', version: 5 };
    const component = mount(App, { target: document.body });
    flushSync();
    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    // Another tab saved before its storage event reached this tab.
    localStorage.setItem(PROFILES_KEY, JSON.stringify([skipped, original]));
    const input = document.querySelector<HTMLInputElement>('.ssu-preset-import-row input')!;
    const file = new File([JSON.stringify(imported)], 'preset.json');
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(() => document.querySelector('.ssu-preset-list')?.textContent?.includes('가져옴') ?? false);
    expect(JSON.parse(localStorage.getItem(PROFILES_KEY)!)).toEqual([skipped, original, imported]);
    await unmount(component);
  });

  it('keeps a preset deletion tied to the confirmed entry across storage events', async () => {
    const first = createMouseProfile('기존', { pollingHz: 4000 });
    const replacement = createMouseProfile('다른 탭', { pollingHz: 2000 });
    localStorage.setItem(PROFILES_KEY, JSON.stringify([first]));
    const component = mount(App, { target: document.body });
    flushSync();
    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    findButton('dialog[open] button', '기존 프리셋 메뉴').click();
    flushSync();
    findButton('.ssu-preset-menu button', '삭제').click();
    flushSync();
    localStorage.setItem(PROFILES_KEY, JSON.stringify([replacement]));
    window.dispatchEvent(new StorageEvent('storage', { key: PROFILES_KEY }));
    flushSync();
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('기존');
    findButton('[role="alertdialog"] button', '삭제').click();
    await waitFor(() => document.querySelector('.ny-toast')?.textContent?.includes('프리셋 목록이 변경') ?? false);
    expect(JSON.parse(localStorage.getItem(PROFILES_KEY)!)).toEqual([replacement]);
    expect(document.querySelector('.ssu-preset-name')?.textContent).toBe('다른 탭');
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    flushSync();
    expect(document.querySelector('.ssu-preset-name')).toBeNull();
    await unmount(component);
  });

  it('shows the unified dashboard when disconnected, disables settings, and keeps presets accessible', () => {
    const component = mount(App, { target: document.body });
    flushSync();
    expect(document.querySelector('.ssu-landing')).toBeNull();
    expect(document.querySelector('.ssu-logo-slot')?.getAttribute('aria-label')).toBe('SunnySideUp');
    expect(document.querySelector('.ssu-main--connected')).toBeNull();
    expect(document.querySelector('.ssu-driver-grid')).not.toBeNull();
    expect(document.querySelector('.ssu-stage')?.getAttribute('aria-label')).toBe('OP1 8K v2 연결');
    expect(document.body.textContent).toContain('디바이스 연결하기');
    expect(document.querySelector('main')?.textContent).not.toContain('가상 기기');
    expect(document.querySelector('.ssu-stage--idle')).not.toBeNull();
    expect(document.querySelector('[data-illustration="outline"]')).not.toBeNull();
    expect(document.querySelector('[data-vector="op1/cable"]')).toBeNull();

    const tabs = [...document.querySelectorAll<HTMLButtonElement>('.ssu-top-tabs [role="tab"]')];
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(['성능', '버튼', '센서']);
    for (const tab of tabs) expect(tab.disabled).toBe(true);

    const settings = document.querySelector('.ssu-settings')!;
    expect(settings.textContent).not.toContain('단계');
    expect(settings.textContent).toContain('활성 슬롯');
    const controls = [...settings.querySelectorAll<HTMLInputElement | HTMLButtonElement>('button, input, select')];
    expect(controls.length).toBeGreaterThan(8);
    for (const control of controls) expect(control.disabled).toBe(true);

    const connect = findButton('.ssu-stage button', '디바이스 연결하기');
    expect(connect.classList.contains('ny-button')).toBe(true);
    expect(connect.classList.contains('ny-button--secondary')).toBe(false);

    // Presets stay reachable while disconnected.
    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    const sheet = document.querySelector<HTMLDialogElement>('dialog[open]');
    expect(sheet?.classList.contains('ssu-sheet--presets')).toBe(true);
    expect(sheet?.textContent).toContain('저장된 프리셋 없음');
    expect(findButton('dialog[open] button', '현재 설정 저장').disabled).toBe(true);
    findButton('dialog[open] button', '프리셋 닫기').click();
    flushSync();

    const live = document.querySelector<HTMLElement>(
      '.ny-visually-hidden[role="status"][aria-live="polite"][aria-atomic="true"]',
    );
    expect(live).not.toBeNull();
    expect(live?.textContent).toBe('');
    expect(document.querySelector('.ny-toast-region')?.getAttribute('role')).toBeNull();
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
    expect(document.body.textContent).toContain('이전에 마우스에 적용한 설정이 끝까지 확인되지 않음');
    unmount(component);
  });

  it('does not write backups for the virtual device', async () => {
    const component = await startVirtual();
    await new Promise((resolve) => setTimeout(resolve, 50));
    flushSync();
    expect(window.localStorage.getItem('sunnysideup:raw-backups')).toBeNull();
    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    expect(document.querySelector('dialog[open]')?.textContent).toContain('저장된 기기 백업 없음');
    unmount(component);
  }, 10000);

  it('keeps the virtual apply path working and blocks duplicate apply clicks', async () => {
    const component = await startVirtual();
    const modeBadge = document.querySelector('.ssu-mode-badge');
    expect(modeBadge?.textContent?.trim()).toBe('가상 기기');
    expect(modeBadge?.getAttribute('role')).toBe('img');
    expect(modeBadge?.getAttribute('aria-label')).toBe('가상 기기');
    expect(modeBadge?.getAttribute('data-short')).toBe('가상');
    expect(document.querySelector('.ssu-readback__value')?.textContent).toContain('1600 CPI · 8000 Hz');
    expect(document.querySelector('.ssu-readback .ny-visually-hidden')?.textContent).toBe('현재 슬롯 1');
    expect(document.querySelector('.ssu-header')?.textContent).toContain('OP1 8K v2');

    radioByLabel('4000 Hz').click();
    flushSync();
    const changesBadge = document.querySelector('.ssu-changes-badge');
    expect(changesBadge?.textContent).toContain('변경 1건');
    expect(changesBadge?.getAttribute('title')).toContain('폴링레이트 8000 → 4000 Hz');
    expect(changesBadge?.parentElement?.classList.contains('ssu-device-group')).toBe(true);
    expect(changesBadge?.previousElementSibling?.classList.contains('ssu-mode-badge')).toBe(true);
    const discardButton = findButton('.ssu-topbar-right button', '변경 취소');
    expect(discardButton.classList.contains('ny-button--sm')).toBe(true);
    expect(
      document.querySelector('.ssu-header-apply-btn')?.classList.contains('ny-button--sm'),
    ).toBe(true);
    expect(document.querySelector('.ssu-theme-btn')?.classList.contains('ny-button--sm')).toBe(true);
    await waitFor(() => document.querySelector('.ssu-header-apply-btn') !== null);
    expect(document.querySelector('.ssu-apply-bar')).toBeNull();

    const apply = findButton('.ssu-topbar-right button', '마우스에 적용');
    apply.click();
    apply.click();
    flushSync();
    expect(findButton('.ssu-topbar-right button', '마우스에 적용').getAttribute('aria-busy')).toBe(
      'true',
    );

    await waitFor(() => document.querySelectorAll('.ny-toast').length > 0, 6000);
    await new Promise((resolve) => setTimeout(resolve, 400));
    flushSync();
    const toasts = [...document.querySelectorAll('.ny-toast')];
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.querySelector('div')?.textContent?.trim()).toBe('적용 완료');
    expect(document.querySelector('.ssu-header-apply-btn')).toBeNull();
    expect(document.querySelector('.ssu-apply-bar')).toBeNull();
    const message = toasts[0]!.querySelector<HTMLElement>('div')!;
    expect(message.getAttribute('role')).toBeNull();
    const live = document.querySelector<HTMLElement>(
      '.ny-visually-hidden[role="status"][aria-live="polite"][aria-atomic="true"]',
    )!;
    expect(live).not.toBeNull();
    expect(live.textContent).toBe('적용 완료');
    const close = toasts[0]!.querySelector<HTMLButtonElement>('button[aria-label="알림 닫기"]')!;
    expect(close.textContent?.trim()).toBe('');
    expect(close.classList.contains('ny-button')).toBe(true);
    expect(close.classList.contains('ny-button--icon')).toBe(true);
    expect(close.querySelector('svg')?.classList.contains('ny-icon')).toBe(true);
    expect(close.querySelector('svg')?.classList.contains('ny-icon--lg')).toBe(true);
    expect(close.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(close.closest('[role="status"]')).toBeNull();
    expect(document.querySelector('.ny-toast-region')?.getAttribute('role')).toBeNull();
    close.click();
    flushSync();
    expect(document.querySelectorAll('.ny-toast')).toHaveLength(0);
    unmount(component);
  }, 10000);

  it('pauses success toast timers while hovered or focused and resumes on leave', async () => {
    const component = await startVirtual();
    radioByLabel('4000 Hz').click();
    flushSync();
    findButton('.ssu-topbar-right button', '마우스에 적용').click();
    flushSync();
    await waitFor(() => document.querySelectorAll('.ny-toast').length === 1);
    const toast = document.querySelector<HTMLElement>('.ny-toast')!;
    await new Promise((resolve) => setTimeout(resolve, 2000));

    toast.dispatchEvent(new Event('pointerenter'));
    await new Promise((resolve) => setTimeout(resolve, 1300));
    flushSync();
    expect(document.querySelector('.ny-toast')).not.toBeNull();

    toast.dispatchEvent(new Event('pointerleave'));
    const close = toast.querySelector<HTMLButtonElement>('button')!;
    close.focus();
    flushSync();
    await new Promise((resolve) => setTimeout(resolve, 1300));
    flushSync();
    expect(document.querySelector('.ny-toast')).not.toBeNull();

    close.blur();
    flushSync();
    await waitFor(() => document.querySelector('.ny-toast') === null, 1800);
    unmount(component);
  }, 15000);

  it('blocks only-left-click revert and clears the hint when the condition disappears', async () => {
    const component = await startVirtual();
    document.getElementById('section-tab-buttons')!.click();
    flushSync();
    const callout = (slot: number) =>
      document.querySelector<HTMLButtonElement>(`.ssu-callout[data-slot="${slot}"]`)!;
    const guard = () => document.querySelector<HTMLElement>('.ssu-mapping-guard');

    callout(4).click();
    flushSync();
    radioByLabel('좌클릭').click();
    flushSync();
    callout(0).click();
    flushSync();
    radioByLabel('우클릭').click();
    flushSync();
    expect(guard()).toBeNull();

    // Side Back is now the only Left Click and its base action is not Left Click.
    callout(4).click();
    flushSync();
    expect(radioByLabel('좌클릭').checked).toBe(true);
    findButton('.ssu-mapping-card button', '되돌리기').click();
    flushSync();
    expect(radioByLabel('좌클릭').checked).toBe(true);
    expect(document.querySelector('.ssu-mapping-head .ssu-mapping-guard')?.textContent?.trim()).toBe(
      '다른 버튼에 좌클릭을 먼저 지정하세요.',
    );
    expect(document.querySelector('.ssu-mapping-panel .ssu-mapping-guard')).toBeNull();
    expect(document.querySelector('.ssu-mapping-card .ny-alert')).toBeNull();

    // Left-handed toggle changes the Left Click layout, so the hint disappears.
    const leftHanded = [...document.querySelectorAll<HTMLLabelElement>('label')].find(
      (label) => label.textContent?.trim() === '왼손잡이 모드',
    )!.querySelector<HTMLInputElement>('input')!;
    leftHanded.click();
    flushSync();
    expect(guard()).toBeNull();

    // Whole-cancel also resets the draft and removes any remaining hint condition.
    findButton('.ssu-topbar-right button', '변경 취소').click();
    flushSync();
    [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')]
      .find((button) => button.textContent?.trim() === '변경 취소')!
      .click();
    flushSync();
    expect(guard()).toBeNull();

    // An allowed revert (base is Left Click) still works and leaves no hint.
    callout(4).click();
    flushSync();
    radioByLabel('좌클릭').click();
    flushSync();
    callout(0).click();
    flushSync();
    radioByLabel('우클릭').click();
    flushSync();
    findButton('.ssu-mapping-card button', '되돌리기').click();
    flushSync();
    expect(radioByLabel('좌클릭').checked).toBe(true);
    expect(guard()).toBeNull();
    unmount(component);
  }, 15000);

  it('guards change cancel with confirmation, preserves draft across tabs, and saves a local preset', async () => {
    const component = await startVirtual();
    radioByLabel('4000 Hz').click();
    flushSync();
    expect(document.querySelector('.ssu-changes-badge')?.textContent).toContain('변경 1건');

    findButton('.ssu-topbar-right button', '변경 취소').click();
    flushSync();
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('변경 취소 확인');
    openDialogButton('계속 편집').click();
    flushSync();
    expect(document.querySelector('.ssu-changes-badge')?.textContent).toContain('변경 1건');

    findButton('.ssu-topbar-right button', '변경 취소').click();
    flushSync();
    openDialogButton('변경 취소').click();
    flushSync();
    expect(document.querySelector('.ssu-changes-badge')).toBeNull();
    expect(radioByLabel('8000 Hz').checked).toBe(true);
    radioByLabel('4000 Hz').click();
    flushSync();

    // Tab keyboard contract: arrows move focus, Enter selects, and draft survives tab switches.
    const performanceTab = document.getElementById('section-tab-performance') as HTMLButtonElement;
    const buttonsTab = document.getElementById('section-tab-buttons') as HTMLButtonElement;
    const sensorTab = document.getElementById('section-tab-sensor') as HTMLButtonElement;
    performanceTab.focus();
    performanceTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    flushSync();
    expect(document.activeElement).toBe(buttonsTab);
    expect(performanceTab.getAttribute('aria-selected')).toBe('true');
    buttonsTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    flushSync();
    expect(buttonsTab.getAttribute('aria-selected')).toBe('true');
    expect(document.querySelectorAll('.ssu-callouts button')).toHaveLength(7);
    expect(document.querySelector('.ssu-readback__value')?.textContent).toBe('1600 CPI · 8000 Hz');
    sensorTab.click();
    flushSync();
    expect(document.querySelector('[data-illustration="sensor"]')).not.toBeNull();
    expect(document.querySelector('[data-vector="sensor/axis"]')?.getAttribute('transform')).toBe(
      'translate(0 0)',
    );
    expect(document.querySelector('.ssu-sensor-angle-value')?.textContent).toBe('0°');
    const angleInput = document.querySelector<HTMLInputElement>('input[aria-label="센서 각도 보정"]')!;
    angleInput.value = '15';
    angleInput.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(document.querySelector('[data-vector="sensor/axis"]')?.getAttribute('transform')).toBe(
      'rotate(15 103 184) translate(0 0)',
    );
    expect(document.querySelector('.ssu-sensor-angle-value')?.textContent).toBe('+15°');
    performanceTab.click();
    flushSync();
    expect(radioByLabel('4000 Hz').checked).toBe(true);

    // Save the dirty draft as a local preset from the preset sheet.
    findButton('.ssu-topbar-right button', '프리셋').click();
    flushSync();
    findButton('dialog[open] button', '현재 설정 저장').click();
    flushSync();
    const sheet = document.querySelector<HTMLDialogElement>('dialog[open]')!;
    expect(sheet).not.toBeNull();
    const nameInput = document.getElementById('profile-name') as HTMLInputElement;
    expect(nameInput).not.toBeNull();
    nameInput.value = '아침 루틴';
    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    sheet.querySelector<HTMLFormElement>('.ssu-preset-save-form')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    await waitFor(() => document.querySelector('.ssu-preset-save-form') === null);
    expect(sheet.textContent).toContain('아침 루틴');
    expect(sheet.textContent).toContain('4000 Hz');
    const stored = JSON.parse(window.localStorage.getItem('sunnysideup:profiles') ?? '[]') as Array<{ name: string }>;
    expect(stored[0]?.name).toBe('아침 루틴');
    // Virtual devices keep device-based dirty tracking so the preset can still be applied.
    expect(document.querySelector('.ssu-changes-badge')?.textContent).toContain('변경 2건');
    findButton('dialog[open] button', '프리셋 닫기').click();
    flushSync();
    unmount(component);
  }, 10000);
});
