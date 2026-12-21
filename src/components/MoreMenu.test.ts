// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { setLocale } from '../lib/i18n.js';
import { flushSync, mount, unmount } from 'svelte';
import MoreMenu from './MoreMenu.svelte';

beforeEach(() => {
  setLocale('ko');
  vi.stubEnv('VITE_BUILD_COMMIT', 'b011c51');
});

afterEach(() => {
  vi.unstubAllEnvs();
  setLocale(null);
  document.body.innerHTML = '';
});

interface MenuTestProps {
  connected: boolean;
  busy: boolean;
  canRefresh: boolean;
  canDisconnect: boolean;
  factoryResetEnabled: boolean;
  solid: boolean;
  firmwareLabel: string | null;
  readOnlyFallback: boolean;
  canRevertToDevice: boolean;
}

function renderMenu(overrides: Partial<MenuTestProps> = {}) {
  const callbacks = {
    onRefresh: vi.fn(),
    onOpenDiagnostics: vi.fn(),
    onDisconnect: vi.fn(),
    onToggleSolid: vi.fn(),
    onRequestFactoryReset: vi.fn(),
    onRevertToDevice: vi.fn(),
  };
  const component = mount(MoreMenu, {
    target: document.body,
    props: {
      connected: true,
      busy: false,
      canRefresh: true,
      canDisconnect: true,
      factoryResetEnabled: false,
      solid: false,
      firmwareLabel: 'V1.11',
      readOnlyFallback: true,
      canRevertToDevice: false,
      ...callbacks,
      ...overrides,
    },
  });
  flushSync();
  return { component, callbacks };
}

const ITEM_SELECTOR =
  '#device-menu [role="menuitem"]:not(:disabled), #device-menu [role="menuitemcheckbox"]:not(:disabled)';

function enabledItems(): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>(ITEM_SELECTOR)];
}

function allItems(): HTMLButtonElement[] {
  return [
    ...document.querySelectorAll<HTMLButtonElement>(
      '#device-menu [role="menuitem"], #device-menu [role="menuitemcheckbox"]',
    ),
  ];
}

async function settle(): Promise<void> {
  for (let index = 0; index < 8; index += 1) {
    await Promise.resolve();
    flushSync();
  }
}

async function openByClick(): Promise<HTMLButtonElement> {
  const trigger = document.getElementById('device-menu-trigger') as HTMLButtonElement;
  trigger.click();
  flushSync();
  await settle();
  return trigger;
}

describe('Device menu keyboard and focus behavior', () => {
  it('opens on click with hidden contract, firmware info, and skips disabled items', async () => {
    const { component } = renderMenu();
    const menu = document.getElementById('device-menu') as HTMLDivElement;
    expect(menu.hidden).toBe(true);
    expect(menu.hasAttribute('popover')).toBe(false);
    expect(menu.classList.contains('ny-material--veil')).toBe(true);
    expect(document.getElementById('device-menu-trigger')?.textContent).toContain('OP1 8K v2');
    await openByClick();
    expect(menu.hidden).toBe(false);
    expect(menu.textContent).toContain('펌웨어');
    expect(menu.textContent).toContain('V1.11');
    expect(menu.textContent).toContain('진단 도구');
    const items = enabledItems();
    expect(items.length).toBeGreaterThan(3);
    expect(items[0]!.textContent?.trim()).toBe('마우스에서 다시 읽기');
    expect(document.activeElement).toBe(items[0]);
    const danger = allItems().find((item) => item.textContent?.includes('공장 초기화'))!;
    expect(danger.disabled).toBe(true);
    const deviceRevert = allItems().find((item) => item.textContent?.includes('기기 값으로 되돌리기'))!;
    expect(deviceRevert.disabled).toBe(true);
    const solidItem = allItems().find((item) => item.textContent?.includes('불투명 표면 사용'))!;
    expect(solidItem.textContent?.trim()).toBe('불투명 표면 사용');
    expect(solidItem.querySelector('.ssu-menu-check')).toBeNull();
    expect(solidItem.children).toHaveLength(0);
    unmount(component);
  });

  it('shows the build commit under firmware as a non-interactive info row in Korean and English', async () => {
    const korean = renderMenu();
    const menu = document.getElementById('device-menu') as HTMLDivElement;
    const infoRows = [...menu.querySelectorAll<HTMLDivElement>('.ssu-menu-info')];
    expect(infoRows).toHaveLength(2);
    expect(infoRows.map((row) => row.getAttribute('role'))).toEqual(['none', 'none']);
    expect(infoRows[0]?.textContent).toContain('펌웨어');
    expect(infoRows[0]?.textContent).toContain('V1.11');
    expect(infoRows[1]?.querySelector('span')?.textContent).toBe('빌드');
    expect(infoRows[1]?.querySelector('strong')?.textContent).toBe(
      import.meta.env.VITE_BUILD_COMMIT,
    );
    expect(infoRows[1]?.querySelector('button, a, input, select, textarea, [tabindex]')).toBeNull();
    expect(infoRows[1]?.getAttribute('tabindex')).toBeNull();
    expect(menu.children[0]).toBe(infoRows[0]);
    expect(menu.children[1]).toBe(infoRows[1]);
    expect(menu.children[2]?.classList.contains('ny-divider')).toBe(true);
    expect(menu.children[3]?.getAttribute('role')).toBe('menuitem');
    unmount(korean.component);
    document.body.innerHTML = '';

    setLocale('en');
    const english = renderMenu();
    const enMenu = document.getElementById('device-menu') as HTMLDivElement;
    const enRows = [...enMenu.querySelectorAll<HTMLDivElement>('.ssu-menu-info')];
    expect(enRows[0]?.textContent).toContain('Firmware');
    expect(enRows[1]?.querySelector('span')?.textContent).toBe('Build');
    expect(enRows[1]?.querySelector('strong')?.textContent).toBe(
      import.meta.env.VITE_BUILD_COMMIT,
    );
    expect(enMenu.children[0]).toBe(enRows[0]);
    expect(enMenu.children[1]).toBe(enRows[1]);
    expect(enMenu.children[2]?.classList.contains('ny-divider')).toBe(true);
    unmount(english.component);
  });

  it('supports ArrowUp/Down wrapping, Home/End, first-letter search, and skips disabled rows', async () => {
    const { component } = renderMenu();
    await openByClick();
    const menu = document.getElementById('device-menu') as HTMLDivElement;
    const items = enabledItems();

    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[1]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(items[items.length - 1]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[0]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(items[items.length - 1]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(document.activeElement).toBe(items[0]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: '진', bubbles: true }));
    expect(document.activeElement?.textContent).toContain('진단 도구');
    unmount(component);
  });

  it('closes with Escape and restores trigger focus, closes on Tab, outside pointer, and outside focus', async () => {
    const { component, callbacks } = renderMenu();
    const trigger = document.getElementById('device-menu-trigger') as HTMLButtonElement;
    const menu = document.getElementById('device-menu') as HTMLDivElement;
    await openByClick();
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    flushSync();
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);

    await openByClick();
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    flushSync();
    expect(menu.hidden).toBe(true);

    await openByClick();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    flushSync();
    expect(menu.hidden).toBe(true);

    await openByClick();
    document.body.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    flushSync();
    expect(menu.hidden).toBe(true);

    // Trigger ArrowUp opens focusing the last enabled item; selecting invokes callback and restores focus.
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    flushSync();
    await settle();
    const items = enabledItems();
    expect(menu.hidden).toBe(false);
    expect(document.activeElement).toBe(items[items.length - 1]);
    const diagnostics = items.find((item) => item.textContent?.includes('진단 도구'))!;
    diagnostics.click();
    flushSync();
    expect(callbacks.onOpenDiagnostics).toHaveBeenCalledTimes(1);
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    unmount(component);
  });

  it('marks the solid surface item, enables factory reset only when allowed, and exposes device revert for read-only fallback', async () => {
    const { component, callbacks } = renderMenu({
      solid: true,
      factoryResetEnabled: true,
      canRevertToDevice: true,
    });
    await openByClick();
    const items = allItems();
    const solidItem = items.find((item) => item.textContent?.includes('불투명 표면'))!;
    expect(solidItem.getAttribute('role')).toBe('menuitemcheckbox');
    expect(solidItem.getAttribute('aria-checked')).toBe('true');
    expect(solidItem.querySelector('svg')).not.toBeNull();
    expect(solidItem.querySelector('.ssu-menu-check')).toBe(solidItem.lastElementChild);
    expect(solidItem.firstChild?.nodeType).toBe(Node.TEXT_NODE);
    expect(solidItem.firstChild?.textContent?.trim()).toBe('불투명 표면 사용');
    expect(enabledItems()).toContain(solidItem);
    solidItem.click();
    flushSync();
    expect(callbacks.onToggleSolid).toHaveBeenCalledTimes(1);

    await openByClick();
    const revert = allItems().find((item) => item.textContent?.includes('기기 값으로 되돌리기'))!;
    expect(revert.disabled).toBe(false);
    revert.click();
    flushSync();
    expect(callbacks.onRevertToDevice).toHaveBeenCalledTimes(1);

    await openByClick();
    const danger = allItems().find((item) => item.textContent?.includes('공장 초기화'))!;
    expect(danger.disabled).toBe(false);
    danger.click();
    flushSync();
    expect(callbacks.onRequestFactoryReset).toHaveBeenCalledTimes(1);
    unmount(component);
  });

  it('hides the device revert item for the virtual device', async () => {
    const { component } = renderMenu({ readOnlyFallback: false, canRevertToDevice: true });
    await openByClick();
    expect(document.getElementById('device-menu')?.textContent).not.toContain('기기 값으로 되돌리기');
    const menu = document.getElementById('device-menu') as HTMLDivElement;
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    flushSync();
    unmount(component);
  });
});

describe('MoreMenu above-placement rule', () => {
  it('flips upward only when below space is insufficient and above space is larger', async () => {
    const originalOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 120 });
    try {
      const { component } = renderMenu();
      const anchor = document.querySelector('.ssu-device-menu-anchor') as HTMLDivElement;
      const menu = document.getElementById('device-menu') as HTMLDivElement;
      const setRect = (top: number, bottom: number) => {
        anchor.getBoundingClientRect = () =>
          ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON() {} }) as DOMRect;
      };
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 200 });

      // below = 80 (insufficient), above = 60 (not larger) -> stay below
      setRect(60, 120);
      const trigger = document.getElementById('device-menu-trigger') as HTMLButtonElement;
      trigger.click();
      flushSync();
      await settle();
      expect(menu.hidden).toBe(false);
      expect(menu.classList.contains('ssu-menu-above')).toBe(false);
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      flushSync();

      // below = 60 (insufficient), above = 140 (larger) -> flip upward
      setRect(140, 200);
      trigger.click();
      flushSync();
      await settle();
      expect(menu.classList.contains('ssu-menu-above')).toBe(true);
      unmount(component);
    } finally {
      if (originalOffsetHeight) {
        Object.defineProperty(HTMLElement.prototype, 'offsetHeight', originalOffsetHeight);
      } else {
        delete (HTMLElement.prototype as unknown as { offsetHeight?: number }).offsetHeight;
      }
    }
  });
});
