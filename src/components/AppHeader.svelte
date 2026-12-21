<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { Mouse } from '@lucide/svelte';
  import type { ThemeMode } from '../lib/theme.js';
  import type { SunnyStoreState } from '../lib/session-store.js';
  import { formatFirmwareVersion } from '../lib/format.js';
  import MoreMenu from './MoreMenu.svelte';

  interface Props {
    state: SunnyStoreState;
    theme: ThemeMode;
    solid: boolean;
    onToggleTheme: () => void;
    onStartVirtual: () => void;
    onConnectReal: () => void;
    onRefresh: () => void;
    onDisconnect: () => void;
    onOpenProfiles: () => void;
    onOpenDiagnostics: () => void;
    onToggleSolid: () => void;
    onRequestFactoryReset: () => void;
  }

  let {
    state,
    theme,
    solid,
    onToggleTheme,
    onStartVirtual,
    onConnectReal,
    onRefresh,
    onDisconnect,
    onOpenProfiles,
    onOpenDiagnostics,
    onToggleSolid,
    onRequestFactoryReset,
  }: Props = $props();

  const busy = $derived(state.phase === 'requesting' || state.phase === 'connecting');
  const snapshot = $derived(state.session);
  const connected = $derived(snapshot !== null && snapshot.mirror !== null);
  const sourceKind = $derived(state.activeSource ?? snapshot?.source ?? null);
  const firmware = $derived(snapshot?.firmware ?? null);
  const firmwareLabel = $derived(firmware ? formatFirmwareVersion(firmware.firmwareRaw) : null);
  const commitUnknown = $derived(snapshot?.commitUnknown ?? false);
  const errorState = $derived(snapshot?.poisoned ?? state.phase === 'error');
  const capabilities = $derived(snapshot?.capabilities ?? null);

  const subtitle = $derived.by(() => {
    if (!connected) return 'OP1 8K v2 설정 도구';
    const deviceLabel = sourceKind === 'mock' ? '가상 기기' : 'OP1 8K v2';
    return `${deviceLabel} · ${firmwareLabel ?? 'FW 확인 중'}`;
  });
</script>

<header class="ssu-header">
  <div class="ssu-header__inner">
    <div class="ssu-brand">
      <span class="ssu-brand__mark" aria-hidden="true">
        <Mouse class="ny-icon ny-icon--lg" />
      </span>
      <div class="ssu-brand__text">
        <h1 class="ny-feed-title ssu-brand__title">SunnySideUp</h1>
        <p class="ny-caption ssu-brand__subtitle">{subtitle}</p>
      </div>
    </div>

    <div class="ssu-header__right">
      {#if connected}
        <div class="ssu-badge-row">
          {#if sourceKind === 'mock'}
            <span class="ny-badge">가상 기기</span>
          {:else}
            <span class="ny-badge">읽기 전용</span>
          {/if}
          {#if commitUnknown}
            <span class="ny-badge ny-badge--warn">확인 필요</span>
          {/if}
          {#if errorState}
            <span class="ny-badge ny-badge--danger">오류</span>
          {/if}
        </div>
      {/if}

      <button
        class="ny-button ny-button--secondary ny-button--sm"
        type="button"
        aria-label="색상 테마 전환"
        aria-pressed={theme === 'dark'}
        onclick={onToggleTheme}
      >
        {theme === 'dark' ? '다크' : '라이트'}
      </button>

      <MoreMenu
        {connected}
        {busy}
        webHidSupported={state.webHidSupported}
        canRefresh={connected && !busy}
        canDisconnect={snapshot !== null || busy}
        factoryResetEnabled={capabilities?.factoryResetEnabled === true && !commitUnknown}
        {solid}
        {onConnectReal}
        {onStartVirtual}
        {onRefresh}
        {onDisconnect}
        {onOpenProfiles}
        {onOpenDiagnostics}
        {onToggleSolid}
        {onRequestFactoryReset}
      />
    </div>
  </div>
</header>
