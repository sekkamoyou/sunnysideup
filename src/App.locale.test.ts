// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import App from './App.svelte';
import { setLocale } from './lib/i18n.js';

let component: ReturnType<typeof mount> | null = null;
let description: HTMLMetaElement | null = null;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/');
  document.body.innerHTML = '';
  description = document.createElement('meta');
  description.name = 'description';
  description.content = 'stale';
  document.head.append(description);
});

afterEach(() => {
  if (component) unmount(component);
  component = null;
  description?.remove();
  description = null;
  setLocale(null);
  window.history.replaceState({}, '', '/');
  document.body.innerHTML = '';
});

function mountApp(): void {
  component = mount(App, { target: document.body });
  flushSync();
}

describe('document locale and English UI', () => {
  it('renders English document metadata, tabs, and controls', () => {
    setLocale('en');
    mountApp();

    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe('SunnySideUp');
    expect(document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toBe(
      'SunnySideUp',
    );

    const tabs = [...document.querySelectorAll<HTMLButtonElement>('.ssu-top-tabs [role="tab"]')];
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
      'Performance',
      'Buttons',
      'Sensor',
    ]);
    expect(document.querySelector('.ssu-stage')?.getAttribute('aria-label')).toBe(
      'Connect OP1 8K v2',
    );
    expect(document.body.textContent).toContain('Connect device');
    expect(document.body.textContent).not.toMatch(/[가-힣]/);
  });

  it('renders Korean document metadata and UI when Korean is active', () => {
    setLocale('ko');
    mountApp();

    expect(document.documentElement.lang).toBe('ko');
    expect(document.title).toBe('SunnySideUp');
    expect(document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toBe(
      'SunnySideUp',
    );
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('.ssu-top-tabs [role="tab"]')];
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
      '성능',
      '버튼',
      '센서',
    ]);
    expect(document.body.textContent).toContain('디바이스 연결하기');
  });

  it('detects Korean from the browser language on mount when no override is set', () => {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'language');
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'ko-KR' });
    try {
      setLocale(null);
      mountApp();
      expect(document.documentElement.lang).toBe('ko');
      expect(document.title).toBe('SunnySideUp');
    } finally {
      if (previous) Object.defineProperty(navigator, 'language', previous);
      else delete (navigator as unknown as { language?: string }).language;
    }
  });

  it('falls back to English from the browser language on mount for non-Korean locales', () => {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'language');
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'fr-FR' });
    try {
      setLocale(null);
      mountApp();
      expect(document.documentElement.lang).toBe('en');
      expect(document.title).toBe('SunnySideUp');
    } finally {
      if (previous) Object.defineProperty(navigator, 'language', previous);
      else delete (navigator as unknown as { language?: string }).language;
    }
  });
});
