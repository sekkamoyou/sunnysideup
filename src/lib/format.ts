// SPDX-License-Identifier: MPL-2.0
/**
 * Display formatting helpers and Korean labels mapped from libyolk's single
 * source of truth field map / decoded config types.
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
    return new Intl.DateTimeFormat('ko-KR', {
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
    return new Intl.DateTimeFormat('ko-KR', {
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

export function yesNoKorean(value: boolean): string {
  return value ? '켬' : '끔';
}

export function onOffKorean(value: boolean): string {
  return value ? 'ON' : 'OFF';
}

const FIELD_LABEL_KO: Record<WiredFieldId, string> = {
  header: '프레임 헤더',
  polling: '폴링레이트',
  filters: '슬램클릭 · 모션 지터',
  unknown23: '미확인 바이트 [23]',
  liftoffLed: '리프트오프 LED',
  lod: 'LOD (이탈 거리)',
  angleSnapping: '앵글 스내핑',
  smoothingDownshift: '스무딩 · CPI 다운시프트',
  motionSync: '모션 싱크',
  activeStage: '활성 CPI 단계',
  stageCount: 'CPI 단계 수',
  ledRecords: 'LED 레코드 (보존)',
  cpiStages: 'CPI 단계 값',
  buttons: '버튼 테이블 (8 × 7B)',
  glassMode: '글래스 모드',
  angleTuning: '앵글 튜닝',
  forceMaxFps: '최대 센서 FPS 고정',
  multiclickAck: '멀티클릭 확인 (보존)',
  reservedTail: '예약 영역 (보존)',
};

export function fieldLabelKo(id: WiredFieldId): string {
  return FIELD_LABEL_KO[id];
}

export function fieldOffsetRange(field: WiredFieldDescriptor): string {
  if (field.length <= 1) return `[${field.offset}]`;
  return `[${field.offset}..${field.offset + field.length - 1}]`;
}

export function writePolicyLabelKo(field: WiredFieldDescriptor): string {
  return field.writePolicy === 'preserve' ? '보존' : '제어';
}

export function evidenceLabelKo(evidence: WiredFieldDescriptor['evidence']): string {
  switch (evidence) {
    case 'community':
      return '커뮤니티';
    case 'observed':
      return '실측 관찰';
    case 'write-verified':
      return '쓰기 검증';
  }
}

export function smoothingLabelKo(mode: SmoothingMode): string {
  switch (mode) {
    case 'off':
      return 'Ripple Control 끄기';
    case 'on':
      return 'Ripple Control 켜기';
    case 'force-off':
      return '강제 끄기';
    case 'force-off-fallback':
      return '강제 끄기 (기본 대체 · raw 3)';
  }
}

export function downshiftLabelKo(mode: CpiDownshiftMode): string {
  switch (mode) {
    case 'default':
      return '기본값';
    case 'medium-timer-only':
      return '중간 타이머만';
    case 'force-off':
      return '강제 끄기';
    case 'light-timer-only':
      return '짧은 타이머만';
  }
}

export function buttonActionLabelKo(action: ButtonActionName): string {
  switch (action) {
    case 'left-click':
      return '왼쪽 클릭';
    case 'right-click':
      return '오른쪽 클릭';
    case 'middle-click':
      return '휠 클릭';
    case 'forward':
      return '앞으로';
    case 'back':
      return '뒤로';
    case 'cpi-cycle':
      return 'CPI 순환 (숨김)';
    case 'wheel-up':
      return '휠 위';
    case 'wheel-down':
      return '휠 아래';
    case 'unknown':
      return '알 수 없음';
  }
}

export function buttonSlotNameKo(name: ButtonSlotName): string {
  switch (name) {
    case 'left':
      return '왼쪽 버튼';
    case 'right':
      return '오른쪽 버튼';
    case 'middle':
      return '휠 버튼';
    case 'forward':
      return '앞으로 버튼';
    case 'back':
      return '뒤로 버튼';
    case 'hidden-cpi-cycle':
      return '숨김 CPI 순환';
    case 'wheel-up':
      return '휠 위';
    case 'wheel-down':
      return '휠 아래';
  }
}

export function buttonControlLabelKo(control: ButtonControl): string {
  switch (control.kind) {
    case 'spdt':
      return control.mode === 'gx-speed' ? 'GX Speed' : 'GX Safe';
    case 'multiclick':
      return `멀티클릭 ${control.value}`;
    case 'preserved':
      return `보존 값 ${byteHex(control.raw)}`;
    case 'unknown':
      return `알 수 없음 ${byteHex(control.raw)}`;
  }
}

export function fieldCurrentValueKo(decoded: DecodedConfig, id: WiredFieldId): string {
  switch (id) {
    case 'header':
      return `${byteHex(decoded.headerReportId)} · 상태 ${byteHex(decoded.headerStatus)}`;
    case 'polling':
      return `${decoded.pollingHz.toLocaleString('ko-KR')} Hz (divider ${decoded.pollingDivider})`;
    case 'filters':
      return `슬램클릭 ${onOffKorean(decoded.slamclick)} · 모션 지터 ${onOffKorean(decoded.motionJitter)}`;
    case 'unknown23':
      return byteHex(decoded.unknown23);
    case 'liftoffLed':
      return decoded.liftOffLed.ledKeptOnDuringLift
        ? `들었을 때 켜짐 유지 (${byteHex(decoded.liftOffLedRaw)}, 반전 비트)`
        : `들었을 때 끔 (${byteHex(decoded.liftOffLedRaw)}, 반전 비트)`;
    case 'lod':
      return `${decoded.lodMm === null ? '알 수 없음' : `${decoded.lodMm.toFixed(1)} mm`} · 인덱스 ${decoded.lodIndex}${decoded.glassMode ? ' · 글래스 모드' : ''}`;
    case 'angleSnapping':
      return onOffKorean(decoded.angleSnapping);
    case 'smoothingDownshift':
      return `스무딩 ${smoothingLabelKo(decoded.smoothing)} · 다운시프트 ${downshiftLabelKo(decoded.cpiDownshift)} (${byteHex(decoded.byte27Raw)})`;
    case 'motionSync':
      return onOffKorean(decoded.motionSync);
    case 'activeStage':
      return `${decoded.activeStageIndex + 1}단계 (인덱스 ${decoded.activeStageIndex})`;
    case 'stageCount':
      return `${decoded.cpiStageCount}단계`;
    case 'ledRecords':
      return `${decoded.ledRecordsRaw.length}바이트 보존`;
    case 'cpiStages':
      return decoded.cpiStages
        .map(
          (stage) =>
            `${stage.index + 1}단계 ${stage.x}×${stage.y}${stage.xySplit ? ' (X/Y 분리)' : ''}${stage.active ? ' · 활성' : ''}`,
        )
        .join(' / ');
    case 'buttons':
      return `물리 5버튼 · 보존 슬롯 3개 · 왼쪽 클릭 ${decoded.warnings.leftClickPresent ? '확인' : '없음'}`;
    case 'glassMode':
      return onOffKorean(decoded.glassMode);
    case 'angleTuning':
      return `${decoded.angleTuning}°`;
    case 'forceMaxFps':
      return onOffKorean(decoded.forceMaxSensorFps);
    case 'multiclickAck':
      return `${byteHex(decoded.multiclickAck)} (보존)`;
    case 'reservedTail':
      return decoded.warnings.unknownReservedNonZeroOffsets.length === 0
        ? '비어 있음'
        : `0이 아닌 바이트 ${decoded.warnings.unknownReservedNonZeroOffsets.length}개`;
  }
}

export function fieldNoteKo(field: WiredFieldDescriptor): string {
  switch (field.id) {
    case 'header':
      return '읽기 헤더는 쓰기 프레임에 그대로 복사하지 않아요.';
    case 'polling':
      return '8000 / divider로 계산해요. 실측값 0x01은 8,000 Hz예요.';
    case 'filters':
      return 'bit0 슬램클릭, bit4 모션 지터. 나머지 비트는 보존해요.';
    case 'unknown23':
      return '의미가 확인되지 않은 바이트라 원본 그대로 보존해요.';
    case 'liftoffLed':
      return '비트 의미가 반전되어 있어 raw 0x01이 들었을 때 켜짐 유지예요.';
    case 'lod':
      return '0.7–1.7 mm(0.1 mm 단위). 글래스 모드에서는 인덱스 0/1이 1.0/2.0 mm로 바뀝니다.';
    case 'angleSnapping':
      return '0이면 끔, 0이 아니면 켬.';
    case 'smoothingDownshift':
      return 'bits 1:0 스무딩, bits 3:2 CPI 다운시프트, bits 7:4 예약. 0x0A = 스무딩 강제 끄기 + 다운시프트 강제 끄기.';
    case 'motionSync':
      return '0이면 끔, 0이 아니면 켬.';
    case 'activeStage':
      return '0부터 시작하는 활성 CPI 단계 인덱스예요.';
    case 'stageCount':
      return '활성화된 CPI 단계 수(1–4)예요.';
    case 'ledRecords':
      return '펌웨어가 관리하는 CPI 표시등 레코드예요. 값을 바꾸지 말고 보존해요.';
    case 'cpiStages':
      return '단계별 5바이트 {X/Y 분리, X u16le, Y u16le}. 실측 1단계는 1600×1600이에요.';
    case 'buttons':
      return '앞 6바이트는 동작, 마지막 1바이트는 제어예요. SPDT는 슬롯 0–1, 멀티클릭은 슬롯 0–4에만 의미가 있어요.';
    case 'glassMode':
      return 'LOD 인덱스 0/1의 의미를 바꾸는 글래스 모드예요.';
    case 'angleTuning':
      return '부호 있는 8비트 값(-127°–127°)이에요.';
    case 'forceMaxFps':
      return '최대 센서 FPS 고정 옵션이에요.';
    case 'multiclickAck':
      return '공식 도구의 멀티클릭 주의 확인 값이라 원본 그대로 보존해요.';
    case 'reservedTail':
      return '[131..1039] 예약 영역이에요. 실측 덤프에서는 모두 0이고 보존 대상이에요.';
  }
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
  return KEY_LABELS[keyCode] ?? `키 0x${keyCode.toString(16).toUpperCase().padStart(2, '0')}`;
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
      return '좌클릭';
    case 1:
      return '우클릭';
    case 2:
      return '휠 클릭';
    case 3:
      return '앞으로';
    case 4:
      return '뒤로';
    case 5:
      return '숨김 CPI 순환';
    case 6:
      return '휠 위로';
    case 7:
      return '휠 아래로';
    default:
      return `슬롯 ${slot}`;
  }
}

export function decodedButtonActionLabelKo(action: DecodedButtonAction | EditableButtonAction): string {
  switch (action.type) {
    case 'mouse':
      switch (action.button) {
        case 'left':
          return '좌클릭';
        case 'right':
          return '우클릭';
        case 'middle':
          return '휠 클릭';
        case 'forward':
          return '앞으로';
        case 'back':
          return '뒤로';
      }
      return '알 수 없음';
    case 'scroll':
      return action.direction === 'up' ? '휠 위로' : '휠 아래로';
    case 'keyboard':
      return `${modifiersLabelKo(action.modifiers)}${keyCodeLabelKo(action.keyCode)}`;
    case 'cpi-loop':
      return 'CPI 전환';
    case 'fixed-cpi':
      return action.x === action.y
        ? `고정 CPI ${action.x.toLocaleString('ko-KR')}`
        : `고정 CPI ${action.x.toLocaleString('ko-KR')} × ${action.y.toLocaleString('ko-KR')}`;
    case 'media':
      switch (action.key) {
        case 'play-pause':
          return '재생 · 일시정지';
        case 'next-track':
          return '다음 곡';
        case 'prev-track':
          return '이전 곡';
        case 'mute':
          return '음소거';
        case 'volume-up':
          return '볼륨 올리기';
        case 'volume-down':
          return '볼륨 내리기';
      }
      return '미디어 키';
    case 'system':
      return action.action === 'browser-home' ? '브라우저 홈' : '파일 탐색기';
    case 'disabled':
      return '사용 안 함';
    case 'raw':
      return `알 수 없는 동작 · ${action.raw.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ')}`;
  }
}

export function conflictFieldLabelKo(field: string): string {
  if (field === '*') return '전체 설정';
  if (field.startsWith('buttonSlot')) {
    const match = /^buttonSlot(\d+)\.(action|control)$/.exec(field);
    if (match) {
      const slot = Number(match[1]);
      return `${buttonSlotShortLabelKo(slot)} ${match[2] === 'action' ? '매핑' : '제어'}`;
    }
  }
  if (field.startsWith('cpiStage')) {
    const stageMatch = /^cpiStage:(\d+)$/.exec(field);
    if (stageMatch) return `CPI ${Number(stageMatch[1]) + 1}단계`;
    const match = /^cpiStage(\d+)\.(xySplit|x|y)$/.exec(field);
    if (match) {
      const label = match[2] === 'xySplit' ? 'X/Y 분리' : match[2] === 'x' ? 'X' : 'Y';
      return `CPI ${Number(match[1]) + 1}단계 ${label}`;
    }
  }
  switch (field) {
    case 'polling':
      return '폴링레이트';
    case 'lod':
      return '리프트오프 거리';
    case 'glassMode':
      return '글래스 모드';
    case 'slamclick':
      return '슬램클릭 필터';
    case 'motionJitter':
      return '모션 지터 필터';
    case 'liftOffLed':
      return '리프트오프 시 LED 끄기';
    case 'angleSnapping':
      return '앵글 스냅핑';
    case 'smoothing':
      return '스무딩';
    case 'cpiDownshift':
      return 'CPI 다운시프트';
    case 'motionSync':
      return '모션 싱크';
    case 'activeStage':
      return '활성 CPI 단계';
    case 'stageCount':
      return 'CPI 단계 수';
    case 'angleTuning':
      return '센서 각도 보정';
    case 'forceMaxSensorFps':
      return '최대 센서 FPS 유지';
    default:
      return field;
  }
}
