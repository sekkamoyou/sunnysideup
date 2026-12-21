// SPDX-License-Identifier: MPL-2.0
import type { ApplyConfigResult, FactoryResetResult } from 'libyolk';

export function errorTitleKo(code: string): string {
  switch (code) {
    case 'TIMEOUT':
      return '응답 시간이 초과됐어요';
    case 'POISONED':
      return '연결을 안전하게 멈췄어요';
    case 'BUSY_EXHAUSTED':
      return '기기 응답이 늦어지고 있어요';
    case 'UNSUPPORTED_DEVICE':
      return '지원하지 않는 기기예요';
    case 'PERMISSION_DENIED':
      return '마우스 연결 권한이 거부됐어요';
    case 'DISCONNECTED':
      return '기기 연결이 끊어졌어요';
    case 'ABORTED':
      return '작업을 취소했어요';
    case 'BAD_FRAME':
      return '마우스 응답을 읽지 못했어요';
    case 'STALE_GENERATION':
      return '이전 연결 응답을 건너뛰었어요';
    case 'NOT_CONNECTED':
      return '연결된 마우스가 없어요';
    case 'CONFLICT':
      return '마우스 설정이 그사이 바뀌었어요';
    case 'COMMIT_UNKNOWN':
      return '적용 결과를 확인하지 못했어요';
    case 'UNSUPPORTED_WRITE':
      return '지금은 쓰기를 할 수 없어요';
    case 'INVALID_ARGUMENT':
      return '설정 값을 확인해 주세요';
    default:
      return '작업을 마치지 못했어요';
  }
}

export function errorHintKo(code: string): string {
  switch (code) {
    case 'TIMEOUT':
    case 'POISONED':
      return '연결을 끊고 다시 연결해 주세요.';
    case 'BUSY_EXHAUSTED':
      return '공식 설정 도구가 열려 있다면 닫은 뒤 다시 읽어 보세요.';
    case 'UNSUPPORTED_DEVICE':
      return 'OP1 8K v2(VID 3367, PID 1978)를 선택했는지 확인해 주세요.';
    case 'PERMISSION_DENIED':
      return '브라우저의 HID 권한을 허용한 뒤 마우스 연결을 다시 눌러 주세요.';
    case 'DISCONNECTED':
      return 'USB를 다시 연결하고 마우스 연결을 눌러 주세요.';
    case 'ABORTED':
    case 'STALE_GENERATION':
      return '다시 시도해 주세요.';
    case 'BAD_FRAME':
      return '기기 응답이 손상됐거나 지원하지 않는 형식이에요. 연결을 끊고 다시 읽어 보세요.';
    case 'NOT_CONNECTED':
      return '마우스를 연결하거나 가상 기기로 미리보기를 열어 주세요.';
    case 'COMMIT_UNKNOWN':
      return '마우스에서 다시 읽어 실제 설정을 확인한 뒤 다시 적용해 주세요.';
    case 'UNSUPPORTED_WRITE':
      return '실물 마우스는 읽기 전용 미리보기 모드예요. 가상 기기에서 먼저 체험해 볼 수 있어요.';
    default:
      return '잠시 후 다시 시도하거나 가상 기기로 전환해 주세요.';
  }
}

export function applyErrorToastMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') {
      return `${errorTitleKo(code)}. ${errorHintKo(code)}`;
    }
  }
  return error instanceof Error ? error.message : String(error);
}


export interface RestoreOutcomeNotice {
  readonly tone: 'ok' | 'info' | 'warn' | 'danger';
  readonly message: string;
}

/** Restore must never report verify-mismatch as success. */
export function restoreOutcomeNotice(
  result: Pick<
    ApplyConfigResult,
    'outcome' | 'requestedFieldDiffs' | 'knownNormalizations' | 'preservedAreaDiffs'
  >,
): RestoreOutcomeNotice {
  if (result.outcome === 'verified') {
    return { tone: 'ok', message: '백업 설정을 마우스에 복원했어요.' };
  }
  if (result.outcome === 'no-op') {
    return { tone: 'info', message: '이미 백업과 같은 설정이에요.' };
  }
  if (result.preservedAreaDiffs.length > 0) {
    return {
      tone: 'danger',
      message: `복원 후 보존 영역 ${result.preservedAreaDiffs.length}곳이 달라요. 마우스에서 다시 읽어 확인해 주세요.`,
    };
  }
  return {
    tone: 'warn',
    message: '복원 후 일부 값이 달라요. 마우스에서 다시 읽어 확인해 주세요.',
  };
}


/** Honest factory-reset outcome toast mapping. */
export function factoryResetOutcomeNotice(
  result: Pick<FactoryResetResult, 'outcome' | 'preservedAreaDiffs'>,
): RestoreOutcomeNotice {
  if (result.outcome === 'verified') {
    return { tone: 'ok', message: '마우스를 공장 초기 상태로 되돌렸어요.' };
  }
  if (result.outcome === 'reloaded-unverified') {
    return {
      tone: 'info',
      message: '초기화 명령을 보낸 뒤 마우스 설정을 다시 읽어왔어요.',
    };
  }
  return {
    tone: result.preservedAreaDiffs.length > 0 ? 'danger' : 'warn',
    message: '초기화 후 마우스 설정이 기대한 초기값과 달라요. 진단 도구에서 확인해 주세요.',
  };
}
