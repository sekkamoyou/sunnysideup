// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import { errorTitleKo, factoryResetOutcomeNotice, restoreOutcomeNotice } from './errors.js';

describe('error copy & restore outcome notices', () => {
  it('uses the audited Korean titles', () => {
    expect(errorTitleKo('POISONED')).toBe('연결을 안전하게 멈췄어요');
    expect(errorTitleKo('PERMISSION_DENIED')).toBe('마우스 연결 권한이 거부됐어요');
    expect(errorTitleKo('BAD_FRAME')).toBe('마우스 응답을 읽지 못했어요');
    expect(errorTitleKo('STALE_GENERATION')).toBe('이전 연결 응답을 건너뛰었어요');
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
    expect(mismatch.message).toContain('달라요');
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
    expect(verified).toEqual({ tone: 'ok', message: '마우스를 공장 초기 상태로 되돌렸어요.' });
    const reloaded = factoryResetOutcomeNotice({
      outcome: 'reloaded-unverified',
      preservedAreaDiffs: [],
    });
    expect(reloaded).toEqual({
      tone: 'info',
      message: '초기화 명령을 보낸 뒤 마우스 설정을 다시 읽어왔어요.',
    });
    const mismatch = factoryResetOutcomeNotice({
      outcome: 'verify-mismatch',
      preservedAreaDiffs: [],
    });
    expect(mismatch.tone).toBe('warn');
    expect(mismatch.message).toBe(
      '초기화 후 마우스 설정이 기대한 초기값과 달라요. 진단 도구에서 확인해 주세요.',
    );
    const preserved = factoryResetOutcomeNotice({
      outcome: 'verify-mismatch',
      preservedAreaDiffs: [{ offset: 23, field: 'unknown23', expected: 0, actual: 1 }],
    });
    expect(preserved.tone).toBe('danger');
  });
});
