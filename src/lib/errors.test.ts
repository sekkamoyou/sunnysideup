// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { setLocale } from './i18n.js';
import { errorTitleKo, factoryResetOutcomeNotice, restoreOutcomeNotice } from './errors.js';

beforeEach(() => {
  setLocale('ko');
});

afterEach(() => {
  setLocale(null);
});

describe('error copy & restore outcome notices', () => {
  it('uses the audited Korean titles', () => {
    expect(errorTitleKo('POISONED')).toBe('연결 안전 중지');
    expect(errorTitleKo('PERMISSION_DENIED')).toBe('마우스 연결 권한 거부');
    expect(errorTitleKo('BAD_FRAME')).toBe('마우스 응답 읽기 실패');
    expect(errorTitleKo('STALE_GENERATION')).toBe('이전 연결 응답 무시됨');
  });

  it('never treats restore verify-mismatch as success and warns on preserved diffs', () => {
    const base = {
      outcome: 'verify-mismatch' as const,
      requestedFieldDiffs: [],
      knownNormalizations: [],
      preservedAreaDiffs: [],
    };
    expect(restoreOutcomeNotice({ ...base, outcome: 'verified' }).tone).toBe('ok');
    expect(restoreOutcomeNotice({ ...base, outcome: 'no-op' }).tone).toBe('info');
    const mismatch = restoreOutcomeNotice({
      ...base,
      requestedFieldDiffs: [{ offset: 21, field: 'polling', expected: 2, actual: 1 }],
    });
    expect(mismatch.tone).toBe('warn');
    expect(mismatch.message).toContain('불일치');
    const preserved = restoreOutcomeNotice({
      ...base,
      preservedAreaDiffs: [{ offset: 23, field: 'unknown23', expected: 0, actual: 1 }],
    });
    expect(preserved.tone).toBe('danger');
    expect(preserved.message).toContain('보존 영역');
  });
});


describe('factory reset outcome notices', () => {
  it('maps verified / reloaded-unverified / verify-mismatch honestly', () => {
    const verified = factoryResetOutcomeNotice({ outcome: 'verified', preservedAreaDiffs: [] });
    expect(verified).toEqual({ tone: 'ok', message: '공장 초기화 완료' });
    const reloaded = factoryResetOutcomeNotice({
      outcome: 'reloaded-unverified',
      preservedAreaDiffs: [],
    });
    expect(reloaded).toEqual({
      tone: 'info',
      message: '초기화 명령 전송 후 설정 다시 읽음',
    });
    const mismatch = factoryResetOutcomeNotice({
      outcome: 'verify-mismatch',
      preservedAreaDiffs: [],
    });
    expect(mismatch.tone).toBe('warn');
    expect(mismatch.message).toBe(
      '초기화 후 설정이 예상 초기값과 다름. 진단 도구에서 확인',
    );
    const preserved = factoryResetOutcomeNotice({
      outcome: 'verify-mismatch',
      preservedAreaDiffs: [{ offset: 23, field: 'unknown23', expected: 0, actual: 1 }],
    });
    expect(preserved.tone).toBe('danger');
  });
});
