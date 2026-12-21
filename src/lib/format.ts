// SPDX-License-Identifier: MPL-2.0
/**
 * Display formatting helpers and localized labels mapped from libyolk's
 * single source of truth field map / decoded config types.
 */
import {
  WIRED_8K_FIELD_MAP,
  type ButtonActionName,
  type ButtonControl,
  type ButtonSlotName,
  type CpiDownshiftMode,
  type DecodedConfig,
  type SmoothingMode,
  type WiredFieldDescriptor,
  type WiredFieldId,
  type DecodedButtonAction,
  type EditableButtonAction,
} from 'libyolk';
import { formatNumber, getLocale, localeTag, t, type MessageKey } from './i18n.js';

export function bytesToHex(bytes: ArrayLike<number>, separator = ' ', uppercase = true): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    const hex = ((bytes[i] ?? 0) & 0xff).toString(16).padStart(2, '0');
    parts.push(uppercase ? hex.toUpperCase() : hex);
  }
  return parts.join(separator);
}

export function byteHex(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `0x${(value & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}

export function offsetLabel(offset: number): string {
  return `0x${offset.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function formatTime(ms: number): string {
  try {
    return new Intl.DateTimeFormat(localeTag(), {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString();
  }
}

export function formatDateTime(ms: number): string {
  try {
    return new Intl.DateTimeFormat(localeTag(), {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString();
  }
}

/** Formats a backup timestamp as YYYY-MM-DD HH:mm in Korean, locale date in English. */
export function formatBackupDate(ms: number): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return t('common.none');
  if (getLocale() === 'ko') {
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
  try {
    return new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function yesNoKorean(value: boolean): string {
  return value ? t('format.yesOn') : t('format.yesOff');
}

export function onOffKorean(value: boolean): string {
  return value ? 'ON' : 'OFF';
}

export function fieldLabelKo(id: WiredFieldId): string {
  return t(`field.${id}` as MessageKey);
}

export function fieldOffsetRange(field: WiredFieldDescriptor): string {
  if (field.length <= 1) return `[${field.offset}]`;
  return `[${field.offset}..${field.offset + field.length - 1}]`;
}

export function writePolicyLabelKo(field: WiredFieldDescriptor): string {
  return field.writePolicy === 'preserve' ? t('policy.preserve') : t('policy.control');
}

export function evidenceLabelKo(evidence: WiredFieldDescriptor['evidence']): string {
  switch (evidence) {
    case 'community':
      return t('evidence.community');
    case 'observed':
      return t('evidence.observed');
    case 'write-verified':
      return t('evidence.verified');
  }
}

export function smoothingLabelKo(mode: SmoothingMode): string {
  switch (mode) {
    case 'off':
      return t('smoothing.off');
    case 'on':
      return t('smoothing.on');
    case 'force-off':
      return t('smoothing.force-off');
    case 'force-off-fallback':
      return t('smoothing.fallback');
  }
}

export function downshiftLabelKo(mode: CpiDownshiftMode): string {
  switch (mode) {
    case 'default':
      return t('downshift.default');
    case 'medium-timer-only':
      return t('downshift.medium');
    case 'force-off':
      return t('downshift.force-off');
    case 'light-timer-only':
      return t('downshift.light');
  }
}

export function buttonActionLabelKo(action: ButtonActionName): string {
  switch (action) {
    case 'left-click':
      return t('buttonAction.leftClick');
    case 'right-click':
      return t('buttonAction.rightClick');
    case 'middle-click':
      return t('buttonAction.middleClick');
    case 'forward':
      return t('buttonAction.forward');
    case 'back':
      return t('buttonAction.back');
    case 'cpi-cycle':
      return t('buttonAction.cpiCycle');
    case 'wheel-up':
      return t('buttonAction.wheelUp');
    case 'wheel-down':
      return t('buttonAction.wheelDown');
    case 'unknown':
      return t('buttonAction.unknown');
  }
}

export function buttonSlotNameKo(name: ButtonSlotName): string {
  switch (name) {
    case 'left':
      return t('buttonSlot.left');
    case 'right':
      return t('buttonSlot.right');
    case 'middle':
      return t('buttonSlot.middle');
    case 'forward':
      return t('buttonSlot.forward');
    case 'back':
      return t('buttonSlot.back');
    case 'hidden-cpi-cycle':
      return t('buttonSlot.hiddenCpi');
    case 'wheel-up':
      return t('buttonSlot.wheelUp');
    case 'wheel-down':
      return t('buttonSlot.wheelDown');
  }
}

export function buttonControlLabelKo(control: ButtonControl): string {
  switch (control.kind) {
    case 'spdt':
      return t('buttonControl.spdt', { mode: control.mode === 'gx-speed' ? 'GX Speed' : 'GX Safe' });
    case 'multiclick':
      return t('buttonControl.multiclick', { value: control.value });
    case 'preserved':
      return t('buttonControl.preserved', { raw: byteHex(control.raw) });
    case 'unknown':
      return t('buttonControl.unknown', { raw: byteHex(control.raw) });
  }
}

export function fieldCurrentValueKo(decoded: DecodedConfig, id: WiredFieldId): string {
  switch (id) {
    case 'header':
      return t('fieldValue.header', {
        reportId: byteHex(decoded.headerReportId),
        status: byteHex(decoded.headerStatus),
      });
    case 'polling':
      return t('fieldValue.polling', {
        hz: formatNumber(decoded.pollingHz),
        divider: decoded.pollingDivider,
      });
    case 'filters':
      return t('fieldValue.filters', {
        slamclick: onOffKorean(decoded.slamclick),
        jitter: onOffKorean(decoded.motionJitter),
      });
    case 'unknown23':
      return byteHex(decoded.unknown23);
    case 'liftoffLed':
      return decoded.liftOffLed.ledKeptOnDuringLift
        ? t('fieldValue.liftoffKept', { raw: byteHex(decoded.liftOffLedRaw) })
        : t('fieldValue.liftoffOff', { raw: byteHex(decoded.liftOffLedRaw) });
    case 'lod': {
      const lod =
        decoded.lodMm === null
          ? t('fieldValue.lodUnknown')
          : `${decoded.lodMm.toFixed(1)} mm`;
      const glass = decoded.glassMode ? t('fieldValue.glassSuffix') : '';
      return t('fieldValue.lod', { lod, index: decoded.lodIndex, glass });
    }
    case 'angleSnapping':
      return onOffKorean(decoded.angleSnapping);
    case 'smoothingDownshift':
      return t('fieldValue.smoothingDownshift', {
        smoothing: smoothingLabelKo(decoded.smoothing),
        downshift: downshiftLabelKo(decoded.cpiDownshift),
        raw: byteHex(decoded.byte27Raw),
      });
    case 'motionSync':
      return onOffKorean(decoded.motionSync);
    case 'activeStage':
      return t('fieldValue.activeStage', {
        n: decoded.activeStageIndex + 1,
        index: decoded.activeStageIndex,
      });
    case 'stageCount':
      return t('fieldValue.stageCount', { count: decoded.cpiStageCount });
    case 'ledRecords':
      return t('fieldValue.ledRecords', { count: decoded.ledRecordsRaw.length });
    case 'cpiStages':
      return decoded.cpiStages
        .map((stage) =>
          t('fieldValue.cpiStageItem', {
            n: stage.index + 1,
            x: stage.x,
            y: stage.y,
            split: stage.xySplit ? t('fieldValue.cpiSplit') : '',
            active: stage.active ? t('fieldValue.cpiActive') : '',
          }),
        )
        .join(' / ');
    case 'buttons': {
      const leftClick = decoded.warnings.leftClickPresent
        ? t('fieldValue.present')
        : t('fieldValue.missing');
      return t('fieldValue.buttons', { leftClick });
    }
    case 'glassMode':
      return onOffKorean(decoded.glassMode);
    case 'angleTuning':
      return `${decoded.angleTuning}°`;
    case 'forceMaxFps':
      return onOffKorean(decoded.forceMaxSensorFps);
    case 'multiclickAck':
      return t('fieldValue.multiclickAck', { raw: byteHex(decoded.multiclickAck) });
    case 'reservedTail':
      return decoded.warnings.unknownReservedNonZeroOffsets.length === 0
        ? t('fieldValue.reservedEmpty')
        : t('fieldValue.reservedNonZero', {
            count: decoded.warnings.unknownReservedNonZeroOffsets.length,
          });
  }
}

export function fieldNoteKo(field: WiredFieldDescriptor): string {
  return t(`fieldNote.${field.id}` as MessageKey);
}

export function allFieldDescriptors(): readonly WiredFieldDescriptor[] {
  return WIRED_8K_FIELD_MAP;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const digest = await subtle.digest('SHA-256', bytes.slice());
    return bytesToHex(new Uint8Array(digest), '', true);
  } catch {
    return null;
  }
}

export function formatFirmwareVersion(firmwareRaw: number): string {
  const major = (firmwareRaw >> 8) & 0xff;
  const minor = firmwareRaw & 0xff;
  return `V${major}.${minor.toString(16).toUpperCase().padStart(2, '0')}`;
}

const KEY_LABELS: Readonly<Record<number, string>> = (() => {
  const map: Record<number, string> = {};
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let i = 0; i < letters.length; i += 1) map[0x04 + i] = letters[i] as string;
  const digits = '1234567890';
  for (let i = 0; i < digits.length; i += 1) map[0x1e + i] = digits[i] as string;
  Object.assign(map, {
    0x28: 'Enter',
    0x29: 'Esc',
    0x2a: 'Backspace',
    0x2b: 'Tab',
    0x2c: 'Space',
    0x2d: '-',
    0x2e: '=',
    0x2f: '[',
    0x30: ']',
    0x31: '\\',
    0x32: ';',
    0x33: "'",
    0x34: '`',
    0x35: ',',
    0x36: '.',
    0x37: '/',
    0x39: 'CapsLock',
    0x46: 'PrintScreen',
    0x47: 'ScrollLock',
    0x48: 'Pause',
    0x49: 'Insert',
    0x4a: 'Home',
    0x4b: 'PageUp',
    0x4c: 'Delete',
    0x4d: 'End',
    0x4e: 'PageDown',
    0x4f: 'Right',
    0x50: 'Left',
    0x51: 'Down',
    0x52: 'Up',
    0x58: 'Num 0',
    0x59: 'Num 1',
    0x5a: 'Num 2',
    0x5b: 'Num 3',
    0x5c: 'Num 4',
    0x5d: 'Num 5',
    0x5e: 'Num 6',
    0x5f: 'Num 7',
    0x60: 'Num 8',
    0x61: 'Num 9',
    0x62: 'Num Enter',
  });
  for (let i = 1; i <= 12; i += 1) map[0x39 + i] = `F${i}`;
  return map;
})();

export function keyCodeLabelKo(keyCode: number): string {
  if (keyCode >= 0x3a && keyCode <= 0x45) return `F${keyCode - 0x39}`;
  return (
    KEY_LABELS[keyCode] ??
    t('keyCode.unknown', { hex: `0x${keyCode.toString(16).toUpperCase().padStart(2, '0')}` })
  );
}

export function modifiersLabelKo(
  modifiers: { ctrl?: boolean; shift?: boolean; alt?: boolean; win?: boolean } | undefined,
): string {
  if (!modifiers) return '';
  const parts: string[] = [];
  if (modifiers.ctrl) parts.push('Ctrl');
  if (modifiers.shift) parts.push('Shift');
  if (modifiers.alt) parts.push('Alt');
  if (modifiers.win) parts.push('Win');
  return parts.length > 0 ? `${parts.join(' + ')} + ` : '';
}

export function buttonSlotShortLabelKo(slot: number): string {
  switch (slot) {
    case 0:
      return t('slotShort.left');
    case 1:
      return t('slotShort.right');
    case 2:
      return t('slotShort.middle');
    case 3:
      return t('slotShort.forward');
    case 4:
      return t('slotShort.back');
    case 5:
      return t('slotShort.hiddenCpi');
    case 6:
      return t('slotShort.wheelUp');
    case 7:
      return t('slotShort.wheelDown');
    default:
      return t('slotShort.fallback', { slot });
  }
}

/** Physical callout labels used by the v5.8 button diagram. */
export function buttonSlotCalloutLabelKo(slot: number): string {
  switch (slot) {
    case 0:
      return t('callout.leftMain');
    case 1:
      return t('callout.rightMain');
    case 2:
      return t('callout.wheelPress');
    case 3:
      return t('callout.sideFront');
    case 4:
      return t('callout.sideBack');
    case 6:
      return t('callout.wheelUp');
    case 7:
      return t('callout.wheelDown');
    default:
      return buttonSlotShortLabelKo(slot);
  }
}

export function decodedButtonActionLabelKo(action: DecodedButtonAction | EditableButtonAction): string {
  switch (action.type) {
    case 'mouse':
      switch (action.button) {
        case 'left':
          return t('action.mouse.left');
        case 'right':
          return t('action.mouse.right');
        case 'middle':
          return t('action.mouse.middle');
        case 'forward':
          return t('action.mouse.forward');
        case 'back':
          return t('action.mouse.back');
      }
      return t('common.unknown');
    case 'scroll':
      return action.direction === 'up' ? t('action.scroll.up') : t('action.scroll.down');
    case 'keyboard':
      return `${modifiersLabelKo(action.modifiers)}${keyCodeLabelKo(action.keyCode)}`;
    case 'cpi-loop':
      return t('action.cpi.loop');
    case 'fixed-cpi':
      return action.x === action.y
        ? t('action.cpi.fixed', { x: formatNumber(action.x) })
        : t('action.cpi.fixedSplit', { x: formatNumber(action.x), y: formatNumber(action.y) });
    case 'media':
      switch (action.key) {
        case 'play-pause':
          return t('action.media.playPause');
        case 'next-track':
          return t('action.media.next');
        case 'prev-track':
          return t('action.media.prev');
        case 'mute':
          return t('action.media.mute');
        case 'volume-up':
          return t('action.media.volumeUp');
        case 'volume-down':
          return t('action.media.volumeDown');
      }
      return t('action.media.fallback');
    case 'system':
      return action.action === 'browser-home' ? t('action.system.home') : t('action.system.explorer');
    case 'disabled':
      return t('action.disabled');
    case 'raw':
      return t('action.raw', {
        bytes: action.raw.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' '),
      });
  }
}

export function conflictFieldLabelKo(field: string): string {
  if (field === '*') return t('conflict.labelAll');
  if (field.startsWith('buttonSlot')) {
    const match = /^buttonSlot(\d+)\.(action|control)$/.exec(field);
    if (match) {
      const slot = buttonSlotShortLabelKo(Number(match[1]));
      return match[2] === 'action'
        ? t('conflict.buttonAction', { slot })
        : t('conflict.buttonControl', { slot });
    }
  }
  if (field.startsWith('cpiStage')) {
    const stageMatch = /^cpiStage:(\d+)$/.exec(field);
    if (stageMatch) return t('conflict.cpiStage', { n: Number(stageMatch[1]) + 1 });
    const match = /^cpiStage(\d+)\.(xySplit|x|y)$/.exec(field);
    if (match) {
      const label = match[2] === 'xySplit' ? 'X/Y' : match[2] === 'x' ? 'X' : 'Y';
      return t('conflict.cpiStageAxis', { n: Number(match[1]) + 1, label });
    }
  }
  switch (field) {
    case 'polling':
      return t('conflict.polling');
    case 'lod':
      return t('conflict.lod');
    case 'glassMode':
      return t('conflict.glassMode');
    case 'slamclick':
      return t('conflict.slamclick');
    case 'motionJitter':
      return t('conflict.motionJitter');
    case 'liftOffLed':
      return t('conflict.liftOffLed');
    case 'angleSnapping':
      return t('conflict.angleSnapping');
    case 'smoothing':
      return t('conflict.smoothing');
    case 'cpiDownshift':
      return t('conflict.cpiDownshift');
    case 'motionSync':
      return t('conflict.motionSync');
    case 'activeStage':
      return t('conflict.activeStage');
    case 'stageCount':
      return t('conflict.stageCount');
    case 'angleTuning':
      return t('conflict.angleTuning');
    case 'forceMaxSensorFps':
      return t('conflict.forceMaxSensorFps');
    default:
      return field;
  }
}
