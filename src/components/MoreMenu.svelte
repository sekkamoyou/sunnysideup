<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { Check, ChevronDown } from '@lucide/svelte';
  import { tick } from 'svelte';

  interface Props {
    connected: boolean;
    busy: boolean;
    webHidSupported: boolean;
    canRefresh: boolean;
    canDisconnect: boolean;
    factoryResetEnabled: boolean;
    solid: boolean;
    onConnectReal: () => void;
    onStartVirtual: () => void;
    onRefresh: () => void;
    onDisconnect: () => void;
    onOpenProfiles: () => void;
    onOpenDiagnostics: () => void;
    onToggleSolid: () => void;
    onRequestFactoryReset: () => void;
  }

  let {
    connected,
    busy,
    webHidSupported,
    canRefresh,
    canDisconnect,
    factoryResetEnabled,
    solid,
    onConnectReal,
    onStartVirtual,
    onRefresh,
    onDisconnect,
    onOpenProfiles,
    onOpenDiagnostics,
    onToggleSolid,
    onRequestFactoryReset,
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

<div class="ny-menu-anchor" bind:this={menuAnchor}>
  <button
    class="ny-button ny-button--outline ny-button--sm"
    type="button"
    id="more-menu-trigger"
    aria-haspopup="menu"
    aria-expanded={menuOpen}
    aria-controls="more-menu"
    bind:this={menuTrigger}
    onclick={() => (menuOpen ? closeMenu(true) : void openMenu())}
    onkeydown={triggerKey}
  >
    더보기
    <ChevronDown class="ny-icon" aria-hidden="true" />
  </button>
  <div
    class="ny-menu ny-menu--end ny-material--veil"
    class:ssu-menu-above={menuAbove}
    id="more-menu"
    role="menu"
    tabindex="-1"
    aria-labelledby="more-menu-trigger"
    bind:this={menu}
    hidden={!menuOpen}
    onkeydown={menuKey}
  >
    <button
      class="ny-menu-item"
      role="menuitem"
      tabindex="-1"
      type="button"
      disabled={!webHidSupported || busy}
      onclick={() => select(onConnectReal)}>실물 마우스 연결</button
    >
    <button
      class="ny-menu-item"
      role="menuitem"
      tabindex="-1"
      type="button"
      disabled={busy}
      onclick={() => select(onStartVirtual)}>가상 기기 연결</button
    >
    <button
      class="ny-menu-item"
      role="menuitem"
      tabindex="-1"
      type="button"
      disabled={!canRefresh}
      onclick={() => select(onRefresh)}>마우스에서 다시 읽기</button
    >
    <button
      class="ny-menu-item"
      role="menuitem"
      tabindex="-1"
      type="button"
      disabled={!canDisconnect}
      onclick={() => select(onDisconnect)}>연결 해제</button
    >
    <hr class="ny-divider" />
    <button
      class="ny-menu-item"
      role="menuitem"
      tabindex="-1"
      type="button"
      onclick={() => select(onOpenProfiles)}
    >
      프로필 · 백업
    </button>
    <button
      class="ny-menu-item"
      role="menuitem"
      tabindex="-1"
      type="button"
      onclick={() => select(onOpenDiagnostics)}
    >
      진단 도구
    </button>
    <button
      class="ny-menu-item"
      role="menuitemcheckbox"
      aria-checked={solid}
      tabindex="-1"
      type="button"
      onclick={() => select(onToggleSolid)}
    >
      <span class="ssu-menu-check" aria-hidden="true">
        {#if solid}<Check class="ny-icon ny-icon--sm" />{/if}
      </span>
      불투명 표면 사용
    </button>
    <hr class="ny-divider" />
    <button
      class="ny-menu-item ny-menu-item--danger"
      role="menuitem"
      tabindex="-1"
      type="button"
      disabled={!connected || !factoryResetEnabled || busy}
      onclick={() => select(onRequestFactoryReset)}>공장 초기화…</button
    >
  </div>
</div>
