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
import { formatNumber, t } from './i18n.js';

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
  const warnings: string[] = [];
  const slot0 = slots.find((slot) => slot.slot === 0);
  const slot1 = slots.find((slot) => slot.slot === 1);
  if (!slot0 || !slot1) {
    warnings.push(t('leftHanded.noSlots'));
  } else {
    const slot0IsLeft = isExactLeftClick(slot0.actionBytes);
    const slot1IsLeft = isExactLeftClick(slot1.actionBytes);
    if (slot0IsLeft !== slot1IsLeft) {
      const nonPrimary = slot0IsLeft ? slot1 : slot0;
      if (nonPrimary.actionDetail.type === 'raw') {
        warnings.push(t('leftHanded.rawReplaced', { slot: nonPrimary.slot }));
      }
    }
  }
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
      warnings,
    };
  }
  return { draft: next, warnings };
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
      label: t('draft.pollingLabel', {
        from: formatNumber(base.pollingHz),
        to: formatNumber(draft.pollingHz),
      }),
    });
  }
  if (draft.slamclick !== base.slamclick) {
    patch.slamclick = draft.slamclick;
    changes.push({ id: 'slamclick', label: t('draft.slamclick') });
  }
  if (draft.motionJitter !== base.motionJitter) {
    patch.motionJitter = draft.motionJitter;
    changes.push({ id: 'motionJitter', label: t('draft.motionJitter') });
  }
  if (draft.liftOffLedDisableOnLift !== base.liftOffLed.disableOnLift) {
    patch.liftOffLedDisableOnLift = draft.liftOffLedDisableOnLift;
    changes.push({ id: 'liftOffLed', label: t('draft.liftOffLed') });
  }
  if (draft.glassMode !== base.glassMode) {
    patch.glassMode = draft.glassMode;
    changes.push({ id: 'glassMode', label: t('draft.glassMode') });
  }
  if (draft.lodIndex !== base.lodIndex) {
    patch.lodIndex = draft.lodIndex;
    changes.push({ id: 'lodIndex', label: t('draft.lodIndex') });
  }
  if (draft.angleSnapping !== base.angleSnapping) {
    patch.angleSnapping = draft.angleSnapping;
    changes.push({ id: 'angleSnapping', label: t('draft.angleSnapping') });
  }
  if (draft.smoothingBits !== base.smoothingBits) {
    patch.smoothing = SMOOTHING_MODES[draft.smoothingBits]!;
    changes.push({ id: 'smoothing', label: t('draft.smoothing') });
  }
  if (draft.cpiDownshiftBits !== base.cpiDownshiftBits) {
    patch.cpiDownshift = CPI_DOWNSHIFT_MODES[draft.cpiDownshiftBits]!;
    changes.push({ id: 'cpiDownshift', label: t('draft.cpiDownshift') });
  }
  if (draft.motionSync !== base.motionSync) {
    patch.motionSync = draft.motionSync;
    changes.push({ id: 'motionSync', label: t('draft.motionSync') });
  }
  if (draft.cpiStageCount !== base.cpiStageCount) {
    patch.cpiStageCount = draft.cpiStageCount;
    changes.push({ id: 'cpiStageCount', label: t('draft.cpiStageCount') });
  }
  if (draft.activeStageIndex !== base.activeStageIndex) {
    patch.activeStageIndex = draft.activeStageIndex;
    changes.push({ id: 'activeStageIndex', label: t('draft.activeStageIndex') });
  }
  if (draft.angleTuning !== base.angleTuning) {
    patch.angleTuning = draft.angleTuning;
    changes.push({ id: 'angleTuning', label: t('draft.angleTuning') });
  }
  if (draft.forceMaxSensorFps !== base.forceMaxSensorFps) {
    patch.forceMaxSensorFps = draft.forceMaxSensorFps;
    changes.push({ id: 'forceMaxSensorFps', label: t('draft.forceMaxSensorFps') });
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
      changes.push({ id: `cpiStage${index}`, label: t('draft.cpiStage', { n: index + 1 }) });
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
          label: t('draft.buttonAction', {
            name: button.name,
            action: decodedButtonActionLabelKo(button.action),
          }),
        });
      }
    }
    if (button.slot <= 4) {
      const desiredControl = effectiveControlRaw(button);
      const baselineControlRaw = baseSlot.controlRaw ?? button.baseControlRaw;
      if (desiredControl !== baselineControlRaw) {
        if (button.slot <= 1 && button.spdtMode !== 'off') {
          slotPatch.control = { kind: 'spdt', mode: button.spdtMode };
          changes.push({
            id: `button${button.slot}.control`,
            label: t('draft.buttonSpdt', {
              name: button.name,
              mode: button.spdtMode === 'gx-safe' ? 'GX Safe' : 'GX Speed',
            }),
          });
        } else {
          slotPatch.control = { kind: 'multiclick', value: desiredControl };
          changes.push({
            id: `button${button.slot}.control`,
            label: t('draft.buttonMulticlick', { name: button.name, value: desiredControl }),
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
  const patch: { -readonly [K in keyof ConfigPatch]: ConfigPatch[K] } = {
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
  // Glass Mode locks polling to whichever rate the connected device actually uses;
  // omitting pollingHz keeps profiles portable across 4,000/8,000 Hz devices.
  if (draft.glassMode) delete patch.pollingHz;
  return patch as ConfigPatch;
}

/** True when this slot is the only physical slot carrying exact Left Click. */
export function isOnlyLeftClickSlot(draft: DriverDraft, slot: number): boolean {
  const exactSlots = draft.buttons
    .filter((button) => button.slot <= 4)
    .filter((button) => isExactLeftClick(actionBytesOf(button.action)));
  return exactSlots.length === 1 && exactSlots[0]?.slot === slot;
}

export function isCpiSectionDirty(base: DecodedConfig, draft: DriverDraft): boolean {
  if (draft.cpiStageCount !== base.cpiStageCount) return true;
  if (draft.activeStageIndex !== base.activeStageIndex) return true;
  return draft.stages.some((stage, index) => {
    const original = base.cpiStages[index];
    if (!original) return false;
    return stage.xySplit !== original.xySplit || stage.x !== original.x || stage.y !== original.y;
  });
}

export function isPollingSectionDirty(base: DecodedConfig, draft: DriverDraft): boolean {
  return (
    draft.pollingHz !== base.pollingHz ||
    draft.liftOffLedDisableOnLift !== base.liftOffLed.disableOnLift
  );
}

export function isSlotActionDirty(base: DecodedConfig, draft: DriverDraft, slot: number): boolean {
  const draftButton = draft.buttons.find((button) => button.slot === slot);
  const baseSlot = base.buttonSlots[slot];
  if (!draftButton || !baseSlot) return false;
  const next = actionBytesOf(draftButton.action, baseSlot.actionBytes);
  return next.length !== baseSlot.actionBytes.length || next.some((byte, index) => byte !== baseSlot.actionBytes[index]);
}

export function revertCpiSection(base: DecodedConfig, draft: DriverDraft): DriverDraft {
  const next = cloneDraft(draft);
  next.cpiStageCount = base.cpiStageCount;
  next.activeStageIndex = base.activeStageIndex;
  next.stages = base.cpiStages.map((stage) => ({ xySplit: stage.xySplit, x: stage.x, y: stage.y }));
  return next;
}

export function revertPollingSection(base: DecodedConfig, draft: DriverDraft): DriverDraft {
  const next = cloneDraft(draft);
  next.pollingHz = base.pollingHz;
  next.liftOffLedDisableOnLift = base.liftOffLed.disableOnLift;
  return next;
}

export function revertSlotAction(
  base: DecodedConfig,
  draft: DriverDraft,
  slot: number,
): DriverDraft {
  const baseSlot = base.buttonSlots[slot];
  if (!baseSlot) return draft;
  const next = cloneDraft(draft);
  next.buttons = next.buttons.map((button) =>
    button.slot === slot ? { ...button, action: cloneAction(baseSlot.actionDetail) } : button,
  );
  return next;
}
