// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { setLocale } from '../lib/i18n.js';
import { flushSync, mount, unmount } from 'svelte';
import { OP1_8K_V2_FW0111_FIXTURE, decodeConfigFrame, type DecodedConfig, type LiveState } from 'libyolk';
import { draftFromDecoded, type DriverDraft } from '../lib/driver-draft.js';
import {
  MOUSE_LED_COLORS,
  SENSOR_AXIS_CENTER,
  SENSOR_MOUSE_VECTORS,
  sensorArcPath,
  type DesignVectorShape,
} from '../lib/design-vectors.js';
import type { SectionTab } from '../lib/sections.js';
import MouseStage from './MouseStage.svelte';

afterEach(() => {
  setLocale(null);
  document.body.innerHTML = '';
});

interface StageProps {
  connected: boolean;
  activeTab: SectionTab;
  draft: DriverDraft | null;
  base: DecodedConfig | null;
  selectedSlot: number;
  leftHanded: boolean;
  phase: 'idle' | 'requesting' | 'connecting' | 'ready' | 'error' | 'disconnected';
  webHidSupported: boolean;
  busy: boolean;
  stale?: boolean;
  liveState?: LiveState | null;
}

function renderStage(overrides: Partial<StageProps> = {}) {
  const base = decodeConfigFrame(OP1_8K_V2_FW0111_FIXTURE.configWebHid);
  const draft = draftFromDecoded(base);
  const callbacks = {
    onConnectReal: vi.fn(),
    onSelectSlot: vi.fn(),
    onToggleLeftHanded: vi.fn(),
  };
  const component = mount(MouseStage, {
    target: document.body,
    props: {
      connected: true,
      activeTab: 'performance',
      draft,
      base,
      selectedSlot: 0,
      leftHanded: false,
      phase: 'ready',
      webHidSupported: true,
      busy: false,
      ...callbacks,
      ...overrides,
    },
  });
  flushSync();
  return { component, base, draft, callbacks };
}

beforeEach(() => {
  setLocale('ko');
});

describe('MouseStage', () => {
  it('shows readback and top-view LED from the read device state, not the draft', () => {
    const base = decodeConfigFrame(OP1_8K_V2_FW0111_FIXTURE.configWebHid);
    const draft = draftFromDecoded(base);
    // Draft changes must not alter the read-only "현재" readback or LED.
    draft.cpiStageCount = 3;
    draft.activeStageIndex = 1;
    draft.stages[1] = { xySplit: false, x: 800, y: 800 };
    const { component } = renderStage({ base, draft });
    expect(document.querySelector('.ssu-readback__value')?.textContent).toBe('1600 CPI · 8000 Hz');
    expect(document.querySelector('.ssu-readback .ny-visually-hidden')?.textContent).toBe('현재 슬롯 1');
    const svg = document.querySelector('[data-illustration="connected"]')!;
    expect(svg.getAttribute('data-led-color')).toBe(MOUSE_LED_COLORS[0]);
    const underglow = svg.querySelector('[data-vector="op1/led-underglow"]');
    expect(underglow?.getAttribute('fill')).toBe(MOUSE_LED_COLORS[0]);
    expect(underglow?.getAttribute('style')).toContain('blur(12px)');
    expect(svg.querySelector('[data-vector="op1/led-ambient"]')).toBeNull();
    expect(svg.querySelector('[data-vector="stage/spot"]')).toBeNull();
    unmount(component);
    document.body.innerHTML = '';

    const stagedBase: DecodedConfig = {
      ...base,
      cpiStageCount: 3,
      activeStageIndex: 2,
      cpiStages: base.cpiStages.map((stage, index) =>
        index === 2 ? { ...stage, x: 1600, y: 1600, xySplit: false } : stage,
      ),
    };
    const stage3View = renderStage({ base: stagedBase, draft: draftFromDecoded(stagedBase) });
    expect(document.querySelector('.ssu-readback__value')?.textContent).toBe('1600 CPI · 8000 Hz');
    expect(document.querySelector('.ssu-readback .ny-visually-hidden')?.textContent).toBe('현재 슬롯 3');
    expect(document.querySelector('[data-led-color]')?.getAttribute('data-led-color')).toBe(
      MOUSE_LED_COLORS[2],
    );
    unmount(stage3View.component);
    document.body.innerHTML = '';

    const splitBase: DecodedConfig = {
      ...stagedBase,
      activeStageIndex: 1,
      cpiStages: stagedBase.cpiStages.map((stage, index) =>
        index === 1 ? { ...stage, x: 1600, y: 1200, xySplit: true } : stage,
      ),
    };
    const splitView = renderStage({ base: splitBase, draft: draftFromDecoded(splitBase) });
    expect(document.querySelector('.ssu-readback__value')?.textContent).toBe(
      '1600 × 1200 CPI · 8000 Hz',
    );
    expect(document.querySelector('.ssu-readback .ny-visually-hidden')?.textContent).toBe('현재 슬롯 2');
    expect(document.querySelector('[data-led-color]')?.getAttribute('data-led-color')).toBe(
      MOUSE_LED_COLORS[1],
    );
    unmount(splitView.component);
  });

  it('renders the cable-less idle outline and a single real-device connect button', () => {
    const { component, callbacks } = renderStage({
      connected: false,
      draft: null,
      base: null,
      phase: 'idle',
    });
    expect(document.querySelector('[data-illustration="outline"]')).not.toBeNull();
    expect(document.querySelector('[data-vector="op1/cable"]')).toBeNull();
    expect(document.querySelector('[data-vector="op1/strain"]')).toBeNull();
    expect(document.querySelector('[data-vector="op1/led-underglow"]')).toBeNull();
    expect(document.querySelector('[data-illustration="connected"]')).toBeNull();
    const connect = [...document.querySelectorAll<HTMLButtonElement>('.ssu-stage button')].find(
      (button) => button.textContent?.includes('디바이스 연결하기'),
    )!;
    expect(connect.classList.contains('ny-button')).toBe(true);
    expect(connect.disabled).toBe(false);
    connect.click();
    expect(callbacks.onConnectReal).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('.ssu-callouts')).toHaveLength(0);
    unmount(component);

    const unsupported = renderStage({
      connected: false,
      draft: null,
      base: null,
      phase: 'idle',
      webHidSupported: false,
    });
    expect(document.querySelector<HTMLButtonElement>('.ssu-connect-button')!.disabled).toBe(true);
    unmount(unsupported.component);
  });

  it('renders seven linked callouts, lock/dirty indicators, and left-handed toggle', () => {
    const base = decodeConfigFrame(OP1_8K_V2_FW0111_FIXTURE.configWebHid);
    const draft = draftFromDecoded(base);
    draft.buttons[4] = { ...draft.buttons[4]!, action: { type: 'keyboard', keyCode: 0x06, modifiers: { ctrl: true } } };
    const { component, callbacks } = renderStage({
      base,
      draft,
      activeTab: 'buttons',
      selectedSlot: 4,
    });
    const callouts = [...document.querySelectorAll<HTMLButtonElement>('.ssu-callouts button')];
    expect(callouts).toHaveLength(7);
    expect(callouts.map((button) => button.dataset['slot'])).toEqual(['0', '1', '3', '4', '6', '2', '7']);
    expect(document.querySelector('.ssu-callout[data-slot="0"]')?.textContent).toContain('왼쪽 메인');
    expect(document.querySelector('.ssu-callout[data-slot="0"]')?.textContent).toContain('좌클릭');
    expect(document.querySelector('.ssu-callout[data-slot="0"] .ssu-callout__lock')).not.toBeNull();
    expect(document.querySelector('.ssu-callout[data-slot="4"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('.ssu-callout[data-slot="4"]')?.textContent).toContain('Ctrl + C');
    expect(document.querySelector('.ssu-callout[data-slot="4"] .ssu-pending-dot')).not.toBeNull();
    expect(document.querySelector('.ssu-callout[data-slot="6"]')?.textContent).toContain('스크롤 위');
    expect(document.querySelector('.ssu-readback__value')?.textContent).toBe('1600 CPI · 8000 Hz');
    expect(document.querySelector('.ssu-left-handed')).not.toBeNull();
    expect(document.querySelector('[data-illustration="connected"]')).not.toBeNull();

    const slotOne = document.querySelector<HTMLButtonElement>('.ssu-callout[data-slot="1"]')!;
    slotOne.click();
    expect(callbacks.onSelectSlot).toHaveBeenCalledWith(1);

    const leftHanded = document.querySelector<HTMLInputElement>('.ssu-left-handed input')!;
    leftHanded.click();
    flushSync();
    expect(callbacks.onToggleLeftHanded).toHaveBeenCalledWith(true);
    unmount(component);
  });

  it('aligns the two main callouts and pins symmetrically and stacks wheel callouts below', () => {
    const base = decodeConfigFrame(OP1_8K_V2_FW0111_FIXTURE.configWebHid);
    renderStage({ base, activeTab: 'buttons' });
    const leader = (svgSelector: string, slot: number) => {
      const svg = document.querySelector(svgSelector)!;
      const group = svg.querySelector(`[data-leader-slot="${slot}"]`)!;
      return {
        d: group.querySelector('path')!.getAttribute('d'),
        cx: Number(group.querySelector('circle')!.getAttribute('cx')),
        cy: Number(group.querySelector('circle')!.getAttribute('cy')),
      };
    };

    const desktop = '.ssu-stage__leaders--desktop';
    const desktopLeft = leader(desktop, 0);
    const desktopRight = leader(desktop, 1);
    expect(desktopLeft.d).toBe('M -33 37 L 51 37');
    expect(desktopRight.d).toBe('M 239 37 L 155 37');
    expect(desktopLeft.cy).toBe(desktopRight.cy);
    expect(desktopLeft.cx).toBe(51);
    expect(desktopRight.cx).toBe(155);
    expect(desktopLeft.cx + desktopRight.cx).toBe(206);
    expect(leader(desktop, 6).cy).toBe(52);
    expect(leader(desktop, 2).cy).toBe(72);
    expect(leader(desktop, 7).cy).toBe(91);
    expect(leader(desktop, 6).d).toBe('M 239 97 L 231 97 L 209.88 52 L 103 52');
    expect(leader(desktop, 3).d).toBe('M -33 157 L -25 157 L -8 152 L 10 152');
    expect(leader(desktop, 4).d).toBe('M -33 217 L -25 217 L -8 214 L 10 214');
    expect(leader(desktop, 2).d).toBe('M 239 157 L 231 157 L 209.88 72 L 103 72');
    expect(leader(desktop, 7).d).toBe('M 239 217 L 231 217 L 209.88 91 L 103 91');

    const compact = '.ssu-stage__leaders--compact';
    const compactLeft = leader(compact, 0);
    const compactRight = leader(compact, 1);
    expect(compactLeft.d).toBe('M -30 31 L 42.8 31');
    expect(compactRight.d).toBe('M 203 31 L 130.2 31');
    expect(compactLeft.cy).toBe(compactRight.cy);
    expect(compactLeft.cx + compactRight.cx).toBe(173);
    expect(leader(compact, 6).cy).toBe(44.36);
    expect(leader(compact, 6).d).toBe('M 203 85 L 195 85 L 176.94 44.36 L 86.36 44.36');
    expect(leader(compact, 3).d).toBe('M -30 139 L -22 139 L -10.36 127.36 L 7.36 127.36');
    expect(leader(compact, 4).d).toBe('M -30 193 L -22 193 L -10.36 179.36 L 7.36 179.36');
  });

  it('uses valid liveState active slot and polling only while the mirror is stale', () => {
    const base = decodeConfigFrame(OP1_8K_V2_FW0111_FIXTURE.configWebHid);
    const draft = draftFromDecoded(base);
    const liveState: LiveState = {
      activeStageIndex: 1,
      cpiStageCount: 4,
      pollingHz: 4000,
      cpiX: 800,
      cpiY: 800,
      revision: 1,
      lastEventSeq: 1,
    };
    const staleView = renderStage({ base, draft, stale: true, liveState });
    expect(document.querySelector('.ssu-readback__value')?.textContent).toBe('800 CPI · 4000 Hz');
    expect(document.querySelector('.ssu-readback .ny-visually-hidden')?.textContent).toBe('현재 슬롯 2');
    expect(
      document.querySelector<HTMLElement>('.ssu-readback__dot')?.style.backgroundColor,
    ).toBe('rgb(22, 163, 74)');
    unmount(staleView.component);
    document.body.innerHTML = '';

    const freshView = renderStage({ base, draft, stale: false, liveState });
    expect(document.querySelector('.ssu-readback__value')?.textContent).toBe('1600 CPI · 8000 Hz');
    expect(document.querySelector('.ssu-readback .ny-visually-hidden')?.textContent).toBe('현재 슬롯 1');
    unmount(freshView.component);
    document.body.innerHTML = '';

    const pollingOnly = renderStage({
      base,
      draft,
      stale: true,
      liveState: { ...liveState, activeStageIndex: null },
    });
    expect(document.querySelector('.ssu-readback__value')?.textContent).toBe('1600 CPI · 4000 Hz');
    expect(document.querySelector('.ssu-readback .ny-visually-hidden')?.textContent).toBe('현재 슬롯 1');
    unmount(pollingOnly.component);
    document.body.innerHTML = '';

    const slotOnly = renderStage({
      base,
      draft,
      stale: true,
      liveState: { ...liveState, activeStageIndex: 2, pollingHz: null },
    });
    expect(document.querySelector('.ssu-readback__value')?.textContent).toBe('1600 CPI · 8000 Hz');
    expect(document.querySelector('.ssu-readback .ny-visually-hidden')?.textContent).toBe('현재 슬롯 3');
    unmount(slotOnly.component);
  });

  it('renders the retraced bottom-view sensor with angle readout, arc and rotating pointer only', () => {
    const base = decodeConfigFrame(OP1_8K_V2_FW0111_FIXTURE.configWebHid);
    const zeroDraft = draftFromDecoded(base);
    expect(zeroDraft.angleTuning).toBe(0);
    const zeroView = renderStage({ activeTab: 'sensor', base, draft: zeroDraft });
    expect(document.querySelector('[data-illustration="sensor"]')).not.toBeNull();
    expect(document.querySelector('[data-vector="op1/plate"]')).not.toBeNull();
    expect(document.querySelector('[data-vector="stage/spot"]')).toBeNull();
    expect(document.querySelector('[data-vector="op1/led-ambient"]')).toBeNull();
    const sensorUnderglow = document.querySelector('[data-vector="op1/led-underglow"]');
    expect(sensorUnderglow?.getAttribute('fill')).toBe('#288bce');
    expect(sensorUnderglow?.getAttribute('style')).toContain('blur(12px)');
    const axisAtZero = document.querySelector('[data-vector="sensor/axis"]')!;
    expect(axisAtZero).not.toBeNull();
    expect(axisAtZero.getAttribute('transform')).toBe('translate(0 0)');
    expect(axisAtZero.getAttribute('data-rotation')).toBe('0');
    expect(document.querySelector('[data-vector="sensor/arc"]')?.getAttribute('d') ?? '').toBe('');
    expect(document.querySelector('.ssu-sensor-angle-value')?.textContent).toBe('0°');
    expect(document.querySelector('.ssu-sensor-angle-value')?.getAttribute('x')).toBe('103');
    expect(document.querySelector('.ssu-sensor-angle-value')?.getAttribute('data-angle-tuning')).toBe(
      '0',
    );
    const ring = document.querySelector('[data-vector="sensor/ring"]')!;
    expect(ring.getAttribute('cx')).toBe('103');
    expect(ring.getAttribute('cy')).toBe('184');
    expect(ring.getAttribute('rx')).toBe('78');
    expect(ring.getAttribute('ry')).toBe('78');
    expect(document.querySelector('.ssu-readback__value')?.textContent).toBe('1600 CPI · 8000 Hz');
    expect(document.querySelector('.ssu-left-handed')).toBeNull();
    expect(document.querySelector('.ssu-callouts')).toBeNull();
    const fixedNames = [
      'op1/body',
      'op1/plate',
      'op1/skate-front',
      'op1/skate-sensor',
      'op1/skate-rear',
      'sensor/ring',
      'sensor/ring-ticks',
      'sensor/zero-baseline',
      'sensor/arc',
    ];
    const fixedTransforms = new Map(
      fixedNames.map((name) => [
        name,
        document.querySelector(`[data-vector="${name}"]`)?.getAttribute('transform') ?? '',
      ]),
    );
    for (const transform of fixedTransforms.values()) expect(transform).not.toContain('rotate');
    const renderedOrder = [...document.querySelectorAll('[data-illustration="sensor"] [data-vector]')].map(
      (vector) => vector.getAttribute('data-vector'),
    );
    expect(renderedOrder.indexOf('op1/side-front')).toBeLessThan(renderedOrder.indexOf('op1/body'));
    expect(renderedOrder.indexOf('op1/side-back')).toBeLessThan(renderedOrder.indexOf('op1/body'));
    const buttonIndex = renderedOrder.indexOf('op1/mode-well');
    expect(buttonIndex).toBeGreaterThanOrEqual(0);
    expect(renderedOrder[buttonIndex + 1]).toBe('op1/mode');
    expect(renderedOrder[buttonIndex + 2]).toBe('sensor/ring');
    expect(renderedOrder[buttonIndex + 3]).toBe('sensor/ring-ticks');
    expect(renderedOrder.indexOf('sensor/ring')).toBeGreaterThan(buttonIndex);
    expect(renderedOrder.indexOf('sensor/ring-ticks')).toBeGreaterThan(buttonIndex);
    unmount(zeroView.component);
    document.body.innerHTML = '';

    const rotatedDraft = draftFromDecoded(base);
    rotatedDraft.angleTuning = 15;
    const rotatedView = renderStage({ activeTab: 'sensor', base, draft: rotatedDraft });
    const axis = document.querySelector('[data-vector="sensor/axis"]')!;
    expect(axis.getAttribute('transform')).toBe('rotate(15 103 184) translate(0 0)');
    expect(axis.getAttribute('data-rotation')).toBe('15');
    expect(document.querySelector('[data-vector="sensor/arc"]')?.getAttribute('d')).toBe(
      sensorArcPath(15),
    );
    expect(document.querySelector('.ssu-sensor-angle-value')?.textContent).toBe('+15°');
    expect(document.querySelector('.ssu-sensor-angle-value')?.getAttribute('data-angle-tuning')).toBe(
      '15',
    );
    expect(
      document.querySelector('[data-illustration="sensor"]')?.getAttribute('data-axis-rotation'),
    ).toBe('15');
    // Body, guide skates, ring, ticks, zero baseline and arc stay fixed in place.
    for (const name of fixedNames) {
      const vector = document.querySelector(`[data-vector="${name}"]`)!;
      expect(vector.getAttribute('transform') ?? '').not.toContain('rotate');
      expect(vector.getAttribute('transform') ?? '').toBe(fixedTransforms.get(name));
    }
    unmount(rotatedView.component);
  });

  it('shows signed angle values and directional arcs for negative and ±127 degree tuning', () => {
    const base = decodeConfigFrame(OP1_8K_V2_FW0111_FIXTURE.configWebHid);
    for (const [angle, label, sweep] of [
      [-15, '−15°', ' 0 0 0 '],
      [127, '+127°', ' 0 0 1 '],
      [-127, '−127°', ' 0 0 0 '],
    ] as const) {
      const draft = draftFromDecoded(base);
      draft.angleTuning = angle;
      const view = renderStage({ activeTab: 'sensor', base, draft });
      const arc = document.querySelector('[data-vector="sensor/arc"]')!;
      expect(arc.getAttribute('d')).toBe(sensorArcPath(angle));
      expect(arc.getAttribute('d')).toContain(sweep);
      expect(document.querySelector('[data-vector="sensor/axis"]')?.getAttribute('transform')).toBe(
        `rotate(${angle} 103 184) translate(0 0)`,
      );
      expect(document.querySelector('.ssu-sensor-angle-value')?.textContent).toBe(label);
      expect(document.querySelector('.ssu-sensor-angle-value')?.getAttribute('data-angle-tuning')).toBe(
        String(angle),
      );
      expect(document.querySelector('[data-vector="sensor/axis"]')?.getAttribute('transform')).not.toBe(
        'translate(0 0)',
      );
      // Fixed zero-degree reference and ring never rotate with the angle.
      for (const name of ['sensor/ring', 'sensor/ring-ticks', 'sensor/zero-baseline']) {
        expect(document.querySelector(`[data-vector="${name}"]`)?.getAttribute('transform') ?? '').not.toContain(
          'rotate',
        );
      }
      unmount(view.component);
      document.body.innerHTML = '';
    }
  });

  it('retraces the official Hybrid Skate bottom shapes, D sensor pad and guide geometry', () => {
    const shapes = new Map(SENSOR_MOUSE_VECTORS.map((shape) => [shape.name, shape]));
    const numbers = (shape: DesignVectorShape | undefined) =>
      (shape?.d?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    const bounds = (shape: DesignVectorShape | undefined) => {
      const values = numbers(shape);
      const xs = values.filter((_, index) => index % 2 === 0);
      const ys = values.filter((_, index) => index % 2 === 1);
      return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    };

    // Front skate: broad white pad with y=19 top and flat-ish lower edge at y=80.
    const front = bounds(shapes.get('op1/skate-front'));
    expect(front.minY).toBeCloseTo(19.2, 1);
    expect(front.minY).toBeLessThanOrEqual(19.5);
    expect(front.maxY).toBeLessThanOrEqual(80.5);
    expect(front.maxY).toBeGreaterThanOrEqual(80);
    expect(front.minX).toBeGreaterThanOrEqual(22);
    expect(front.maxX).toBeLessThanOrEqual(183.5);
    expect(shapes.get('op1/skate-front')?.fill).toBe('url(#ssu-sensor-skate)');

    // Rear skate: one piece U-shaped pad with two wings and screws at x42/164 y323.
    const rear = bounds(shapes.get('op1/skate-rear'));
    expect(rear.minY).toBe(267);
    expect(rear.maxY).toBe(376);
    expect(rear.maxY).toBeLessThan(390);
    expect(rear.minX).toBe(11);
    expect(rear.maxX).toBe(195);
    expect(shapes.get('op1/skate-rear')?.d).toBe(
      'M28 267 C15 267 11 275 11 289 C11 338 47 376 103 376 C159 376 195 338 195 289 C195 275 191 267 178 267 C166 267 166 274 158 290 C153 300 149 301 103 301 C57 301 53 300 48 290 C40 274 40 267 28 267 Z',
    );
    expect(shapes.get('op1/skate-rear')?.d?.match(/M/g)).toHaveLength(1);
    expect(shapes.has('op1/skate-left')).toBe(false);
    expect(shapes.has('op1/skate-right')).toBe(false);
    for (const name of ['op1/screw-72', 'op1/screw-228']) {
      const screw = shapes.get(name);
      expect(screw?.kind).toBe('ellipse');
      expect(screw?.rx).toBe(8.5);
      expect(screw?.ry).toBe(8.5);
      expect(screw?.cy).toBe(323);
      expect(screw?.cx).toBe(name.endsWith('72') ? 42 : 164);
    }

    // Hollow white D-shaped sensor pad: outer x81..125 y159..209, hole x90..116 y168..200.
    const sensorPad = shapes.get('op1/skate-sensor');
    expect(sensorPad?.fillRule).toBe('evenodd');
    expect(sensorPad?.d?.match(/M/g)).toHaveLength(2);
    expect(sensorPad?.d).toContain('M81 198.5');
    expect(sensorPad?.d).toContain('M90 193');
    const [outerD, holeD] = (sensorPad?.d ?? '').split(/(?=M90 )/);
    const dValues = (outerD?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    expect(Math.min(...dValues.filter((_, i) => i % 2 === 0))).toBe(81);
    expect(Math.max(...dValues.filter((_, i) => i % 2 === 0))).toBe(125);
    expect(Math.min(...dValues.filter((_, i) => i % 2 === 1))).toBe(159);
    expect(Math.max(...dValues.filter((_, i) => i % 2 === 1))).toBe(209);
    const hole = (holeD?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    expect(Math.min(...hole.filter((_, i) => i % 2 === 0))).toBe(90);
    expect(Math.max(...hole.filter((_, i) => i % 2 === 0))).toBe(116);
    expect(Math.min(...hole.filter((_, i) => i % 2 === 1))).toBe(168);
    expect(Math.max(...hole.filter((_, i) => i % 2 === 1))).toBe(200);

    // Sensor side buttons sit immediately behind the body so only their protrusion shows.
    const order = SENSOR_MOUSE_VECTORS.map((shape) => shape.name);
    const bodyIndex = order.indexOf('op1/body');
    expect(order.slice(bodyIndex - 2, bodyIndex + 1)).toEqual([
      'op1/side-front',
      'op1/side-back',
      'op1/body',
    ]);
    const sideFront = shapes.get('op1/side-front');
    expect(sideFront?.x).toBe(192);
    expect(sideFront?.y).toBe(126);
    expect(sideFront?.d).toBe(
      'M0 0H3.5Q4.65 0 4.9 1.4C6.5 15 7.75 33 7.9 49.4Q7.9 50.7 6.7 50.7H0Z',
    );
    expect(sideFront?.fill).toBe('#1a2531');
    expect(sideFront?.stroke).toBe('#526174');
    expect(sideFront?.strokeWidth).toBe(0.78);
    expect(192 + 7.9).toBe(199.9);
    expect(126 + 50.7).toBe(176.7);
    const sideBack = shapes.get('op1/side-back');
    expect(sideBack?.x).toBe(192);
    expect(sideBack?.y).toBe(185);
    expect(sideBack?.d).toBe('M0 0H7.3Q8.6 0 8.65 1.3C8.95 14 8.8 27 8.25 41L8 51H0Z');
    expect(sideBack?.fill).toBe('#1a2531');
    expect(sideBack?.stroke).toBe('#526174');
    expect(sideBack?.strokeWidth).toBe(0.78);
    expect(192 + 8.65).toBeLessThanOrEqual(201);
    expect(185 + 51).toBe(236);

    // Pointer draws above the label recess while sensor pad stays above the pointer.
    expect(order.indexOf('op1/label-groove')).toBeLessThan(order.indexOf('sensor/axis'));
    expect(order.indexOf('sensor/axis')).toBeLessThan(order.indexOf('op1/skate-sensor'));

    // Sensor pad, bezel, window, lens and circular sensor share centre (103, 184).
    expect(SENSOR_AXIS_CENTER).toEqual({ x: 103, y: 184 });
    const center = (b: { minX: number; maxX: number; minY: number; maxY: number }) => ({
      x: (b.minX + b.maxX) / 2,
      y: (b.minY + b.maxY) / 2,
    });
    const padNumbers = (sensorPad?.d ?? '').split(/(?=M90 )/).map((part) =>
      (part.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number),
    );
    const subBounds = (values: number[]) => {
      const xs = values.filter((_, index) => index % 2 === 0);
      const ys = values.filter((_, index) => index % 2 === 1);
      return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    };
    expect(center(subBounds(padNumbers[0]!))).toEqual({ x: 103, y: 184 });
    expect(center(subBounds(padNumbers[1]!))).toEqual({ x: 103, y: 184 });
    expect(center(bounds(shapes.get('op1/sensor-bezel')))).toEqual({ x: 103, y: 184 });
    expect(center(bounds(shapes.get('op1/sensor-window')))).toEqual({ x: 103, y: 184 });
    const sensorCore = shapes.get('op1/sensor');
    expect(sensorCore?.kind).toBe('ellipse');
    expect(sensorCore?.cx).toBe(103);
    expect(sensorCore?.cy).toBe(184);
    expect(sensorCore?.rx).toBe(7.835);
    expect(sensorCore?.ry).toBe(7.835);
    const lensCore = shapes.get('op1/lens');
    expect(lensCore?.kind).toBe('ellipse');
    expect(lensCore?.cx).toBe(103);
    expect(lensCore?.cy).toBe(184);
    expect(lensCore?.rx).toBe(3.135);
    expect(lensCore?.ry).toBe(3.135);

    // Dark guide grooves, label recess, CPI button and upper LED at the retraced locations.
    for (const name of ['op1/groove-front', 'op1/groove-rear', 'op1/groove-sensor']) {
      const groove = shapes.get(name);
      expect(groove?.fill).toBe('#121b25');
      expect(groove?.stroke).toBe('#121b25');
      expect(groove?.strokeWidth).toBe(7);
    }
    expect(shapes.get('op1/label-groove')?.fill).toBe('url(#ssu-sensor-label)');
    const label = bounds(shapes.get('op1/label-groove'));
    expect(label.minX).toBe(61);
    expect(label.maxX).toBe(146.5);
    expect(label.minY).toBe(217);
    expect(label.maxY).toBe(238.7);
    expect(shapes.get('op1/mode-well')?.y).toBe(257);
    expect(shapes.get('op1/mode')?.y).toBe(259);
    expect(shapes.get('op1/cpi-led')?.x).toBe(143.7);
    expect(shapes.get('op1/cpi-led')?.y).toBe(108.2);

    // Calibration guide: radius 78, fixed ticks/zero baseline and 24 ticks.
    const ring = shapes.get('sensor/ring');
    expect(ring?.cx).toBe(103);
    expect(ring?.cy).toBe(184);
    expect(ring?.rx).toBe(78);
    expect(ring?.ry).toBe(78);
    const tickSegments = shapes.get('sensor/ring-ticks')?.d?.match(/M[^M]+/g) ?? [];
    expect(tickSegments).toHaveLength(24);
    expect(tickSegments[0]).toBe('M103 110.2L103 106.6');
    for (const segment of tickSegments) {
      const [x1, y1, x2, y2] = (segment.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number) as [
        number,
        number,
        number,
        number,
      ];
      expect(Math.hypot(x1 - 103, y1 - 184)).toBeCloseTo(73.8, 1);
      expect(Math.hypot(x2 - 103, y2 - 184)).toBeCloseTo(77.4, 1);
    }
    expect(shapes.get('sensor/zero-baseline')?.d).toBe('M103 113V106');
    expect(shapes.get('sensor/axis')?.d).toBe(
      'M103 153 V116 M99 121.3 L103 116 L107 121.3',
    );
    // CPI button sits at the official photo position; the ring and ticks draw above it.
    const modeIndex = order.indexOf('op1/mode-well');
    expect(order.slice(modeIndex, modeIndex + 4)).toEqual([
      'op1/mode-well',
      'op1/mode',
      'sensor/ring',
      'sensor/ring-ticks',
    ]);
    expect(sensorArcPath(0)).toBe('');
    expect(sensorArcPath(15)).toContain('A 71 71 0 0 1');
    expect(sensorArcPath(-15)).toContain('A 71 71 0 0 0');
    expect(sensorArcPath(127).startsWith('M 103 113')).toBe(true);
    expect(sensorArcPath(-127)).toContain(' 0 0 0 ');
  });
});
