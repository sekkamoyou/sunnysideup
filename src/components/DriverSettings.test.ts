// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { OP1_8K_V2_FW0111_FIXTURE, decodeConfigFrame } from 'libyolk';
import { draftFromDecoded } from '../lib/driver-draft.js';
import DriverSettings from './DriverSettings.svelte';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('DriverSettings copy & inactive rows', () => {
  it('uses the polished copy, marks inactive CPI rows, and keeps aria-labelledby on ny-section', () => {
    const base = decodeConfigFrame(OP1_8K_V2_FW0111_FIXTURE.configWebHid);
    const draft = draftFromDecoded(base);
    const onUpdate = vi.fn();
    const component = mount(DriverSettings, {
      target: document.body,
      props: { draft, base, readOnlyPreview: false, onUpdate },
    });
    flushSync();
    const activePanel = document.getElementById('driver-panel-performance')!;
    const rows = [...activePanel.querySelectorAll<HTMLLIElement>('.ssu-cpi-row')];
    expect(rows).toHaveLength(4);
    // Golden fixture has 1 active stage -> rows 1..3 are inactive.
    expect(rows[0]!.classList.contains('ssu-cpi-row--inactive')).toBe(false);
    expect(rows[1]!.classList.contains('ssu-cpi-row--inactive')).toBe(true);
    expect(rows[2]!.classList.contains('ssu-cpi-row--inactive')).toBe(true);
    expect(rows[3]!.classList.contains('ssu-cpi-row--inactive')).toBe(true);

    const sections = [...activePanel.querySelectorAll<HTMLElement>('.ny-sections > .ny-section')];
    expect(sections.length).toBeGreaterThanOrEqual(2);
    for (const section of sections) {
      expect(section.getAttribute('aria-labelledby')).toBeTruthy();
      expect(section.querySelector('.ny-panel')?.hasAttribute('aria-labelledby')).toBe(false);
    }

    expect(activePanel.textContent).toContain(
      '마우스가 PC에 위치를 보고하는 주기를 선택해요. 글래스 모드에서는 폴링레이트가 고정돼요.',
    );

    // Switch to sensor tab and verify glass mode copy.
    const sensorTab = document.getElementById('driver-tab-sensor') as HTMLButtonElement;
    sensorTab.click();
    flushSync();
    const sensorPanel = document.getElementById('driver-panel-sensor')!;
    expect(sensorPanel.textContent).toContain(
      '유리 패드처럼 반사되는 표면에서도 안정적으로 추적해요.',
    );
    unmount(component);
  });
});
