// SPDX-License-Identifier: MPL-2.0
import type { ApplyConfigResult, FactoryResetResult } from 'libyolk';
import { t, type MessageKey } from './i18n.js';

const ERROR_CODES = new Set([
  'TIMEOUT',
  'POISONED',
  'BUSY_EXHAUSTED',
  'UNSUPPORTED_DEVICE',
  'PERMISSION_DENIED',
  'DISCONNECTED',
  'ABORTED',
  'BAD_FRAME',
  'STALE_GENERATION',
  'NOT_CONNECTED',
  'CONFLICT',
  'COMMIT_UNKNOWN',
  'UNSUPPORTED_WRITE',
  'INVALID_ARGUMENT',
]);

export function errorTitleKo(code: string): string {
  return t(`error.${ERROR_CODES.has(code) ? code : 'UNKNOWN'}.title` as MessageKey);
}

export function errorHintKo(code: string): string {
  return t(`error.${ERROR_CODES.has(code) ? code : 'UNKNOWN'}.hint` as MessageKey);
}

export function applyErrorToastMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') {
      return t('error.toast', { title: errorTitleKo(code), hint: errorHintKo(code) });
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
    return { tone: 'ok', message: t('error.restore.verified') };
  }
  if (result.outcome === 'no-op') {
    return { tone: 'info', message: t('error.restore.noop') };
  }
  if (result.preservedAreaDiffs.length > 0) {
    return {
      tone: 'danger',
      message: t('error.restore.preserved', { count: result.preservedAreaDiffs.length }),
    };
  }
  return {
    tone: 'warn',
    message: t('error.restore.mismatch'),
  };
}

/** Honest factory-reset outcome toast mapping. */
export function factoryResetOutcomeNotice(
  result: Pick<FactoryResetResult, 'outcome' | 'preservedAreaDiffs'>,
): RestoreOutcomeNotice {
  if (result.outcome === 'verified') {
    return { tone: 'ok', message: t('error.reset.verified') };
  }
  if (result.outcome === 'reloaded-unverified') {
    return {
      tone: 'info',
      message: t('error.reset.reloaded'),
    };
  }
  return {
    tone: result.preservedAreaDiffs.length > 0 ? 'danger' : 'warn',
    message: t('error.reset.mismatch'),
  };
}
