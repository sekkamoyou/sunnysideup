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
      return '끄기 (Ripple Control Off)';
    case 'on':
      return '켜기 (Ripple Control On)';
    case 'force-off':
      return '강제 끄기';
    case 'force-off-fallback':
      return '강제 끄기 (예비값)';
  }
}

export function downshiftLabelKo(mode: CpiDownshiftMode): string {
  switch (mode) {
    case 'default':
      return '기본';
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
      return '읽기 헤더는 쓰기 프레임에 그대로 복사하지 않습니다.';
    case 'polling':
      return '8000 / divider로 계산하며, 실측값 0x01은 8,000 Hz입니다.';
    case 'filters':
      return 'bit0 슬램클릭, bit4 모션 지터. 나머지 비트는 보존합니다.';
    case 'unknown23':
      return '의미가 확인되지 않은 바이트라 원본 그대로 보존합니다.';
    case 'liftoffLed':
      return '비트 의미가 반전되어 있어 raw 0x01이 들었을 때 켜짐 유지입니다.';
    case 'lod':
      return '0.7–1.7 mm(0.1 mm 단위). 글래스 모드에서는 인덱스 0/1이 1.0/2.0 mm로 바뀝니다.';
    case 'angleSnapping':
      return '0이면 끔, 0이 아니면 켬.';
    case 'smoothingDownshift':
      return 'bits 1:0 스무딩, bits 3:2 CPI 다운시프트, bits 7:4 예약. 0x0A = 스무딩 강제 끄기 + 다운시프트 강제 끄기.';
    case 'motionSync':
      return '0이면 끔, 0이 아니면 켬.';
    case 'activeStage':
      return '0부터 시작하는 활성 CPI 단계 인덱스입니다.';
    case 'stageCount':
      return '활성화된 CPI 단계 수(1–4)입니다.';
    case 'ledRecords':
      return '펌웨어가 관리하는 CPI 표시등 레코드입니다. 값을 바꾸지 말고 보존합니다.';
    case 'cpiStages':
      return '단계별 5바이트 {X/Y 분리, X u16le, Y u16le}. 실측 1단계는 1600×1600입니다.';
    case 'buttons':
      return '앞 6바이트는 동작, 마지막 1바이트는 제어입니다. SPDT는 슬롯 0–1, 멀티클릭은 슬롯 0–4에만 의미가 있습니다.';
    case 'glassMode':
      return 'LOD 인덱스 0/1의 의미를 바꾸는 글래스 모드입니다.';
    case 'angleTuning':
      return '부호 있는 8비트 값(-127°–127°)입니다.';
    case 'forceMaxFps':
      return '최대 센서 FPS 고정 옵션입니다.';
    case 'multiclickAck':
      return '공식 도구의 멀티클릭 주의 확인 값으로, 원본 그대로 보존합니다.';
    case 'reservedTail':
      return '[131..1039] 예약 영역입니다. 실측 덤프에서는 모두 0이며 보존 대상입니다.';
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
