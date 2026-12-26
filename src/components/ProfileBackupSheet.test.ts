// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi, beforeEach } from 'vitest';
import { setLocale } from '../lib/i18n.js';
import { MAX_SNAPSHOT_FILE_BYTES } from '../lib/snapshot-import.js';
import { flushSync, mount, unmount } from 'svelte';
import type { MouseProfileV1, RawBackupV1 } from 'libyolk';
import ProfileBackupSheet from './ProfileBackupSheet.svelte';

beforeAll(() => {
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

const sampleProfile = {
  schema: 'libyolk.profile.v1',
  name: '일상',
  createdAt: '2026-12-18T00:00:00.000Z',
  patch: {
    pollingHz: 8000,
    activeStageIndex: 1,
    cpiStageCount: 3,
    cpiStages: [
      { xySplit: false, x: 400, y: 400 },
      { xySplit: false, x: 800, y: 800 },
      { xySplit: false, x: 1600, y: 1600 },
    ],
  },
} as unknown as MouseProfileV1;

const sampleBackup = {
  schema: 'libyolk.raw-backup.v1',
  vendorId: 0x3367,
  productId: 0x1978,
  firmwareRaw: 0x0111,
  firmwareVersion: 'V1.11',
  frameSize: 1040,
  canonicalHex: '',
  sha256: 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
  source: 'webhid',
  createdAt: Date.UTC(2026, 11, 18, 12, 4),
} as unknown as RawBackupV1;

function renderSheet(
  overrides: {
    profiles?: readonly MouseProfileV1[];
    backups?: readonly RawBackupV1[];
    sessionReady?: boolean;
    canRestore?: boolean;
    currentSource?: 'webhid' | 'mock' | 'unknown' | null;
    storageError?: string | null;
    startInSave?: boolean;
  } = {},
) {
  const onSaveProfile = vi.fn<(name: string) => Promise<string | null>>(async () => null);
  const callbacks = {
    onSaveProfile,
    onLoadProfile: vi.fn(),
    onDeleteProfile: vi.fn(),
    onExportProfile: vi.fn(),
    onImportProfile: vi.fn(() => null),
    onDownloadBackup: vi.fn(),
    onRestoreBackup: vi.fn(),
    onDeleteBackup: vi.fn(),
    onClose: vi.fn(),
  };
  const component = mount(ProfileBackupSheet, {
    target: document.body,
    props: {
      open: true,
      profiles: overrides.profiles ?? [sampleProfile],
      backups: overrides.backups ?? [sampleBackup],
      storageError: overrides.storageError ?? null,
      sessionReady: overrides.sessionReady ?? true,
      canRestore: overrides.canRestore ?? true,
      currentSource: overrides.currentSource ?? 'webhid',
      startInSave: overrides.startInSave ?? false,
      ...callbacks,
    },
  });
  flushSync();
  return { component, callbacks };
}

function findButton(text: string, root: ParentNode = document): HTMLButtonElement {
  const button = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (item) => item.textContent?.trim() === text || item.getAttribute('aria-label') === text,
  );
  if (!button) throw new Error(`button not found: ${text}`);
  return button;
}

beforeEach(() => {
  setLocale('ko');
});

describe('ProfileBackupSheet (presets & backups)', () => {
  it('rejects oversized preset files before reading them', async () => {
    const { component, callbacks } = renderSheet();
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(['{}'], 'preset.json');
    const read = vi.spyOn(file, 'text');
    Object.defineProperty(file, 'size', { value: MAX_SNAPSHOT_FILE_BYTES + 1 });
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(read).not.toHaveBeenCalled();
    expect(callbacks.onImportProfile).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('16 MiB');
    await unmount(component);
  });

  it('renders the presets sheet with trimmed copy and closes from the header button', () => {
    const { component, callbacks } = renderSheet();
    const dialog = document.querySelector('dialog')!;
    expect(dialog.classList.contains('ny-sheet')).toBe(true);
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.getAttribute('aria-labelledby')).toBe('profile-sheet-title');
    expect(document.getElementById('profile-sheet-title')?.textContent).toBe('프리셋');
    expect(dialog.textContent).not.toContain('마우스 연결 후 저장할 수 있습니다.');
    expect(dialog.textContent).not.toContain('원본 백업을 출처와');
    findButton('프리셋 닫기', dialog).click();
    flushSync();
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
    unmount(component);
  });

  it('saves the current draft preset through an inline name form with validation', async () => {
    const { component, callbacks } = renderSheet();
    findButton('현재 설정 저장').click();
    flushSync();
    const form = document.querySelector<HTMLFormElement>('.ssu-preset-save-form')!;
    expect(form).not.toBeNull();
    const input = document.getElementById('profile-name') as HTMLInputElement;
    expect(input).not.toBeNull();
    findButton('저장', form).click();
    flushSync();
    expect(document.body.textContent).toContain('프리셋 이름을 입력하세요.');
    expect(callbacks.onSaveProfile).not.toHaveBeenCalled();

    input.value = '새 프리셋';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    findButton('저장', form).click();
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    flushSync();
    expect(findButton('저장', form).disabled).toBe(true);
    expect(callbacks.onSaveProfile).toHaveBeenCalledTimes(1);
    expect(callbacks.onSaveProfile).toHaveBeenCalledWith('새 프리셋');
    await vi.waitFor(() => expect(document.querySelector('.ssu-preset-save-form')).toBeNull());
    unmount(component);

    const failing = renderSheet({ startInSave: true });
    flushSync();
    expect(document.querySelector('.ssu-preset-save-form')).not.toBeNull();
    failing.callbacks.onSaveProfile.mockResolvedValue('저장 실패');
    const failInput = document.getElementById('profile-name') as HTMLInputElement;
    failInput.value = '실패';
    failInput.dispatchEvent(new Event('input', { bubbles: true }));
    const failForm = document.querySelector<HTMLFormElement>('.ssu-preset-save-form')!;
    failForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(document.body.textContent).toContain('저장 실패'));
    unmount(failing.component);
  });

  it('disables saving/loading/restoring when disconnected without extra hint copy', () => {
    const { component } = renderSheet({ sessionReady: false, canRestore: false });
    expect(findButton('현재 설정 저장').disabled).toBe(true);
    expect(findButton('불러오기').disabled).toBe(true);
    expect(findButton('복원').disabled).toBe(true);
    expect(document.body.textContent).not.toContain('마우스 연결 후 저장할 수 있습니다.');
    unmount(component);
  });

  it('labels Glass Mode profiles without a stored polling rate as 폴링 고정', () => {
    const glassProfile = {
      schema: 'libyolk.profile.v1',
      name: '글래스',
      createdAt: '2026-12-18T00:00:00.000Z',
      patch: {
        glassMode: true,
        lodIndex: 0,
        activeStageIndex: 0,
        cpiStageCount: 1,
        cpiStages: [{ xySplit: false, x: 800, y: 800 }],
      },
    } as unknown as MouseProfileV1;
    const { component } = renderSheet({ profiles: [glassProfile] });
    expect(document.body.textContent).toContain('1번 · 800 CPI · 폴링 고정');
    expect(document.body.textContent).not.toContain('— Hz');
    unmount(component);
  });

  it('shows preset metadata, loads a preset, and exposes export/delete in the row menu', () => {
    const { component, callbacks } = renderSheet();
    expect(document.body.textContent).toContain('일상');
    expect(document.body.textContent).toContain('2번 · 800 CPI · 8000 Hz');
    findButton('불러오기').click();
    expect(callbacks.onLoadProfile).toHaveBeenCalledWith(sampleProfile);

    const menuButton = findButton('일상 프리셋 메뉴');
    expect(menuButton.getAttribute('aria-expanded')).toBe('false');
    menuButton.click();
    flushSync();
    expect(menuButton.getAttribute('aria-expanded')).toBe('true');
    const menu = document.getElementById('preset-menu-0')!;
    expect(menu).not.toBeNull();
    findButton('내보내기', menu).click();
    flushSync();
    expect(callbacks.onExportProfile).toHaveBeenCalledWith(sampleProfile);

    const again = findButton('일상 프리셋 메뉴');
    again.click();
    flushSync();
    findButton('삭제', document.getElementById('preset-menu-0')!).click();
    flushSync();
    expect(callbacks.onDeleteProfile).toHaveBeenCalledWith(0);
    unmount(component);
  });

  it('shows backup metadata and download/restore/delete actions', () => {
    const { component, callbacks } = renderSheet();
    expect(document.body.textContent).toContain('기기 백업');
    expect(document.body.textContent).toContain('OP1 8K v2');
    expect(document.body.textContent).toContain('실물 기기');
    expect(document.body.textContent).toContain('펌웨어 V1.11');
    findButton('다운로드').click();
    expect(callbacks.onDownloadBackup).toHaveBeenCalledWith(sampleBackup);
    findButton('복원').click();
    expect(callbacks.onRestoreBackup).toHaveBeenCalledWith(sampleBackup);
    findButton('삭제').click();
    expect(callbacks.onDeleteBackup).toHaveBeenCalledWith(sampleBackup);
    expect(document.getElementById('profile-name')).toBeNull();
    unmount(component);
  });

  it('labels mock and source-missing backups and blocks restoring them to real hardware', () => {
    const mockBackup = {
      ...sampleBackup,
      id: 'mock-1',
      source: 'mock',
      createdAt: Date.UTC(2026, 11, 18, 12, 5),
    } as unknown as RawBackupV1;
    const noSourceBackup = {
      ...sampleBackup,
      id: 'unknown-1',
      source: undefined,
      createdAt: Date.UTC(2026, 11, 18, 12, 6),
    } as unknown as RawBackupV1;
    const { component, callbacks } = renderSheet({
      backups: [sampleBackup, mockBackup, noSourceBackup],
      currentSource: 'webhid',
    });
    const rows = [...document.querySelectorAll<HTMLLIElement>('.ssu-backup-row')];
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain('실물 기기');
    expect(rows[1]?.textContent).toContain('가상 기기');
    expect(rows[2]?.textContent).toContain('출처 미확인');
    const restoreButton = (row: HTMLLIElement | undefined) =>
      [...(row?.querySelectorAll('button') ?? [])].find(
        (button) => button.textContent?.trim() === '복원',
      )!;
    expect(restoreButton(rows[0]).disabled).toBe(false);
    expect(restoreButton(rows[1]).disabled).toBe(true);
    expect(restoreButton(rows[1]).title).toContain('실물 기기에는 실물 기기 백업만');
    expect(restoreButton(rows[2]).disabled).toBe(true);
    expect(restoreButton(rows[2]).title).toContain('실물 기기에는 실물 기기 백업만');

    const deleteButtons = rows.map(
      (row) =>
        [...row.querySelectorAll<HTMLButtonElement>('button')].find(
          (button) => button.textContent?.trim() === '삭제',
        )!,
    );
    const labels = new Set(deleteButtons.map((button) => button.getAttribute('aria-label')));
    expect(labels.size).toBe(3);
    expect(deleteButtons[0]?.getAttribute('aria-label')).toContain('V1.11');
    expect(deleteButtons[0]?.getAttribute('aria-label')).toContain('실물 기기');
    expect(deleteButtons[0]?.getAttribute('aria-label')).toContain(sampleBackup.sha256.slice(0, 8));
    deleteButtons[1]?.click();
    expect(callbacks.onDeleteBackup).toHaveBeenCalledWith(mockBackup);
    unmount(component);
  });

  it('renders empty states, storage errors, and the JSON import control', () => {
    const { component } = renderSheet({
      profiles: [],
      backups: [],
      storageError: '읽기 실패',
    });
    expect(document.body.textContent).toContain('읽기 실패');
    expect(document.body.textContent).toContain('저장된 프리셋 없음');
    expect(document.body.textContent).toContain('저장된 기기 백업 없음');
    expect(findButton('JSON 가져오기')).not.toBeNull();
    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(fileInput).not.toBeNull();
    expect(fileInput?.accept).toContain('.json');
    unmount(component);
  });
});
