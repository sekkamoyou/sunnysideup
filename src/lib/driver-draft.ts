// SPDX-License-Identifier: MPL-2.0
/**
 * Pure draft model for the OP1 8K v2 driver workspace: builds a patch only for
 * changed logical fields and keeps raw/unknown actions untouched.
 */
import {
  CPI_DOWNSHIFT_MODES,
  SMOOTHING_MODES,
  buildLeftHandedPatch,
  encodeButtonAction,
  encodeConfigPatch,
  isExactLeftClick,
  type ButtonControl,
  type ButtonControlPatch,
  type ButtonSlotPatch,
  type ConfigPatch,
  type DecodedButtonAction,
  type DecodedButtonSlot,
  type DecodedConfig,
  type EditableButtonAction,
} from 'libyolk';
import { buttonSlotShortLabelKo, decodedButtonActionLabelKo } from './format.js';

export interface CpiStageDraft {
  xySplit: boolean;
  x: number;
  y: number;
}

export type SpdtMode = 'gx-safe' | 'gx-speed' | 'off';

export interface ButtonDraft {
  readonly slot: number;
  action: DecodedButtonAction;
  /** Control byte baseline as stored on the device. */
  readonly baseControlRaw: number;
  spdtMode: SpdtMode;
  multiclick: number;
  readonly name: string;
  readonly hidden: boolean;
  readonly controlPreserved: boolean;
}

export interface DriverDraft {
  pollingHz: number;
  slamclick: boolean;
  motionJitter: boolean;
  liftOffLedDisableOnLift: boolean;
  lodIndex: number;
  glassMode: boolean;
  angleSnapping: boolean;
  smoothingBits: number;
  cpiDownshiftBits: number;
  motionSync: boolean;
  activeStageIndex: number;
  cpiStageCount: number;
  stages: CpiStageDraft[];
  buttons: ButtonDraft[];
  angleTuning: number;
  forceMaxSensorFps: boolean;
}

export interface DraftChange {
  readonly id: string;
  readonly label: string;
}

export interface BuiltDraftPatch {
  readonly patch: ConfigPatch;
  readonly changes: readonly DraftChange[];
}

function cloneAction(action: DecodedButtonAction): DecodedButtonAction {
  if (action.type === 'raw') return { type: 'raw', raw: [...action.raw] as typeof action.raw };
  if (action.type === 'keyboard' && action.modifiers) {
    return { ...action, modifiers: { ...action.modifiers } };
  }
  return { ...action };
}

export function cloneDraft(draft: DriverDraft): DriverDraft {
  return {
    ...draft,
    stages: draft.stages.map((stage) => ({ ...stage })),
    buttons: draft.buttons.map((button) => ({ ...button, action: cloneAction(button.action) })),
  };
}

function spdtModeFromControl(control: ButtonControl, slot: number, raw: number): SpdtMode {
  if (slot <= 1 && control.kind === 'spdt') return control.mode;
  if (slot <= 1 && raw === 0xf0) return 'gx-safe';
  if (slot <= 1 && raw === 0xf1) return 'gx-speed';
  return 'off';
}

export function draftFromDecoded(decoded: DecodedConfig): DriverDraft {
  const buttons: ButtonDraft[] = decoded.buttonSlots.map((slot: DecodedButtonSlot) => ({
    slot: slot.slot,
    action: cloneAction(slot.actionDetail),
    baseControlRaw: slot.controlRaw,
    spdtMode: spdtModeFromControl(slot.control, slot.slot, slot.controlRaw),
    multiclick:
      slot.control.kind === 'multiclick'
        ? slot.control.value
        : slot.slot <= 1
          ? 8
          : 0,
    name: buttonSlotShortLabelKo(slot.slot),
    hidden: slot.hidden,
    controlPreserved: slot.controlPreserved,
  }));
  return {
    pollingHz: decoded.pollingHz,
    slamclick: decoded.slamclick,
    motionJitter: decoded.motionJitter,
    liftOffLedDisableOnLift: decoded.liftOffLed.disableOnLift,
    lodIndex: decoded.lodIndex,
    glassMode: decoded.glassMode,
    angleSnapping: decoded.angleSnapping,
    smoothingBits: decoded.smoothingBits,
    cpiDownshiftBits: decoded.cpiDownshiftBits,
    motionSync: decoded.motionSync,
    activeStageIndex: decoded.activeStageIndex,
    cpiStageCount: decoded.cpiStageCount,
    stages: decoded.cpiStages.map((stage) => ({ xySplit: stage.xySplit, x: stage.x, y: stage.y })),
    buttons,
    angleTuning: decoded.angleTuning,
    forceMaxSensorFps: decoded.forceMaxSensorFps,
  };
}

export function actionBytesOf(action: DecodedButtonAction, fallback: readonly number[] = []): readonly number[] {
  if (action.type === 'raw') return action.raw.length === 6 ? action.raw : fallback;
  try {
    return encodeButtonAction(action);
  } catch {
    return fallback;
  }
}

export function isDraftLeftHanded(draft: DriverDraft): boolean {
  const slot0 = draft.buttons.find((button) => button.slot === 0);
  const slot1 = draft.buttons.find((button) => button.slot === 1);
  if (!slot0 || !slot1) return false;
  return !isExactLeftClick(actionBytesOf(slot0.action)) && isExactLeftClick(actionBytesOf(slot1.action));
}

function draftButtonSlotsForLeftHanded(draft: DriverDraft, base: DecodedConfig): DecodedButtonSlot[] {
  return base.buttonSlots.map((slot) => {
    const draftButton = draft.buttons.find((button) => button.slot === slot.slot);
    if (!draftButton) return { ...slot, actionBytes: [...slot.actionBytes] };
    const bytes = actionBytesOf(draftButton.action, slot.actionBytes);
    return {
      ...slot,
      actionBytes: [...bytes],
      actionDetail: cloneAction(draftButton.action),
    };
  });
}

export function applyLeftHandedToggle(
  base: DecodedConfig,
  draft: DriverDraft,
  enableLeftHanded: boolean,
): { readonly draft: DriverDraft; readonly warnings: readonly string[] } {
  const slots = draftButtonSlotsForLeftHanded(draft, base);
  const result = buildLeftHandedPatch({ buttonSlots: slots }, enableLeftHanded);
  const next = cloneDraft(draft);
  const buttonsPatch = result.patch.buttons;
  if (buttonsPatch) {
    const nextButtons = next.buttons.map((button) => {
      const slotPatch = buttonsPatch[button.slot];
      if (!slotPatch?.action) return button;
      return { ...button, action: cloneAction(slotPatch.action) };
    });
    return {
      draft: { ...next, buttons: nextButtons },
      warnings: result.warnings,
    };
  }
  return { draft: next, warnings: result.warnings };
}

export function applyActionToSlot(
  draft: DriverDraft,
  slot: number,
  action: EditableButtonAction,
): DriverDraft {
  return {
    ...draft,
    buttons: draft.buttons.map((button) =>
      button.slot === slot ? { ...button, action: cloneAction(action) } : button,
    ),
  };
}

function effectiveControlRaw(button: ButtonDraft): number {
  if (button.slot <= 1 && button.spdtMode !== 'off') {
    return button.spdtMode === 'gx-safe' ? 0xf0 : 0xf1;
  }
  return Math.max(0, Math.min(25, Math.round(button.multiclick)));
}

export function buildPatchFromDraft(base: DecodedConfig, draft: DriverDraft): BuiltDraftPatch {
  const patch: {
    -readonly [K in keyof ConfigPatch]: ConfigPatch[K];
  } = {};
  const changes: DraftChange[] = [];

  if (draft.pollingHz !== base.pollingHz) {
    patch.pollingHz = draft.pollingHz;
    changes.push({
      id: 'pollingHz',
      label: `폴링레이트 ${base.pollingHz.toLocaleString('ko-KR')} → ${draft.pollingHz.toLocaleString('ko-KR')} Hz`,
    });
  }
  if (draft.slamclick !== base.slamclick) {
    patch.slamclick = draft.slamclick;
    changes.push({ id: 'slamclick', label: '슬램클릭 필터' });
  }
  if (draft.motionJitter !== base.motionJitter) {
    patch.motionJitter = draft.motionJitter;
    changes.push({ id: 'motionJitter', label: '모션 지터 필터' });
  }
  if (draft.liftOffLedDisableOnLift !== base.liftOffLed.disableOnLift) {
    patch.liftOffLedDisableOnLift = draft.liftOffLedDisableOnLift;
    changes.push({ id: 'liftOffLed', label: '리프트오프 시 LED 끄기' });
  }
  if (draft.glassMode !== base.glassMode) {
    patch.glassMode = draft.glassMode;
    changes.push({ id: 'glassMode', label: '글래스 모드' });
  }
  if (draft.lodIndex !== base.lodIndex) {
    patch.lodIndex = draft.lodIndex;
    changes.push({ id: 'lodIndex', label: '리프트오프 거리' });
  }
  if (draft.angleSnapping !== base.angleSnapping) {
    patch.angleSnapping = draft.angleSnapping;
    changes.push({ id: 'angleSnapping', label: '앵글 스냅핑' });
  }
  if (draft.smoothingBits !== base.smoothingBits) {
    patch.smoothing = SMOOTHING_MODES[draft.smoothingBits]!;
    changes.push({ id: 'smoothing', label: '스무딩' });
  }
  if (draft.cpiDownshiftBits !== base.cpiDownshiftBits) {
    patch.cpiDownshift = CPI_DOWNSHIFT_MODES[draft.cpiDownshiftBits]!;
    changes.push({ id: 'cpiDownshift', label: 'CPI 다운시프트' });
  }
  if (draft.motionSync !== base.motionSync) {
    patch.motionSync = draft.motionSync;
    changes.push({ id: 'motionSync', label: '모션 싱크' });
  }
  if (draft.cpiStageCount !== base.cpiStageCount) {
    patch.cpiStageCount = draft.cpiStageCount;
    changes.push({ id: 'cpiStageCount', label: '활성 CPI 단계 수' });
  }
  if (draft.activeStageIndex !== base.activeStageIndex) {
    patch.activeStageIndex = draft.activeStageIndex;
    changes.push({ id: 'activeStageIndex', label: '활성 CPI 단계' });
  }
  if (draft.angleTuning !== base.angleTuning) {
    patch.angleTuning = draft.angleTuning;
    changes.push({ id: 'angleTuning', label: '센서 각도 보정' });
  }
  if (draft.forceMaxSensorFps !== base.forceMaxSensorFps) {
    patch.forceMaxSensorFps = draft.forceMaxSensorFps;
    changes.push({ id: 'forceMaxSensorFps', label: '최대 센서 FPS 유지' });
  }

  const stagePatches: Array<{ xySplit?: boolean; x?: number; y?: number } | undefined> = [];
  let anyStage = false;
  for (let index = 0; index < 4; index += 1) {
    const baseStage = base.cpiStages[index];
    const draftStage = draft.stages[index];
    if (!baseStage || !draftStage) {
      stagePatches.push(undefined);
      continue;
    }
    const stagePatch: { xySplit?: boolean; x?: number; y?: number } = {};
    if (draftStage.xySplit !== baseStage.xySplit) stagePatch.xySplit = draftStage.xySplit;
    if (draftStage.x !== baseStage.x) stagePatch.x = draftStage.x;
    if (draftStage.y !== baseStage.y) stagePatch.y = draftStage.y;
    if (Object.keys(stagePatch).length > 0) {
      anyStage = true;
      stagePatches.push(stagePatch);
      changes.push({ id: `cpiStage${index}`, label: `CPI ${index + 1}단계` });
    } else {
      stagePatches.push(undefined);
    }
  }
  if (anyStage) patch.cpiStages = stagePatches;

  const buttonPatches: Record<number, ButtonSlotPatch> = {};
  let anyButton = false;
  for (const button of draft.buttons) {
    if (button.slot === 5) continue;
    const baseSlot = base.buttonSlots[button.slot];
    if (!baseSlot) continue;
    const slotPatch: { action?: EditableButtonAction; control?: ButtonControlPatch } = {};
    const nextBytes = actionBytesOf(button.action, baseSlot.actionBytes);
    const bytesChanged =
      nextBytes.length !== baseSlot.actionBytes.length ||
      nextBytes.some((byte, index) => byte !== baseSlot.actionBytes[index]);
    if (bytesChanged) {
      if (button.action.type === 'raw') {
        // Raw actions can never be encoded as patch targets; leave untouched.
      } else {
        slotPatch.action = button.action;
        changes.push({
          id: `button${button.slot}.action`,
          label: `${button.name} 매핑 → ${decodedButtonActionLabelKo(button.action)}`,
        });
      }
    }
    if (button.slot <= 4) {
      const desiredControl = effectiveControlRaw(button);
      if (desiredControl !== button.baseControlRaw) {
        if (button.slot <= 1 && button.spdtMode !== 'off') {
          slotPatch.control = { kind: 'spdt', mode: button.spdtMode };
          changes.push({
            id: `button${button.slot}.control`,
            label: `${button.name} 스위치 모드 → ${button.spdtMode === 'gx-safe' ? 'GX Safe' : 'GX Speed'}`,
          });
        } else {
          slotPatch.control = { kind: 'multiclick', value: desiredControl };
          changes.push({
            id: `button${button.slot}.control`,
            label: `${button.name} 멀티클릭 ${desiredControl}`,
          });
        }
      }
    }
    if (slotPatch.action !== undefined || slotPatch.control !== undefined) {
      buttonPatches[button.slot] = slotPatch;
      anyButton = true;
    }
  }
  if (anyButton) patch.buttons = buttonPatches;

  return {
    patch: patch as ConfigPatch,
    changes,
  };
}

export function applyPatchToDraft(base: DecodedConfig, patch: ConfigPatch): DriverDraft {
  const projected = encodeConfigPatch(base.raw, patch);
  return draftFromDecoded(projected.decoded);
}


/** Builds a complete editable patch capturing the current draft for profile storage. */
export function buildProfilePatchFromDraft(draft: DriverDraft): ConfigPatch {
  const stages: Array<{ xySplit: boolean; x: number; y: number }> = [];
  for (let index = 0; index < 4; index += 1) {
    const stage = draft.stages[index] ?? { xySplit: false, x: 1600, y: 1600 };
    stages.push({ xySplit: stage.xySplit, x: stage.x, y: stage.y });
  }
  const buttons: Record<number, ButtonSlotPatch> = {};
  for (const button of draft.buttons) {
    if (button.slot === 5) continue;
    const slotPatch: { action?: EditableButtonAction; control?: ButtonControlPatch } = {};
    if (button.action.type !== 'raw') slotPatch.action = button.action;
    if (button.slot <= 4) {
      if (button.slot <= 1 && button.spdtMode !== 'off') {
        slotPatch.control = { kind: 'spdt', mode: button.spdtMode };
      } else {
        slotPatch.control = {
          kind: 'multiclick',
          value: Math.max(0, Math.min(25, Math.round(button.multiclick))),
        };
      }
    }
    buttons[button.slot] = slotPatch;
  }
  return {
    pollingHz: draft.pollingHz,
    slamclick: draft.slamclick,
    motionJitter: draft.motionJitter,
    liftOffLedDisableOnLift: draft.liftOffLedDisableOnLift,
    lodIndex: draft.lodIndex,
    glassMode: draft.glassMode,
    angleSnapping: draft.angleSnapping,
    smoothing: SMOOTHING_MODES[draft.smoothingBits]!,
    cpiDownshift: CPI_DOWNSHIFT_MODES[draft.cpiDownshiftBits]!,
    motionSync: draft.motionSync,
    activeStageIndex: draft.activeStageIndex,
    cpiStageCount: draft.cpiStageCount,
    cpiStages: stages,
    buttons,
    angleTuning: draft.angleTuning,
    forceMaxSensorFps: draft.forceMaxSensorFps,
  };
}

/** True when this slot is the only physical slot carrying exact Left Click. */
export function isOnlyLeftClickSlot(draft: DriverDraft, slot: number): boolean {
  const exactSlots = draft.buttons
    .filter((button) => button.slot <= 4)
    .filter((button) => isExactLeftClick(actionBytesOf(button.action)));
  return exactSlots.length === 1 && exactSlots[0]?.slot === slot;
}
