<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { X } from '@lucide/svelte';
  import type { DecodedConfig, MirrorSnapshot, MouseSessionSnapshot } from 'libyolk';
  import { t } from '../lib/i18n.js';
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

  const tabs: readonly { id: TabId; labelKey: string }[] = [
    { id: 'diff', labelKey: 'diag.tab.diff' },
    { id: 'diagnostics', labelKey: 'diag.tab.packets' },
    { id: 'fields', labelKey: 'diag.tab.fields' },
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
      <h2 id="diagnostics-sheet-title" class="ny-section-title">{t('diag.title')}</h2>
      <p id="diagnostics-sheet-desc" class="ny-caption">{t('diag.desc')}</p>
    </div>
    <button class="ny-button ny-button--icon" type="button" aria-label={t('diag.closeAria')} onclick={close}>
      <X class="ny-icon" aria-hidden="true" />
    </button>
  </div>

  <div class="ny-overlay-body ny-stack">
    <div class="ssu-tabs-scroll">
      <div
        class="ny-tabs"
        role="tablist"
        tabindex="-1"
        aria-label={t('diag.tabsAria')}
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
            {t(tab.labelKey as Parameters<typeof t>[0])}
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
      <SnapshotDiffTab {snapshots} {snapshotStore} mirror={snapshot?.mirror ?? null} />
    </div>
    <div
      class="ny-tabpanel"
      role="tabpanel"
      id="diag-panel-diagnostics"
      aria-labelledby="diag-tab-diagnostics"
      tabindex="0"
      hidden={activeTab !== 'diagnostics'}
    >
      {#if open && activeTab === 'diagnostics'}
        <DiagnosticsTab
          {snapshot}
          canonicalFrame={mirror?.canonicalFrame ?? null}
          {phase}
          {busy}
          {onRefresh}
          {onDisconnect}
        />
      {/if}
    </div>
    <div
      class="ny-tabpanel"
      role="tabpanel"
      id="diag-panel-fields"
      aria-labelledby="diag-tab-fields"
      tabindex="0"
      hidden={activeTab !== 'fields'}
    >
      {#if open && activeTab === 'fields'}
        <FieldMapTab {decoded} {mirror} />
      {/if}
    </div>
  </div>
</dialog>
