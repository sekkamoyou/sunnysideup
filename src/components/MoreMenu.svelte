<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { Check, ChevronDown } from '@lucide/svelte';
  import { t } from '../lib/i18n.js';
  import { tick } from 'svelte';

  interface Props {
    connected: boolean;
    busy: boolean;
    canRefresh: boolean;
    canDisconnect: boolean;
    factoryResetEnabled: boolean;
    solid: boolean;
    firmwareLabel: string | null;
    readOnlyFallback: boolean;
    canRevertToDevice: boolean;
    onRefresh: () => void;
    onOpenDiagnostics: () => void;
    onDisconnect: () => void;
    onToggleSolid: () => void;
    onRequestFactoryReset: () => void;
    onRevertToDevice: () => void;
  }

  let {
    connected,
    busy,
    canRefresh,
    canDisconnect,
    factoryResetEnabled,
    solid,
    firmwareLabel,
    readOnlyFallback,
    canRevertToDevice,
    onRefresh,
    onOpenDiagnostics,
    onDisconnect,
    onToggleSolid,
    onRequestFactoryReset,
    onRevertToDevice,
  }: Props = $props();

  let menuOpen = $state(false);
  let menuAbove = $state(false);
  let menuAnchor: HTMLDivElement;
  let menuTrigger: HTMLButtonElement;
  let menu: HTMLDivElement;

  async function openMenu(last = false): Promise<void> {
    menuAbove = false;
    menuOpen = true;
    await tick();
    if (!menu) return;
    if (menuAnchor) {
      const rect = menuAnchor.getBoundingClientRect();
      const menuHeight = menu.offsetHeight;
      const belowSpace = window.innerHeight - rect.bottom;
      const aboveSpace = rect.top;
      menuAbove = menuHeight > belowSpace && aboveSpace > belowSpace;
    }
    await tick();
    if (!menu) return;
    const items = [
      ...menu.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)',
      ),
    ];
    const target = items[last ? items.length - 1 : 0];
    target?.focus({ preventScroll: true });
  }

  function closeMenu(restore = true): void {
    menuOpen = false;
    if (restore) menuTrigger?.focus();
  }

  function select(action: () => void): void {
    action();
    closeMenu(true);
  }

  function menuKey(event: KeyboardEvent): void {
    const items = [
      ...menu.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)',
      ),
    ];
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = index;
    if (event.key === 'ArrowDown') next = (index + 1 + items.length) % items.length;
    else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
      return;
    } else if (event.key === 'Tab') {
      menu.hidden = true;
      closeMenu(false);
      return;
    } else if (event.key.length === 1 && event.key !== ' ') {
      const key = event.key.toLowerCase();
      next = items.findIndex((item, i) => i > index && item.textContent?.trim().toLowerCase().startsWith(key));
      if (next < 0) next = items.findIndex((item) => item.textContent?.trim().toLowerCase().startsWith(key));
      if (next < 0) return;
    } else {
      return;
    }
    event.preventDefault();
    items[next]?.focus();
  }

  function triggerKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      void openMenu(event.key === 'ArrowUp');
    }
  }
</script>

<svelte:window
  onpointerdown={(event) => {
    if (menuOpen && !menuAnchor.contains(event.target as Node)) closeMenu(false);
  }}
  onfocusin={(event) => {
    if (menuOpen && !menuAnchor.contains(event.target as Node)) closeMenu(false);
  }}
/>

<div class="ny-menu-anchor ssu-device-menu-anchor" bind:this={menuAnchor}>
  <button
    class="ny-button ny-button--outline ny-button--sm ssu-device-trigger"
    type="button"
    id="device-menu-trigger"
    aria-haspopup="menu"
    aria-expanded={menuOpen}
    aria-controls="device-menu"
    aria-label={t('header.deviceMenuAria')}
    bind:this={menuTrigger}
    onclick={() => (menuOpen ? closeMenu(true) : void openMenu())}
    onkeydown={triggerKey}
  >
    <span class="ssu-device-trigger__status" aria-hidden="true">
      <span class="ssu-device-trigger__dot"></span>
    </span>
    <span class="ssu-device-trigger__label">OP1 8K v2</span>
    <ChevronDown class="ny-icon ssu-device-trigger__chevron" aria-hidden="true" />
  </button>
  <div
    class="ny-menu ny-material--veil ssu-device-menu"
    class:ssu-menu-above={menuAbove}
    id="device-menu"
    role="menu"
    tabindex="-1"
    aria-labelledby="device-menu-trigger"
    bind:this={menu}
    hidden={!menuOpen}
    onkeydown={menuKey}
  >
    <div class="ssu-menu-info" role="none">
      <span>{t('menu.firmware')}</span>
      <strong>{firmwareLabel ?? t('menu.checking')}</strong>
    </div>
    <div class="ssu-menu-info" role="none">
      <span>{t('menu.build')}</span>
      <strong>{import.meta.env.VITE_BUILD_COMMIT || '—'}</strong>
    </div>
    <hr class="ny-divider" />
    <button
      class="ny-menu-item"
      role="menuitem"
      tabindex="-1"
      type="button"
      disabled={!canRefresh}
      onclick={() => select(onRefresh)}>{t('menu.refresh')}</button
    >
    <button
      class="ny-menu-item"
      role="menuitem"
      tabindex="-1"
      type="button"
      onclick={() => select(onOpenDiagnostics)}
    >
      {t('menu.diagnostics')}
    </button>
    {#if readOnlyFallback}
      <button
        class="ny-menu-item"
        role="menuitem"
        tabindex="-1"
        type="button"
        disabled={!canRevertToDevice}
        onclick={() => select(onRevertToDevice)}>{t('menu.revertDevice')}</button
      >
    {/if}
    <hr class="ny-divider" />
    <button
      class="ny-menu-item ssu-menu-item--checkable"
      role="menuitemcheckbox"
      aria-checked={solid}
      tabindex="-1"
      type="button"
      onclick={() => select(onToggleSolid)}
    >
      {t('menu.solid')}
      {#if solid}
        <span class="ssu-menu-check" aria-hidden="true">
          <Check class="ny-icon ny-icon--sm" />
        </span>
      {/if}
    </button>
    <hr class="ny-divider" />
    <button
      class="ny-menu-item ny-menu-item--danger"
      role="menuitem"
      tabindex="-1"
      type="button"
      disabled={!connected || !factoryResetEnabled || busy}
      onclick={() => select(onRequestFactoryReset)}>{t('menu.factoryReset')}</button
    >
    <button
      class="ny-menu-item"
      role="menuitem"
      tabindex="-1"
      type="button"
      disabled={!canDisconnect}
      onclick={() => select(onDisconnect)}>{t('menu.disconnect')}</button
    >
  </div>
</div>
