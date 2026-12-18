<script lang="ts">
  import { Info, Mouse, RefreshCw, ShieldCheck, Unplug, Usb } from '@lucide/svelte';
  import type { ThemeMode } from '../lib/theme.js';
  import type { SunnyStoreState } from '../lib/session-store.js';
  import ThemeSwitcher from './ThemeSwitcher.svelte';

  interface Props {
    state: SunnyStoreState;
    theme: ThemeMode;
    onThemeChange: (mode: ThemeMode) => void;
    onStartVirtual: () => void;
    onConnectReal: () => void;
    onRefresh: () => void;
    onDisconnect: () => void;
    onOpenInfo: () => void;
  }

  let {
    state,
    theme,
    onThemeChange,
    onStartVirtual,
    onConnectReal,
    onRefresh,
    onDisconnect,
    onOpenInfo,
  }: Props = $props();

  const busy = $derived(state.phase === 'requesting' || state.phase === 'connecting');
  const sourceKind = $derived(state.activeSource ?? state.session?.source ?? null);

  const sourceBadge = $derived(
    sourceKind === 'webhid'
      ? { label: '실물 기기', className: 'ny-badge ny-badge--ok' }
      : sourceKind === 'mock'
        ? { label: '가상 기기 · 실측 덤프', className: 'ny-badge ny-badge--accent' }
        : { label: '연결 안 됨', className: 'ny-badge' },
  );

  const canRefresh = $derived(state.session !== null && !busy);
  const canDisconnect = $derived(state.session !== null || busy);
</script>

<header class="app-header">
  <div class="app-header__inner">
    <div class="app-brand">
      <span class="app-brand__mark" aria-hidden="true">
        <Mouse class="ny-icon ny-icon--lg" />
      </span>
      <div class="app-brand__text">
        <h1 class="ny-section-title app-brand__title">SunnySideUp</h1>
        <p class="ny-caption app-brand__subtitle">OP1 8K v2 · 읽기 전용 진단</p>
      </div>
    </div>

    <div class="app-header__meta">
      <span class={sourceBadge.className}>
        <span class="ny-badge__dot" aria-hidden="true"></span>
        {sourceBadge.label}
      </span>
      <span class="ny-badge ny-badge--warn">
        <ShieldCheck class="ny-icon ny-icon--sm" aria-hidden="true" />
        읽기 전용
      </span>
    </div>

    <div class="app-header__actions">
      <button
        class="ny-button ny-button--secondary ny-button--sm"
        type="button"
        onclick={onStartVirtual}
        disabled={busy}
        aria-busy={state.phase === 'connecting'}
      >
        {#if state.phase !== 'connecting'}
          <Mouse class="ny-icon ny-icon--sm" aria-hidden="true" />
        {/if}
        <span class="ny-button__label">가상 기기로 보기</span>
        {#if state.phase === 'connecting'}
          <span class="ny-spinner" aria-hidden="true"></span>
          <span class="ny-visually-hidden">가상 기기 연결 중</span>
        {/if}
      </button>

      <button
        class="ny-button ny-button--sm"
        type="button"
        onclick={onConnectReal}
        disabled={busy || !state.webHidSupported}
        aria-busy={state.phase === 'requesting'}
      >
        {#if state.phase !== 'requesting'}
          <Usb class="ny-icon ny-icon--sm" aria-hidden="true" />
        {/if}
        <span class="ny-button__label">실물 기기 연결</span>
        {#if state.phase === 'requesting'}
          <span class="ny-spinner" aria-hidden="true"></span>
          <span class="ny-visually-hidden">기기 선택 대기 중</span>
        {/if}
      </button>

      <button
        class="ny-button ny-button--outline ny-button--sm"
        type="button"
        onclick={onRefresh}
        disabled={!canRefresh}
      >
        <RefreshCw class="ny-icon ny-icon--sm" aria-hidden="true" />
        다시 읽기
      </button>

      <button
        class="ny-button ny-button--subtle ny-button--sm"
        type="button"
        onclick={onDisconnect}
        disabled={!canDisconnect}
      >
        <Unplug class="ny-icon ny-icon--sm" aria-hidden="true" />
        연결 해제
      </button>

      <ThemeSwitcher {theme} onChange={onThemeChange} />

      <button class="ny-button ny-button--subtle ny-button--sm" type="button" onclick={onOpenInfo}>
        <Info class="ny-icon ny-icon--sm" aria-hidden="true" />
        읽기 전용 안내
      </button>
    </div>
  </div>
</header>
