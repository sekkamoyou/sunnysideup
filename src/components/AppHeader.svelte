<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { Moon, Sun } from '@lucide/svelte';
  import type { ThemeMode } from '../lib/theme.js';
  import type { SunnyStoreState } from '../lib/session-store.js';
  import { formatFirmwareVersion } from '../lib/format.js';
  import { sectionTabs, type SectionTab } from '../lib/sections.js';
  import { t } from '../lib/i18n.js';
  import LogoMark from './LogoMark.svelte';
  import MoreMenu from './MoreMenu.svelte';

  interface Props {
    state: SunnyStoreState;
    theme: ThemeMode;
    solid: boolean;
    activeTab: SectionTab;
    connected: boolean;
    dirtyCount: number;
    changeSummary: string;
    onSelectTab: (tab: SectionTab) => void;
    onToggleTheme: () => void;
    onRefresh: () => void;
    onDisconnect: () => void;
    onOpenPresets: () => void;
    onOpenDiagnostics: () => void;
    onToggleSolid: () => void;
    onRequestFactoryReset: () => void;
    onDiscardChanges: () => void;
    canRevertToDevice: boolean;
    onRevertToDevice: () => void;
    canFactoryReset: boolean;
    canApply: boolean;
    applyInFlight: boolean;
    onApply: () => void;
  }

  let {
    state: storeState,
    theme,
    solid,
    activeTab,
    connected,
    dirtyCount,
    changeSummary,
    onSelectTab,
    onToggleTheme,
    onRefresh,
    onDisconnect,
    onOpenPresets,
    onOpenDiagnostics,
    onToggleSolid,
    onRequestFactoryReset,
    onDiscardChanges,
    canRevertToDevice,
    onRevertToDevice,
    canFactoryReset,
    canApply,
    applyInFlight,
    onApply,
  }: Props = $props();

  let tablistEl: HTMLDivElement | null = $state(null);
  const tabs = $derived(sectionTabs());

  const busy = $derived(storeState.phase === 'requesting' || storeState.phase === 'connecting');
  const snapshot = $derived(storeState.session);
  const sourceKind = $derived(storeState.activeSource ?? snapshot?.source ?? null);
  const firmwareLabel = $derived(
    snapshot?.firmware ? formatFirmwareVersion(snapshot.firmware.firmwareRaw) : null,
  );
  const commitUnknown = $derived(snapshot?.commitUnknown ?? false);
  const errorState = $derived(snapshot?.poisoned ?? storeState.phase === 'error');
  const capabilities = $derived(snapshot?.capabilities ?? null);
  const writeEnabled = $derived(capabilities?.writeEnabled === true);
  const readOnlyFallback = $derived(sourceKind === 'webhid' && !writeEnabled);
  const headerApply = $derived(writeEnabled);
  const modeLabel = $derived(
    sourceKind === 'mock'
      ? t('header.modeVirtual')
      : readOnlyFallback
        ? t('header.modeReadOnly')
        : null,
  );
  const modeShortLabel = $derived(
    sourceKind === 'mock' ? t('header.modeVirtualShort') : undefined,
  );

  function tabKeydown(event: KeyboardEvent, index: number): void {
    if (
      event.key === 'ArrowRight' ||
      event.key === 'ArrowLeft' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault();
      let next = index;
      if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else next = tabs.length - 1;
      tablistEl?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const tab = tabs[index];
      if (tab && connected) onSelectTab(tab.id);
    }
  }
</script>

<header class="ssu-header">
  <div class="ssu-header__inner">
    <div class="ssu-topbar-left">
      <span class="ssu-logo-slot" role="img" aria-label="SunnySideUp">
        <LogoMark />
      </span>
      {#if connected}
        <div class="ssu-device-group">
          <MoreMenu
            {connected}
            {busy}
            canRefresh={connected && !busy}
            canDisconnect={snapshot !== null || busy}
            factoryResetEnabled={canFactoryReset}
            {solid}
            {firmwareLabel}
            {readOnlyFallback}
            {canRevertToDevice}
            onRefresh={onRefresh}
            onOpenDiagnostics={onOpenDiagnostics}
            onDisconnect={onDisconnect}
            onToggleSolid={onToggleSolid}
            onRequestFactoryReset={onRequestFactoryReset}
            onRevertToDevice={onRevertToDevice}
          />
          {#if modeLabel}
            <span
              class="ny-badge ssu-mode-badge"
              role="img"
              aria-label={modeLabel}
              data-short={modeShortLabel}>{modeLabel}</span
            >
          {/if}
          {#if connected && dirtyCount > 0}
            <span class="ny-badge ny-badge--accent ssu-changes-badge" title={changeSummary}>
              <span class="ny-badge__dot" aria-hidden="true"></span>
              {dirtyCount === 1 ? t('header.changesOne') : t('header.changes', { count: dirtyCount })}
            </span>
          {/if}
          {#if commitUnknown}
            <span class="ny-badge ny-badge--warn">{t('header.checkNeeded')}</span>
          {/if}
          {#if errorState}
            <span class="ny-badge ny-badge--danger">{t('header.error')}</span>
          {/if}
        </div>
      {/if}
    </div>

    <div
      class="ny-tabs ssu-top-tabs"
      role="tablist"
      tabindex="-1"
      aria-label={t('header.sections')}
      bind:this={tablistEl}
    >
      {#each tabs as tab, index (tab.id)}
        <button
          class="ny-tab ssu-top-tab"
          type="button"
          role="tab"
          id={`section-tab-${tab.id}`}
          aria-selected={activeTab === tab.id}
          aria-controls={`section-panel-${tab.id}`}
          tabindex={activeTab === tab.id ? 0 : -1}
          disabled={!connected}
          onclick={() => onSelectTab(tab.id)}
          onkeydown={(event) => tabKeydown(event, index)}
        >
          {tab.label}
        </button>
      {/each}
    </div>

    <div class="ssu-topbar-right">
      {#if connected && dirtyCount > 0}
        <button
          class="ny-button ny-button--secondary ny-button--sm ssu-discard-btn"
          type="button"
          onclick={onDiscardChanges}
        >
          {t('header.discard')}
        </button>
        {#if headerApply}
          <button
            class="ny-button ny-button--sm ssu-header-apply-btn"
            type="button"
            onclick={onApply}
            disabled={!canApply}
            aria-busy={applyInFlight}
          >
            <span class="ny-button__label">{t('app.apply')}</span>
            {#if applyInFlight}
              <span class="ny-spinner" aria-hidden="true"></span>
              <span class="ny-visually-hidden">{t('app.applying')}</span>
            {/if}
          </button>
        {/if}
        <span class="ssu-v-divider" aria-hidden="true"></span>
      {/if}
      <button
        class="ny-button ny-button--subtle ny-button--sm ssu-topbar-preset-btn"
        type="button"
        onclick={onOpenPresets}
      >
        {t('header.presets')}
      </button>
      <button
        class="ny-button ny-button--subtle ny-button--sm ny-button--icon ssu-theme-btn"
        type="button"
        aria-label={t('header.theme')}
        aria-pressed={theme === 'dark'}
        onclick={onToggleTheme}
      >
        {#if theme === 'dark'}
          <Sun class="ny-icon" aria-hidden="true" />
        {:else}
          <Moon class="ny-icon" aria-hidden="true" />
        {/if}
      </button>
    </div>
  </div>
</header>
