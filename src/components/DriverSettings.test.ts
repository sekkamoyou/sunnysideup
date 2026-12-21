// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../lib/i18n.js';
import { flushSync, mount, unmount } from 'svelte';
import { OP1_8K_V2_FW0111_FIXTURE, decodeConfigFrame } from 'libyolk';
import { cloneDraft, draftFromDecoded, type DriverDraft } from '../lib/driver-draft.js';
import type { SectionTab } from '../lib/sections.js';
import DriverSettings from './DriverSettings.svelte';

const originalMatchMedia = window.matchMedia;

function stubMatchMedia(matches: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({
      matches,
      media: '(max-width: 1360px), (max-height: 880px)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
}

beforeEach(() => {
  setLocale('ko');
  stubMatchMedia(false);
});

afterEach(() => {
  setLocale(null);
  document.body.innerHTML = '';
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: originalMatchMedia });
  vi.unstubAllGlobals();
});

type UpdateFn = (mutator: (draft: DriverDraft) => void) => void;

function baseConfig() {
  return decodeConfigFrame(OP1_8K_V2_FW0111_FIXTURE.configWebHid);
}

function applyLast(onUpdate: ReturnType<typeof vi.fn<UpdateFn>>, current: DriverDraft): DriverDraft {
  const calls = onUpdate.mock.calls;
  const mutator = calls[calls.length - 1]?.[0];
  if (!mutator) throw new Error('onUpdate was not called');
  const next = cloneDraft(current);
  mutator(next);
  return next;
}

function renderSettings(
  options: {
    draft?: DriverDraft | null;
    base?: ReturnType<typeof baseConfig> | null;
    activeTab?: SectionTab;
    selectedStage?: number;
    selectedSlot?: number;
    devicePollingHz?: number;
  } = {},
) {
  const base = options.base === undefined ? baseConfig() : options.base;
  const draft = options.draft === undefined ? (base ? draftFromDecoded(base) : null) : options.draft;
  const onUpdate = vi.fn<UpdateFn>();
  const onSelectStage = vi.fn();
  const component = mount(DriverSettings, {
    target: document.body,
    props: {
      draft,
      base,
      activeTab: options.activeTab ?? 'performance',
      selectedStage: options.selectedStage ?? 0,
      selectedSlot: options.selectedSlot ?? 0,
      devicePollingHz: options.devicePollingHz ?? base?.pollingHz ?? 0,
      onSelectStage,
      onUpdate,
    },
  });
  flushSync();
  return { component, draft, base, onUpdate, onSelectStage };
}

function inputByLabel(label: RegExp | string, root: ParentNode = document): HTMLInputElement {
  const element = root.querySelector<HTMLInputElement>(
    `input[aria-label="${typeof label === 'string' ? label : ''}"]`,
  );
  if (element && typeof label === 'string') return element;
  const all = [...root.querySelectorAll<HTMLInputElement>('input')].filter((input) => {
    const aria = input.getAttribute('aria-label') ?? '';
    const text = input.closest('label')?.textContent ?? '';
    return label instanceof RegExp ? label.test(aria) || label.test(text) : aria === label || text.includes(label);
  });
  if (!all[0]) throw new Error(`input not found: ${String(label)}`);
  return all[0];
}

function buttonByText(text: string | RegExp, root: ParentNode = document): HTMLButtonElement {
  const all = [...root.querySelectorAll<HTMLButtonElement>('button')].filter((button) => {
    const haystack = `${button.textContent ?? ''} ${button.getAttribute('aria-label') ?? ''}`;
    return typeof text === 'string' ? haystack.includes(text) : text.test(haystack);
  });
  if (!all[0]) throw new Error(`button not found: ${String(text)}`);
  return all[0];
}

describe('DriverSettings performance panel', () => {
  it('renders numbered CPI cards with 활성 슬롯, active/inactive badges and no 단계 wording', () => {
    const base = baseConfig();
    const { component, onSelectStage, onUpdate } = renderSettings();
    const panel = document.querySelector('.ssu-settings')!;
    expect(panel.textContent).not.toContain('단계');
    expect(panel.textContent).toContain('활성 슬롯');
    expect(panel.textContent).toContain('CPI');
    expect(panel.textContent).toContain('폴링레이트 · LED');
    const cards = [...panel.querySelectorAll<HTMLElement>('.ssu-stage-card')];
    expect(cards).toHaveLength(4);
    expect(cards[0]!.textContent).toContain('1번');
    expect(cards[1]!.textContent).toContain('2번');
    expect(cards[2]!.textContent).toContain('3번');
    expect(cards[3]!.textContent).toContain('4번');
    expect(cards[0]!.textContent).toContain('현재');
    expect(cards[1]!.textContent).toContain('비활성');
    expect(cards[0]!.textContent).toContain('1600');
    expect(cards[0]!.classList.contains('is-active')).toBe(true);
    expect(cards[1]!.classList.contains('is-unused')).toBe(true);
    // base fixture: 1 stage, active stage 0
    expect(base.cpiStageCount).toBe(1);

    const stageSelect = panel.querySelector<HTMLInputElement>('input[aria-label="3번 선택"]')!;
    stageSelect.click();
    flushSync();
    expect(onSelectStage).toHaveBeenCalledWith(2);

    const countThree = panel.querySelector<HTMLInputElement>('input[aria-label="활성 CPI 슬롯 3"]')!;
    countThree.click();
    flushSync();
    const afterCount = applyLast(onUpdate, draftFromDecoded(base));
    expect(afterCount.cpiStageCount).toBe(3);

    unmount(component);
  });

  it('checks every active slot up to the selected count and never toggles off', () => {
    const base = baseConfig();
    const draft = draftFromDecoded(base);
    draft.cpiStageCount = 3;
    draft.activeStageIndex = 0;
    const { component, onUpdate } = renderSettings({ draft, base });
    const countInput = (n: number) =>
      document.querySelector<HTMLInputElement>(`input[aria-label="활성 CPI 슬롯 ${n}"]`)!;

    expect([1, 2, 3, 4].map((n) => countInput(n).checked)).toEqual([true, true, true, false]);
    expect([1, 2, 3, 4].map((n) => countInput(n).type)).toEqual(['radio', 'radio', 'radio', 'radio']);
    expect([1, 2, 3, 4].map((n) => countInput(n).classList.contains('ny-radio'))).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(new Set([1, 2, 3, 4].map((n) => countInput(n).getAttribute('name'))).size).toBe(4);

    countInput(2).click();
    flushSync();
    expect(applyLast(onUpdate, draft).cpiStageCount).toBe(2);

    onUpdate.mockClear();
    countInput(3).click();
    flushSync();
    expect(applyLast(onUpdate, draft).cpiStageCount).toBe(3);
    expect(countInput(3).checked).toBe(true);
    unmount(component);

    const countTwo = draftFromDecoded(base);
    countTwo.cpiStageCount = 2;
    const twoView = renderSettings({ draft: countTwo, base });
    expect([1, 2, 3, 4].map((n) => countInput(n).checked)).toEqual([true, true, false, false]);
    unmount(twoView.component);

    const offView = renderSettings({ draft: null, base: null });
    for (let n = 1; n <= 4; n += 1) {
      expect(countInput(n).disabled).toBe(true);
      expect(countInput(n).checked).toBe(false);
    }
    unmount(offView.component);
  });

  it('selects or reduces active slots with Space/Enter even on an already checked radio', () => {
    const base = baseConfig();
    const draft = draftFromDecoded(base);
    draft.cpiStageCount = 4;
    const { component, onUpdate } = renderSettings({ draft, base });
    const countInput = (n: number) =>
      document.querySelector<HTMLInputElement>(`input[aria-label="활성 CPI 슬롯 ${n}"]`)!;

    expect([1, 2, 3, 4].map((n) => countInput(n).checked)).toEqual([true, true, true, true]);

    const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    countInput(3).dispatchEvent(space);
    flushSync();
    expect(space.defaultPrevented).toBe(true);
    expect(applyLast(onUpdate, draft).cpiStageCount).toBe(3);

    onUpdate.mockClear();
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    countInput(2).dispatchEvent(enter);
    flushSync();
    expect(enter.defaultPrevented).toBe(true);
    expect(applyLast(onUpdate, draft).cpiStageCount).toBe(2);
    unmount(component);
  });

  it('marks the CPI divider as outline-adjacent only when set-active precedes it', () => {
    const base = baseConfig();
    const activeAdjacent = draftFromDecoded(base);
    activeAdjacent.cpiStageCount = 3;
    activeAdjacent.activeStageIndex = 0;
    activeAdjacent.stages[0] = { xySplit: false, x: 800, y: 800 };
    const activeView = renderSettings({ draft: activeAdjacent, base, selectedStage: 2 });
    const outlineDivider = document.querySelector('.ssu-cpi-head .ssu-v-divider');
    expect(outlineDivider).not.toBeNull();
    expect(outlineDivider?.classList.contains('ssu-cpi-divider--outline')).toBe(true);
    expect(document.querySelector('.ssu-cpi-head .ssu-set-active-btn')).not.toBeNull();
    unmount(activeView.component);

    const revertOnly = draftFromDecoded(base);
    revertOnly.stages[0] = { xySplit: false, x: 800, y: 800 };
    const revertView = renderSettings({ draft: revertOnly, base, selectedStage: 0 });
    const textDivider = document.querySelector('.ssu-cpi-head .ssu-v-divider');
    expect(textDivider).not.toBeNull();
    expect(textDivider?.classList.contains('ssu-cpi-divider--outline')).toBe(false);
    expect(document.querySelector('.ssu-cpi-head .ssu-set-active-btn')).toBeNull();
    unmount(revertView.component);
  });

  it('updates quick values, text input, slider, and X/Y split controls', () => {
    const base = baseConfig();
    const draft = draftFromDecoded(base);
    const { component, onUpdate } = renderSettings({ draft, base });

    const quick = [...document.querySelectorAll<HTMLButtonElement>('.ssu-quick-chip')];
    expect(quick.map((button) => button.textContent?.trim())).toEqual(['400', '800', '1600', '3200', '6400']);
    const selectedQuick = quick.find((button) => button.getAttribute('aria-pressed') === 'true')!;
    expect(selectedQuick.textContent?.trim()).toBe('1600');
    quick.find((button) => button.textContent?.trim() === '800')!.click();
    flushSync();
    let next = applyLast(onUpdate, draft);
    expect(next.stages[0]).toMatchObject({ x: 800, y: 800 });

    const numberInput = document.querySelector<HTMLInputElement>('input[aria-label="1번 CPI"]')!;
    numberInput.value = '1200';
    numberInput.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.stages[0]!.x).toBe(1200);

    const slider = document.querySelector<HTMLInputElement>('input[type="range"][aria-label="1번 CPI 슬라이더"]')!;
    slider.value = '500';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.stages[0]!.x).toBeGreaterThan(1200);
    expect(next.stages[0]!.x).toBeLessThan(1560);

    const split = inputByLabel('X/Y 분리');
    split.click();
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.stages[0]!.xySplit).toBe(true);
    unmount(component);

    const splitDraft = draftFromDecoded(base);
    splitDraft.stages[0] = { xySplit: true, x: 1600, y: 1200 };
    const splitView = renderSettings({ draft: splitDraft, base });
    expect(document.querySelector('.ssu-quick__scope')?.textContent).toContain('X·Y 동시');
    expect(document.querySelector('input[aria-label="1번 X CPI 슬라이더"]')).not.toBeNull();
    expect(document.querySelector('input[aria-label="1번 Y CPI 슬라이더"]')).not.toBeNull();
    const yInput = document.querySelector<HTMLInputElement>('input[aria-label="1번 Y CPI"]')!;
    yInput.value = '800';
    yInput.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    const yNext = applyLast(splitView.onUpdate, splitDraft);
    expect(yNext.stages[0]).toMatchObject({ xySplit: true, x: 1600, y: 800 });
    const card = document.querySelector<HTMLElement>('.ssu-stage-card')!;
    expect(card.textContent).toContain('X');
    expect(card.textContent).toContain('1600');
    expect(card.textContent).toContain('Y');
    expect(card.textContent).toContain('1200');
    unmount(splitView.component);
  });

  it('switches the active stage only on request and reverts each section independently', () => {
    const base = baseConfig();
    const draft = draftFromDecoded(base);
    draft.cpiStageCount = 3;
    draft.stages[0] = { xySplit: false, x: 800, y: 800 };
    draft.pollingHz = 4000;
    draft.liftOffLedDisableOnLift = true;
    const { component, onUpdate } = renderSettings({ draft, base, selectedStage: 2 });
    const panel = document.querySelector('.ssu-settings')!;

    expect(panel.textContent).not.toContain('단계');
    const switchButton = buttonByText('3번으로 전환', panel);
    expect(switchButton.classList.contains('ny-button--outline')).toBe(true);
    switchButton.click();
    flushSync();
    let next = applyLast(onUpdate, draft);
    expect(next.activeStageIndex).toBe(2);

    const cpiCard = panel.querySelector<HTMLElement>('[aria-labelledby="cpi-panel-title"]')!;
    const pollingCard = panel.querySelector<HTMLElement>('[aria-labelledby="polling-panel-title"]')!;
    expect(cpiCard.querySelector('.ssu-pending-dot')).not.toBeNull();
    expect(pollingCard.querySelector('.ssu-pending-dot')).not.toBeNull();

    buttonByText('되돌리기', cpiCard).click();
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.cpiStageCount).toBe(1);
    expect(next.activeStageIndex).toBe(0);
    expect(next.stages[0]).toMatchObject({ x: 1600, y: 1600 });
    expect(next.pollingHz).toBe(4000);

    buttonByText('되돌리기', pollingCard).click();
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.pollingHz).toBe(8000);
    expect(next.liftOffLedDisableOnLift).toBe(false);
    unmount(component);

    const clean = renderSettings({ draft: draftFromDecoded(base), base, selectedStage: 0 });
    expect(document.querySelectorAll('.ssu-revert-btn')).toHaveLength(0);
    expect(document.body.textContent).not.toContain('번으로 전환');
    unmount(clean.component);
  });

  it('updates polling and LED controls and disables polling in Glass Mode', () => {
    const base = baseConfig();
    const draft = draftFromDecoded(base);
    const { component, onUpdate } = renderSettings({ draft, base });
    const rate4000 = document.querySelector<HTMLInputElement>('input[name="polling-rate"][value="4000"]')!;
    rate4000.click();
    flushSync();
    let next = applyLast(onUpdate, draft);
    expect(next.pollingHz).toBe(4000);

    const led = inputByLabel('리프트오프 시 LED 끄기');
    led.click();
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.liftOffLedDisableOnLift).toBe(true);
    unmount(component);

    const glassDraft = draftFromDecoded(base);
    glassDraft.glassMode = true;
    const glassView = renderSettings({ draft: glassDraft, base });
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name="polling-rate"]')) {
      expect(input.disabled).toBe(true);
    }
    expect(glassView.component).toBeTruthy();
    expect(document.body.textContent).toContain('Glass Mode');
    expect(document.body.textContent).not.toContain('단계');
    unmount(glassView.component);

    // Turning Glass Mode on locks polling to the value actually read from the device, not the local baseline.
    const edited = draftFromDecoded(base);
    edited.pollingHz = 4000;
    const editedView = renderSettings({
      draft: edited,
      base: { ...base, pollingHz: 4000 },
      activeTab: 'sensor',
      devicePollingHz: 8000,
    });
    inputByLabel('Glass Mode', document).click();
    flushSync();
    const glassNext = applyLast(editedView.onUpdate, edited);
    expect(glassNext.glassMode).toBe(true);
    expect(glassNext.pollingHz).toBe(8000);
    unmount(editedView.component);
  });

  it('renders disabled placeholder settings when disconnected', () => {
    const { component } = renderSettings({ draft: null, base: null });
    const panel = document.querySelector('.ssu-settings')!;
    expect(panel.textContent).toContain('CPI');
    expect(panel.textContent).toContain('활성 슬롯');
    expect(panel.textContent).not.toContain('단계');
    expect(panel.textContent).toContain('—');
    const controls = [...panel.querySelectorAll<HTMLInputElement | HTMLButtonElement>('button, input, select')];
    expect(controls.length).toBeGreaterThan(8);
    for (const control of controls) {
      expect(control.disabled).toBe(true);
    }
    unmount(component);
  });
});

describe('DriverSettings buttons panel', () => {
  it('shows inline mapping tabs, switch modes and multiclick steppers wired to the draft', () => {
    const base = baseConfig();
    const draft = draftFromDecoded(base);
    const { component, onUpdate } = renderSettings({
      draft,
      base,
      activeTab: 'buttons',
      selectedSlot: 4,
    });
    const panel = document.querySelector('.ssu-settings')!;
    expect(panel.textContent).not.toContain('단계');
    expect(document.querySelector('#mapping-card-title')?.textContent).toContain('측면 뒤');
    const tabs = [...panel.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(['마우스', '스크롤', '키보드', 'CPI', '미디어', '끄기']);
    expect(panel.textContent).toContain('스위치 · 클릭');
    expect(panel.textContent).toContain('메인 스위치');
    expect(panel.textContent).toContain('보조 버튼 멀티클릭');
    expect(panel.textContent).toContain('Slamclick Filter');
    expect(panel.textContent).toContain('Motion Jitter');
    expect(panel.querySelector('dialog')).toBeNull();

    const gxSafe = [...panel.querySelectorAll<HTMLInputElement>('input[name="spdt-mode-0"]')].find(
      (input) => input.closest('label')?.textContent?.includes('GX Safe'),
    )!;
    gxSafe.click();
    flushSync();
    let next = applyLast(onUpdate, draft);
    expect(next.buttons[0]!.spdtMode).toBe('gx-safe');

    buttonByText('휠 누름 멀티클릭 늘리기', panel).click();
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.buttons.find((button) => button.slot === 2)!.multiclick).toBe(9);

    const slamclick = inputByLabel('Slamclick Filter', panel);
    slamclick.click();
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.slamclick).toBe(false);
    unmount(component);

    // SPDT off exposes that main button in the multiclick column.
    const offDraft = draftFromDecoded(base);
    offDraft.buttons[0] = { ...offDraft.buttons[0]!, spdtMode: 'off' };
    const offView = renderSettings({ draft: offDraft, base, activeTab: 'buttons', selectedSlot: 0 });
    expect(document.querySelector<HTMLInputElement>('input[aria-label="왼쪽 멀티클릭"]')).not.toBeNull();
    unmount(offView.component);
  });

  it('applies inline mapping edits and reverts only the selected slot mapping', () => {
    const base = baseConfig();
    const draft = draftFromDecoded(base);
    draft.buttons[4] = {
      ...draft.buttons[4]!,
      action: { type: 'keyboard', keyCode: 0x06, modifiers: { ctrl: true } },
    };
    const { component, onUpdate } = renderSettings({
      draft,
      base,
      activeTab: 'buttons',
      selectedSlot: 4,
    });
    const card = document.querySelector<HTMLElement>('.ssu-mapping-card')!;
    expect(card.querySelector('.ssu-pending-dot')).not.toBeNull();
    expect(card.querySelector('#mapping-card-title')?.textContent).toContain('측면 뒤');

    const scrollTab = [...card.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (tab) => tab.textContent?.trim() === '스크롤',
    )!;
    scrollTab.click();
    flushSync();
    const scrollUp = [...card.querySelectorAll<HTMLElement>('label')].find((label) =>
      label.textContent?.trim() === '스크롤 위',
    )!;
    scrollUp.querySelector<HTMLInputElement>('input')!.click();
    flushSync();
    const next = applyLast(onUpdate, draft);
    expect(next.buttons.find((button) => button.slot === 4)!.action).toEqual({ type: 'scroll', direction: 'up' });
    expect(next.buttons.find((button) => button.slot === 0)!.action).toEqual({ type: 'mouse', button: 'left' });

    buttonByText('되돌리기', card).click();
    flushSync();
    const reverted = applyLast(onUpdate, draft);
    expect(reverted.buttons.find((button) => button.slot === 4)!.action).toEqual({ type: 'mouse', button: 'back' });
    unmount(component);

    const slotOne = renderSettings({ draft: draftFromDecoded(base), base, activeTab: 'buttons', selectedSlot: 1 });
    expect(document.querySelector('#mapping-card-title')?.textContent).toContain('오른쪽 메인');
    unmount(slotOne.component);
  });
});

describe('DriverSettings sensor panel', () => {
  it('renders LOD, angle, Glass Mode and tracking controls without 단계 wording', () => {
    const base = baseConfig();
    const draft = draftFromDecoded(base);
    const { component, onUpdate } = renderSettings({ draft, base, activeTab: 'sensor' });
    const panel = document.querySelector('.ssu-settings')!;
    expect(panel.textContent).not.toContain('단계');
    expect(panel.textContent).toContain('리프트오프 거리 (LOD)');
    expect(panel.textContent).toContain('센서 각도 보정');
    expect(panel.textContent).toContain('트래킹 보정');
    expect(panel.textContent).toContain('Glass Mode');
    expect(panel.textContent).toContain('Motion Sync');
    expect(panel.textContent).toContain('Angle Snapping');
    expect(panel.textContent).toContain('최대 센서 FPS 유지');
    expect(panel.textContent).toContain('Ripple Control');
    expect(panel.textContent).toContain('CPI Downshift');

    // Glass Mode OFF uses a select with all 11 LOD values to keep the sensor workspace one screen tall.
    const lodSelect = panel.querySelector<HTMLSelectElement>('select[aria-label="리프트오프 거리 (LOD)"]')!;
    expect(lodSelect.options).toHaveLength(11);
    expect(lodSelect.value).toBe('3');
    lodSelect.value = '0';
    lodSelect.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    let next = applyLast(onUpdate, draft);
    expect(next.lodIndex).toBe(0);

    const glass = inputByLabel('Glass Mode', panel);
    glass.click();
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.glassMode).toBe(true);
    expect(next.lodIndex).toBe(0);
    unmount(component);

    // Glass Mode ON shows two radio options (1.0 mm / 2.0 mm).
    const glassDraft = draftFromDecoded(base);
    glassDraft.glassMode = true;
    glassDraft.lodIndex = 1;
    const glassView = renderSettings({ draft: glassDraft, base, activeTab: 'sensor' });
    const lodRadios = [...document.querySelectorAll<HTMLInputElement>('input[name="desktop-lod"]')];
    expect(lodRadios).toHaveLength(2);
    expect(lodRadios.map((input) => input.closest('label')?.textContent?.trim())).toEqual(['1.0 mm', '2.0 mm']);
    expect(lodRadios[1]!.checked).toBe(true);
    lodRadios[0]!.click();
    flushSync();
    next = applyLast(glassView.onUpdate, glassDraft);
    expect(next.lodIndex).toBe(0);
    // Turning Glass Mode off maps the glass LOD back to a normal range value.
    const glassToggle = inputByLabel('Glass Mode', document);
    glassToggle.click();
    flushSync();
    next = applyLast(glassView.onUpdate, glassDraft);
    expect(next.glassMode).toBe(false);
    expect(next.lodIndex).toBe(3);
    unmount(glassView.component);
  });

  it('updates sensor angle, tracking toggles, ripple control and CPI downshift', () => {
    const base = baseConfig();
    const draft = draftFromDecoded(base);
    const { component, onUpdate } = renderSettings({ draft, base, activeTab: 'sensor' });
    const angleInput = document.querySelector<HTMLInputElement>('input[aria-label="센서 각도 보정"]')!;
    expect(angleInput.value).toBe('0°');
    angleInput.value = '15';
    angleInput.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    let next = applyLast(onUpdate, draft);
    expect(next.angleTuning).toBe(15);

    const range = document.querySelector<HTMLInputElement>('input[aria-label="센서 각도 보정 슬라이더"]')!;
    range.value = '-20';
    range.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.angleTuning).toBe(-20);

    buttonByText('센서 각도 보정 늘리기', document).click();
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.angleTuning).toBe(1);
    buttonByText('센서 각도 보정 줄이기', document).click();
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.angleTuning).toBe(-1);

    inputByLabel('Motion Sync').click();
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.motionSync).toBe(true);

    inputByLabel('Angle Snapping').click();
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.angleSnapping).toBe(true);

    inputByLabel('최대 센서 FPS 유지').click();
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.forceMaxSensorFps).toBe(false);

    const rippleOn = [...document.querySelectorAll<HTMLElement>('label')].find(
      (label) => label.textContent?.trim() === '켜기',
    )!;
    rippleOn.querySelector<HTMLInputElement>('input')!.click();
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.smoothingBits).toBe(1);
    // Fallback raw 3 is preserved as a conditional option.
    expect(document.querySelectorAll('input[name="ripple-control"]')).toHaveLength(3);

    const downshift = document.querySelector<HTMLSelectElement>('#downshift-select')!;
    downshift.value = '1';
    downshift.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    next = applyLast(onUpdate, draft);
    expect(next.cpiDownshiftBits).toBe(1);
    unmount(component);

    const rawThree = draftFromDecoded(base);
    rawThree.smoothingBits = 3;
    const rawView = renderSettings({ draft: rawThree, base, activeTab: 'sensor' });
    expect(document.querySelectorAll('input[name="ripple-control"]')).toHaveLength(4);
    unmount(rawView.component);
  });

  it('renders the compact sensor layout with merged LOD/angle card when compact', () => {
    const base = baseConfig();
    const draft = draftFromDecoded(base);
    stubMatchMedia(true);
    const { component } = renderSettings({ draft, base, activeTab: 'sensor' });
    flushSync();
    expect(document.body.textContent).toContain('리프트오프 · 각도');
    expect(document.body.textContent).not.toContain('단계');
    expect(document.querySelectorAll('.ssu-card--compact-sensor')).toHaveLength(2);
    expect(document.querySelector('select[aria-label="리프트오프 거리 (LOD)"]')).not.toBeNull();
    expect(document.querySelector('input[aria-label="센서 각도 보정"]')).not.toBeNull();
    unmount(component);
  });
});
