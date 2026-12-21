// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi, beforeEach } from 'vitest';
import { setLocale } from '../lib/i18n.js';
import { flushSync, mount, unmount } from 'svelte';
import type { SnapshotCandidate } from '../lib/snapshot-import.js';
import CandidateDialog from './CandidateDialog.svelte';

beforeAll(() => {
  // jsdom does not implement the native dialog modal methods.
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    },
  });
});

afterEach(() => {
  setLocale(null);
  document.body.innerHTML = '';
});

function makeCandidate(id: string, label: string): SnapshotCandidate {
  return {
    id,
    label,
    format: 'raw-hex',
    bytes: new Uint8Array(1040),
    decoded: { pollingHz: 8000, cpiStageCount: 1 } as SnapshotCandidate['decoded'],
    shape: 'webhid-1040-with-id',
    rawLength: 1040,
    trailingByte: null,
    notes: [],
  };
}

async function renderDialog(overrides: { onSelect?: (candidate: SnapshotCandidate) => void; onCancel?: () => void } = {}) {
  const candidates = [makeCandidate('c1', 'Load A0 원본'), makeCandidate('c2', 'Load A0 변경본')];
  const onSelect = overrides.onSelect ?? vi.fn();
  const onCancel = overrides.onCancel ?? vi.fn();
  const component = mount(CandidateDialog, {
    target: document.body,
    props: {
      open: true,
      target: 'B',
      fileName: 'spike.json',
      candidates,
      skipped: [],
      onSelect,
      onCancel,
    },
  });
  await Promise.resolve();
  flushSync();
  return { component, candidates, onSelect, onCancel };
}

beforeEach(() => {
  setLocale('ko');
});

describe('CandidateDialog — multi-candidate selection', () => {
  it('clicking 취소 calls onCancel and closes the dialog (never leaves parent pending)', async () => {
    const onCancel = vi.fn();
    const onSelect = vi.fn();
    const { component } = await renderDialog({ onCancel, onSelect });
    const dialog = document.querySelector('dialog') as HTMLDialogElement;
    expect(dialog.hasAttribute('open')).toBe(true);
    const cancelButton = [...dialog.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('취소'),
    ) as HTMLButtonElement;
    cancelButton.click();
    flushSync();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
    expect(dialog.hasAttribute('open')).toBe(false);
    unmount(component);
  });

  it('selecting the second radio and confirming calls onSelect with that candidate only', async () => {
    const onCancel = vi.fn();
    const onSelect = vi.fn();
    const { component, candidates } = await renderDialog({ onCancel, onSelect });
    const dialog = document.querySelector('dialog') as HTMLDialogElement;
    const radios = [...dialog.querySelectorAll('input[type="radio"]')] as HTMLInputElement[];
    expect(radios).toHaveLength(2);
    radios[1]!.click();
    flushSync();
    const confirmButton = [...dialog.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('이 스냅샷 사용'),
    ) as HTMLButtonElement;
    confirmButton.click();
    flushSync();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(candidates[1]);
    expect(onCancel).not.toHaveBeenCalled();
    expect(dialog.hasAttribute('open')).toBe(false);
    unmount(component);
  });
});
