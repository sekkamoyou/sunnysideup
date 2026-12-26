// SPDX-License-Identifier: MPL-2.0
import { afterEach, describe, expect, it } from 'vitest';
import { formatBackupDate, formatDateTime, formatTime } from './format.js';
import { detectLocale, formatNumber, getLocale, setLocale, t } from './i18n.js';

afterEach(() => {
  setLocale(null);
});

describe('locale detection', () => {
  it('uses navigator.language first and falls back to navigator.languages[0] only when absent', () => {
    expect(detectLocale({ language: 'ko-KR', languages: ['en-US'] })).toBe('ko');
    expect(detectLocale({ language: 'KO', languages: ['en-US'] })).toBe('ko');
    expect(detectLocale({ language: 'ko', languages: ['en-US'] })).toBe('ko');
    expect(detectLocale({ language: 'en-US', languages: ['ko-KR'] })).toBe('en');
    expect(detectLocale({ language: null, languages: ['ko-KR', 'en-US'] })).toBe('ko');
    expect(detectLocale({ language: '', languages: ['ko-KR'] })).toBe('ko');
    expect(detectLocale({ language: null, languages: [] })).toBe('en');
    expect(detectLocale(null)).toBe('en');
  });

  it('treats only ko and ko-* as Korean and everything else as English', () => {
    expect(detectLocale({ language: 'ko-KR' })).toBe('ko');
    expect(detectLocale({ language: 'ko-Kore-KR' })).toBe('ko');
    expect(detectLocale({ language: 'ko' })).toBe('ko');
    expect(detectLocale({ language: 'kok-IN' })).toBe('en');
    expect(detectLocale({ language: 'en-US' })).toBe('en');
    expect(detectLocale({ language: 'ja-JP' })).toBe('en');
    expect(detectLocale({ language: '' })).toBe('en');
  });
});

describe('catalog and locale-aware formatting', () => {
  it('switches between Korean and English catalogs', () => {
    setLocale('ko');
    expect(getLocale()).toBe('ko');
    expect(t('app.title')).toBe('SunnySideUp');
    expect(t('header.discard')).toBe('변경 취소');
    expect(t('perf.stageSelectAria', { n: 2 })).toBe('2번 선택');
    expect(t('perf.countLegend')).toBe('활성 슬롯');
    expect(t('perf.countAria', { n: 3 })).toBe('활성 CPI 슬롯 3');
    expect(t('perf.unused')).toBe('비활성');
    expect(t('draft.cpiStageCount')).toBe('활성 CPI 슬롯');
    expect(t('field.stageCount')).toBe('활성 CPI 슬롯');
    expect(t('conflict.stageCount')).toBe('활성 CPI 슬롯');
    expect(t('menu.build')).toBe('빌드');

    setLocale('en');
    expect(getLocale()).toBe('en');
    expect(t('app.title')).toBe('SunnySideUp');
    expect(t('app.description')).toBe('SunnySideUp');
    expect(t('header.discard')).toBe('Discard');
    expect(t('perf.stageSelectAria', { n: 2 })).toBe('Select #2');
    expect(t('header.modeVirtualShort')).toBe('Virtual');
    expect(t('perf.countLegend')).toBe('Active slots');
    expect(t('perf.countAria', { n: 3 })).toBe('Active CPI slots 3');
    expect(t('perf.unused')).toBe('Inactive');
    expect(t('draft.cpiStageCount')).toBe('Active CPI slots');
    expect(t('field.stageCount')).toBe('Active CPI slots');
    expect(t('conflict.stageCount')).toBe('Active CPI slots');
    expect(t('menu.build')).toBe('Build');
    expect(t('common.bytes', { count: formatNumber(1040) })).toBe('1040 bytes');
  });

  it('formats numbers and dates for the active locale', () => {
    const instant = new Date(2024, 0, 2, 12, 34, 56).getTime();
    setLocale('ko');
    expect(formatNumber(1234567)).toBe('1234567');
    expect(formatNumber(1234.5)).toBe('1234.5');
    expect(formatNumber(1234567, { useGrouping: true })).toBe('1,234,567');
    expect(formatNumber(1234567)).toBe('1234567');
    expect(formatBackupDate(instant)).toBe('2024-01-02 12:34');
    expect(formatTime(instant)).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(formatDateTime(instant)).toContain('2024');

    setLocale('en');
    expect(formatNumber(1234567)).toBe('1234567');
    expect(formatNumber(1234.5)).toBe('1234.5');
    const backup = formatBackupDate(instant);
    expect(backup).toContain('2024');
    expect(backup).toContain('Jan');
    expect(formatTime(instant)).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(formatDateTime(instant)).toContain('2024');
  });
});
