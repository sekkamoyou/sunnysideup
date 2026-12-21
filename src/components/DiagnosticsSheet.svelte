<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { X } from '@lucide/svelte';
  import type { DecodedConfig, MirrorSnapshot, MouseSessionSnapshot } from 'libyolk';
  import type { SunnyStorePhase } from '../lib/session-store.js';
  import type { SnapshotStore, SnapshotStoreState } from '../lib/snapshot-store.js';
  import SnapshotDiffTab from './SnapshotDiffTab.svelte';
  import DiagnosticsTab from './DiagnosticsTab.svelte';
  import FieldMapTab from './FieldMapTab.svelte';

  type TabId = 'diff' | 'diagnostics' | 'fields';

  interface Props {
    open: boolean;
    snapshot: MouseSessionSnapshot | null;
    phase: SunnyStorePhase;
    busy: boolean;
    snapshots: SnapshotStoreState;
    snapshotStore: SnapshotStore;
    mirror: MirrorSnapshot | null;
    decoded: DecodedConfig | null;
    onRefresh: () => void;
    onDisconnect: () => void;
    onClose: () => void;
  }

  let {
    open,
    snapshot,
    phase,
    busy,
    snapshots,
    snapshotStore,
    mirror,
    decoded,
    onRefresh,
    onDisconnect,
    onClose,
  }: Props = $props();

  let dialogEl: HTMLDialogElement | null = $state(null);
  let tablistEl: HTMLDivElement | null = $state(null);
  let activeTab = $state<TabId>('diff');
  let suppressClose = false;

  const tabs: readonly { id: TabId; label: string }[] = [
    { id: 'diff', label: '스냅샷 비교' },
    { id: 'diagnostics', label: '진단 · 패킷' },
    { id: 'fields', label: '필드 맵' },
  ];

  $effect(() => {
    const isOpen = open;
    const dialog = dialogEl;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) dialog.showModal();
      const active = dialog.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      active?.focus();
    } else if (dialog.open) {
      suppressClose = true;
      dialog.close();
    }
  });

  function close(): void {
    suppressClose = true;
    dialogEl?.close();
    onClose();
  }

  function handleClose(): void {
    if (suppressClose) {
      suppressClose = false;
      return;
    }
    if (open) onClose();
  }

  function handleTabKeydown(event: KeyboardEvent): void {
    const target = event.target;
    if (!(target instanceof HTMLElement) || target.getAttribute('role') !== 'tab') return;
    if (!tablistEl) return;
    const buttons = [...tablistEl.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const currentIndex = buttons.indexOf(target as HTMLButtonElement);
    if (currentIndex < 0) return;
    let nextIndex = currentIndex;
    if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    else if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % buttons.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = buttons.length - 1;
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const id = buttons[currentIndex]?.dataset['tab'];
      if (id === 'diff' || id === 'diagnostics' || id === 'fields') activeTab = id;
      return;
    } else {
      return;
    }
    event.preventDefault();
    buttons[nextIndex]?.focus();
  }
</script>

<dialog
  class="ny-sheet ssu-sheet--wide"
  aria-labelledby="diagnostics-sheet-title"
  aria-describedby="diagnostics-sheet-desc"
  bind:this={dialogEl}
  onclose={handleClose}
>
  <div class="ssu-sheet-head">
    <div class="ny-stack ssu-stack-tight">
      <h2 id="diagnostics-sheet-title" class="ny-section-title">진단 도구</h2>
      <p id="diagnostics-sheet-desc" class="ny-caption">
        스냅샷 비교, 패킷과 이벤트 덤프, 필드 맵을 확인해요. 실물 마우스는 읽기 전용으로만 동작해요.
      </p>
    </div>
    <button class="ny-button ny-button--icon" type="button" aria-label="진단 도구 닫기" onclick={close}>
      <X class="ny-icon" aria-hidden="true" />
    </button>
  </div>

  <div class="ny-overlay-body ny-stack">
    <div class="ssu-tabs-scroll">
      <div
        class="ny-tabs"
        role="tablist"
        tabindex="-1"
        aria-label="진단 보기"
        bind:this={tablistEl}
        onkeydown={handleTabKeydown}
      >
        {#each tabs as tab (tab.id)}
          <button
            class="ny-tab"
            type="button"
            role="tab"
            id={`diag-tab-${tab.id}`}
            aria-selected={activeTab === tab.id}
            aria-controls={`diag-panel-${tab.id}`}
            tabindex={activeTab === tab.id ? 0 : -1}
            data-tab={tab.id}
            onclick={() => (activeTab = tab.id)}
          >
            {tab.label}
          </button>
        {/each}
      </div>
    </div>

    <div
      class="ny-tabpanel"
      role="tabpanel"
      id="diag-panel-diff"
      aria-labelledby="diag-tab-diff"
      tabindex="0"
      hidden={activeTab !== 'diff'}
    >
      <SnapshotDiffTab {snapshots} {snapshotStore} {mirror} />
    </div>
    <div
      class="ny-tabpanel"
      role="tabpanel"
      id="diag-panel-diagnostics"
      aria-labelledby="diag-tab-diagnostics"
      tabindex="0"
      hidden={activeTab !== 'diagnostics'}
    >
      <DiagnosticsTab {snapshot} {phase} {busy} {onRefresh} {onDisconnect} />
    </div>
    <div
      class="ny-tabpanel"
      role="tabpanel"
      id="diag-panel-fields"
      aria-labelledby="diag-tab-fields"
      tabindex="0"
      hidden={activeTab !== 'fields'}
    >
      <FieldMapTab {decoded} {mirror} />
    </div>
  </div>
</dialog>
