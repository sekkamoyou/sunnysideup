// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import MoreMenu from './MoreMenu.svelte';

afterEach(() => {
  document.body.innerHTML = '';
});

interface MenuTestProps {
  connected: boolean;
  busy: boolean;
  webHidSupported: boolean;
  canRefresh: boolean;
  canDisconnect: boolean;
  factoryResetEnabled: boolean;
  solid: boolean;
}

function renderMenu(overrides: Partial<MenuTestProps> = {}) {
  const callbacks = {
    onConnectReal: vi.fn(),
    onStartVirtual: vi.fn(),
    onRefresh: vi.fn(),
    onDisconnect: vi.fn(),
    onOpenProfiles: vi.fn(),
    onOpenDiagnostics: vi.fn(),
    onToggleSolid: vi.fn(),
    onRequestFactoryReset: vi.fn(),
  };
  const component = mount(MoreMenu, {
    target: document.body,
    props: {
      connected: true,
      busy: false,
      webHidSupported: true,
      canRefresh: true,
      canDisconnect: true,
      factoryResetEnabled: false,
      solid: false,
      ...callbacks,
      ...overrides,
    },
  });
  flushSync();
  return { component, callbacks };
}

const ITEM_SELECTOR =
  '#more-menu [role="menuitem"]:not(:disabled), #more-menu [role="menuitemcheckbox"]:not(:disabled)';

function enabledItems(): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>(ITEM_SELECTOR)];
}

function allItems(): HTMLButtonElement[] {
  return [
    ...document.querySelectorAll<HTMLButtonElement>(
      '#more-menu [role="menuitem"], #more-menu [role="menuitemcheckbox"]',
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
  const trigger = document.getElementById('more-menu-trigger') as HTMLButtonElement;
  trigger.click();
  flushSync();
  await settle();
  return trigger;
}

describe('MoreMenu keyboard and focus behavior', () => {
  it('opens on click with hidden contract and skips disabled items', async () => {
    const { component } = renderMenu();
    const menu = document.getElementById('more-menu') as HTMLDivElement;
    expect(menu.hidden).toBe(true);
    expect(menu.hasAttribute('popover')).toBe(false);
    expect(menu.classList.contains('ny-material--veil')).toBe(true);
    await openByClick();
    expect(menu.hidden).toBe(false);
    const items = enabledItems();
    expect(items.length).toBeGreaterThan(5);
    expect(document.activeElement).toBe(items[0]);
    const danger = allItems().find((item) => item.textContent?.includes('공장 초기화'))!;
    expect(danger.disabled).toBe(true);
    unmount(component);
  });

  it('supports ArrowUp/Down wrapping, Home/End, first-letter search, and skips disabled rows', async () => {
    const { component } = renderMenu();
    await openByClick();
    const menu = document.getElementById('more-menu') as HTMLDivElement;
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
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: '프', bubbles: true }));
    expect(document.activeElement?.textContent).toContain('프로필');
    unmount(component);
  });

  it('closes with Escape and restores trigger focus, closes on Tab, outside pointer, and outside focus', async () => {
    const { component, callbacks } = renderMenu();
    const trigger = document.getElementById('more-menu-trigger') as HTMLButtonElement;
    const menu = document.getElementById('more-menu') as HTMLDivElement;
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
    const profiles = items.find((item) => item.textContent?.includes('프로필'))!;
    profiles.click();
    flushSync();
    expect(callbacks.onOpenProfiles).toHaveBeenCalledTimes(1);
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    unmount(component);
  });

  it('marks the solid surface item and enables factory reset only when allowed', async () => {
    const { component, callbacks } = renderMenu({ solid: true, factoryResetEnabled: true });
    await openByClick();
    const items = allItems();
    const solidItem = items.find((item) => item.textContent?.includes('불투명 표면'))!;
    expect(solidItem.getAttribute('role')).toBe('menuitemcheckbox');
    expect(solidItem.getAttribute('aria-checked')).toBe('true');
    expect(solidItem.querySelector('svg')).not.toBeNull();
    expect(enabledItems()).toContain(solidItem);
    solidItem.click();
    flushSync();
    expect(callbacks.onToggleSolid).toHaveBeenCalledTimes(1);
    const danger = items.find((item) => item.textContent?.includes('공장 초기화'))!;
    expect(danger.disabled).toBe(false);
    unmount(component);
  });
});


describe('MoreMenu above-placement rule', () => {
  it('flips upward only when below space is insufficient and above space is larger', async () => {
    const originalOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 120 });
    try {
      const { component } = renderMenu();
      const anchor = document.querySelector('.ny-menu-anchor') as HTMLDivElement;
      const menu = document.getElementById('more-menu') as HTMLDivElement;
      const setRect = (top: number, bottom: number) => {
        anchor.getBoundingClientRect = () =>
          ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON() {} }) as DOMRect;
      };
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 200 });

      // below = 80 (insufficient), above = 60 (not larger) -> stay below
      setRect(60, 120);
      const trigger = document.getElementById('more-menu-trigger') as HTMLButtonElement;
      trigger.click();
      flushSync();
      await settle();
      expect(menu.hidden).toBe(false);
      expect(menu.classList.contains('ssu-menu-above')).toBe(false);
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      flushSync();

      // below = 60 (insufficient), above = 140 (larger) -> flip upward
      setRect(140, 140 + 120 - 60);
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
