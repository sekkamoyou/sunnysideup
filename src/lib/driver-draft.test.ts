// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import {
  OP1_8K_V2_FW0111_FIXTURE,
  createMouseProfile,
  decodeConfigFrame,
  encodeConfigPatch,
  parseMouseProfile,
} from 'libyolk';
import {
  applyActionToSlot,
  applyLeftHandedToggle,
  applyPatchToDraft,
  buildPatchFromDraft,
  buildProfilePatchFromDraft,
  draftFromDecoded,
  isDraftLeftHanded,
  isOnlyLeftClickSlot,
} from './driver-draft.js';

function golden() {
  return decodeConfigFrame(OP1_8K_V2_FW0111_FIXTURE.configWebHid);
}

describe('driver draft & patch diff', () => {
  it('starts clean for the golden decoded config', () => {
    const base = golden();
    const draft = draftFromDecoded(base);
    const built = buildPatchFromDraft(base, draft);
    expect(built.changes).toEqual([]);
    expect(built.patch).toEqual({});
    expect(encodeConfigPatch(base.raw, built.patch).identical).toBe(true);
  });

  it('builds only changed fields and syncs X/Y when split is off', () => {
    const base = golden();
    const draft = draftFromDecoded(base);
    draft.pollingHz = 4000;
    draft.motionSync = true;
    draft.stages[0] = { xySplit: false, x: 2000, y: 2000 };
    const built = buildPatchFromDraft(base, draft);
    expect(built.patch).toEqual({
      pollingHz: 4000,
      motionSync: true,
      cpiStages: [{ x: 2000, y: 2000 }, undefined, undefined, undefined],
    });
    expect(built.changes.map((change) => change.id)).toEqual([
      'pollingHz',
      'motionSync',
      'cpiStage0',
    ]);
    const encoded = encodeConfigPatch(base.raw, built.patch);
    expect(encoded.decoded).toMatchObject({ pollingHz: 4000, motionSync: true });
    expect(encoded.decoded.cpiStages[0]).toMatchObject({ x: 2000, y: 2000 });
  });

  it('encodes split CPI stages independently and keeps active stage within stage count via UI rules', () => {
    const base = golden();
    const draft = draftFromDecoded(base);
    draft.cpiStageCount = 4;
    draft.activeStageIndex = 2;
    draft.stages[1] = { xySplit: true, x: 800, y: 1200 };
    const built = buildPatchFromDraft(base, draft);
    expect(built.patch.cpiStageCount).toBe(4);
    expect(built.patch.activeStageIndex).toBe(2);
    expect(built.patch.cpiStages?.[1]).toEqual({ xySplit: true, y: 1200 });
    expect(encodeConfigPatch(base.raw, built.patch).decoded.cpiStages[1]).toMatchObject({
      xySplit: true,
      x: 800,
      y: 1200,
    });
  });

  it('maps button actions and SPDT/multiclick controls, leaving raw actions untouched', () => {
    const rawBase = decodeConfigFrame(OP9());
    const draft = draftFromDecoded(rawBase);
    // slot 2 is a raw unknown action and stays untouched -> must not appear in the patch
    draft.buttons[4] = {
      ...draft.buttons[4]!,
      action: { type: 'keyboard', keyCode: 0x06, modifiers: { ctrl: true } },
    };
    draft.buttons[0] = { ...draft.buttons[0]!, spdtMode: 'gx-safe' };
    draft.buttons[3] = { ...draft.buttons[3]!, multiclick: 12 };
    const built = buildPatchFromDraft(rawBase, draft);
    expect(built.patch.buttons?.[0]).toEqual({
      control: { kind: 'spdt', mode: 'gx-safe' },
    });
    expect(built.patch.buttons?.[2]).toBeUndefined();
    expect(built.patch.buttons?.[4]?.action).toEqual({
      type: 'keyboard',
      keyCode: 0x06,
      modifiers: { ctrl: true },
    });
    expect(built.patch.buttons?.[3]?.control).toEqual({ kind: 'multiclick', value: 12 });
    expect(built.patch.buttons?.[1]).toBeUndefined();
    const encoded = encodeConfigPatch(rawBase.raw, built.patch);
    expect(encoded.decoded.buttonSlots[0]?.controlRaw).toBe(0xf0);
    expect(encoded.decoded.buttonSlots[2]?.actionDetail).toEqual({
      type: 'raw',
      raw: [0x00, 0x01, 0xa5, 0x00, 0x00, 0x00],
    });
    expect(encoded.decoded.buttonSlots[4]?.actionDetail).toEqual({
      type: 'keyboard',
      keyCode: 0x06,
      modifiers: { ctrl: true },
    });
  });

  it('toggles left-handed mode via buildLeftHandedPatch without touching control bytes', () => {
    const base = golden();
    const draft = draftFromDecoded(base);
    expect(isDraftLeftHanded(draft)).toBe(false);
    const { draft: lefty, warnings } = applyLeftHandedToggle(base, draft, true);
    expect(warnings).toEqual([]);
    expect(isDraftLeftHanded(lefty)).toBe(true);
    expect(lefty.buttons[0]?.action).toEqual({ type: 'mouse', button: 'right' });
    expect(lefty.buttons[1]?.action).toEqual({ type: 'mouse', button: 'left' });
    expect(lefty.buttons[0]?.spdtMode).toBe('gx-speed');
    const built = buildPatchFromDraft(base, lefty);
    expect(built.patch.buttons?.[0]).toEqual({ action: { type: 'mouse', button: 'right' } });
    expect(built.patch.buttons?.[1]).toEqual({ action: { type: 'mouse', button: 'left' } });
    expect(isOnlyLeftClickSlot(lefty, 1)).toBe(true);
    expect(isOnlyLeftClickSlot(lefty, 0)).toBe(false);
  });

  it('saves and loads complete editable profiles through draft projection', () => {
    const base = golden();
    const draft = draftFromDecoded(base);
    draft.glassMode = true;
    draft.lodIndex = 1;
    draft.motionSync = true;
    draft.buttons[2] = { ...draft.buttons[2]!, action: { type: 'media', key: 'mute' } };
    const profile = createMouseProfile('글래스 8K', buildProfilePatchFromDraft(draft), '2026-12-18T00:00:00.000Z');
    const parsed = parseMouseProfile(JSON.stringify(profile));
    const loaded = applyPatchToDraft(base, parsed.patch);
    expect(loaded.pollingHz).toBe(8000);
    expect(loaded.glassMode).toBe(true);
    expect(loaded.lodIndex).toBe(1);
    expect(loaded.motionSync).toBe(true);
    expect(loaded.buttons[2]?.action).toEqual({ type: 'media', key: 'mute' });
  });

  it('applies a single action edit to a slot without mutating other slots', () => {
    const base = golden();
    const draft = draftFromDecoded(base);
    const next = applyActionToSlot(draft, 4, { type: 'scroll', direction: 'up' });
    expect(next.buttons[4]?.action).toEqual({ type: 'scroll', direction: 'up' });
    expect(next.buttons[3]?.action).toEqual(draft.buttons[3]?.action);
  });
});

function OP9(): Uint8Array {
  const frame = OP1_8K_V2_FW0111_FIXTURE.configWebHid.slice();
  // slot 2 (middle) action 00 04 ... -> replace with raw unknown action
  frame[85] = 0x00;
  frame[86] = 0x01;
  frame[87] = 0xa5;
  return frame;
}
