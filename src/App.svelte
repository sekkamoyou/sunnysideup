<script lang="ts">
  import { onMount } from 'svelte';
  import { CircleExclamationPoint, Info } from '@lucide/svelte';
  import { browserAdapters } from './lib/adapters.js';
  import {
    SunnySessionStore,
    type SunnyStoreState,
  } from './lib/session-store.js';
  import { SnapshotStore, type SnapshotStoreState } from './lib/snapshot-store.js';
  import { applyTheme, loadTheme, saveTheme, type ThemeMode } from './lib/theme.js';
  import AppHeader from './components/AppHeader.svelte';
  import DiagnosticsTab from './components/DiagnosticsTab.svelte';
  import FieldMapTab from './components/FieldMapTab.svelte';
  import InfoDialog from './components/InfoDialog.svelte';
  import OverviewTab from './components/OverviewTab.svelte';
  import SnapshotDiffTab from './components/SnapshotDiffTab.svelte';

  type TabId = 'overview' | 'diff' | 'diagnostics' | 'fields';

  const tabs: readonly { id: TabId; label: string }[] = [
    { id: 'overview', label: '요약' },
    { id: 'diff', label: '스냅샷 비교' },
    { id: 'diagnostics', label: '진단' },
    { id: 'fields', label: '필드 맵' },
  ];

  const sessionStore = new SunnySessionStore(browserAdapters);
  const snapshotStore = new SnapshotStore();

  let viewState: SunnyStoreState = $state(sessionStore.getState());
  let snapshots: SnapshotStoreState = $state(snapshotStore.getState());
  let theme: ThemeMode = $state(loadTheme());
  let activeTab: TabId = $state('overview');
  let infoOpen = $state(false);
  let tablistEl: HTMLDivElement | null = $state(null);

  const snapshot = $derived(viewState.session);
  const mirror = $derived(snapshot?.mirror ?? null);
  const decoded = $derived(mirror?.decoded ?? null);
  const busy = $derived(viewState.phase === 'requesting' || viewState.phase === 'connecting');

  onMount(() => {
    const unsubscribeSession = sessionStore.subscribe((next) => {
      viewState = next;
    });
    const unsubscribeSnapshots = snapshotStore.subscribe((next) => {
      snapshots = next;
    });
    void sessionStore.startVirtual();
    return () => {
      unsubscribeSession();
      unsubscribeSnapshots();
      void sessionStore.destroy();
    };
  });

  $effect(() => {
    applyTheme(theme);
  });

  function changeTheme(mode: ThemeMode): void {
    theme = mode;
    saveTheme(mode);
  }

  function startVirtual(): void {
    void sessionStore.startVirtual();
  }

  function connectReal(): void {
    void sessionStore.connectReal();
  }

  function refresh(): void {
    void sessionStore.refresh();
  }

  function disconnect(): void {
    void sessionStore.disconnect();
  }

  function openInfo(): void {
    infoOpen = true;
  }

  function closeInfo(): void {
    infoOpen = false;
  }

  function errorTitle(code: string): string {
    switch (code) {
      case 'TIMEOUT':
        return '응답 시간이 초과되었습니다';
      case 'POISONED':
        return '세션이 안전하게 격리되었습니다';
      case 'BUSY_EXHAUSTED':
        return '기기 응답이 지연되고 있습니다';
      case 'UNSUPPORTED_DEVICE':
        return '지원하지 않는 기기입니다';
      case 'PERMISSION_DENIED':
        return 'HID 권한이 거부되었습니다';
      case 'DISCONNECTED':
        return '기기 연결이 끊어졌습니다';
      case 'ABORTED':
        return '작업이 취소되었습니다';
      case 'BAD_FRAME':
        return '응답 프레임을 해석하지 못했습니다';
      case 'STALE_GENERATION':
        return '이전 세션 응답이 무시되었습니다';
      case 'NOT_CONNECTED':
        return '연결된 세션이 없습니다';
      default:
        return '작업을 완료하지 못했습니다';
    }
  }

  function errorHint(code: string): string {
    switch (code) {
      case 'TIMEOUT':
      case 'POISONED':
        return '세션이 잠시 잠겼습니다. 연결을 끊고 다시 연결해 주세요.';
      case 'BUSY_EXHAUSTED':
        return '공식 설정 도구가 함께 열려 있다면 종료한 뒤 다시 읽어 보세요.';
      case 'UNSUPPORTED_DEVICE':
        return 'OP1 8K v2(VID 3367, PID 1978)를 선택했는지 확인해 주세요.';
      case 'PERMISSION_DENIED':
        return '브라우저의 HID 권한을 허용한 뒤 실물 기기 연결을 다시 눌러 주세요.';
      case 'DISCONNECTED':
        return 'USB를 다시 연결하고 실물 기기 연결을 눌러 주세요. 권한은 임시로 유지됩니다.';
      case 'ABORTED':
      case 'STALE_GENERATION':
        return '다시 시도해 주세요.';
      case 'BAD_FRAME':
        return '기기 응답이 손상되었거나 지원하지 않는 형식입니다. 연결을 끊고 다시 읽어 보세요.';
      case 'NOT_CONNECTED':
        return '가상 기기로 보거나 실물 기기를 연결해 주세요.';
      default:
        return '잠시 후 다시 시도하거나 가상 기기로 전환해 주세요.';
    }
  }

  function handleTabKeydown(event: KeyboardEvent): void {
    const target = event.target;
    if (!(target instanceof HTMLElement) || target.getAttribute('role') !== 'tab') return;
    if (!tablistEl) return;
    const buttons = Array.from(tablistEl.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const currentIndex = buttons.indexOf(target as HTMLButtonElement);
    if (currentIndex < 0) return;
    let nextIndex = currentIndex;
    if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    } else if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % buttons.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = buttons.length - 1;
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const id = buttons[currentIndex]?.dataset['tab'];
      if (id === 'overview' || id === 'diff' || id === 'diagnostics' || id === 'fields') {
        activeTab = id;
      }
      return;
    } else {
      return;
    }
    event.preventDefault();
    buttons[nextIndex]?.focus();
  }
</script>

<div class="app-shell">
  <AppHeader
    state={viewState}
    {theme}
    onThemeChange={changeTheme}
    onStartVirtual={startVirtual}
    onConnectReal={connectReal}
    onRefresh={refresh}
    onDisconnect={disconnect}
    onOpenInfo={openInfo}
  />

  <main class="app-main">
    <div class="app-alert-stack">
      {#if !viewState.webHidSupported}
        <div class="ny-alert ny-alert--warn">
          <CircleExclamationPoint class="ny-icon" aria-hidden="true" />
          <div>
            <strong>이 브라우저는 WebHID를 지원하지 않습니다</strong>
            <p>
              실물 OP1 8K v2 연결은 Chrome이나 Edge에서 사용할 수 있습니다. 가상 기기 체험과 스냅샷 A/B 비교는
              지금도 그대로 동작합니다.
            </p>
          </div>
        </div>
      {/if}

      {#if viewState.error}
        <div class="ny-alert ny-alert--danger" role="alert">
          <CircleExclamationPoint class="ny-icon" aria-hidden="true" />
          <div>
            <strong>{errorTitle(viewState.error.code)}</strong>
            <p>{errorHint(viewState.error.code)}</p>
            <p class="app-mono">{viewState.error.message} ({viewState.error.code})</p>
          </div>
        </div>
      {/if}

      {#if viewState.notice}
        <div class="ny-alert">
          <Info class="ny-icon" aria-hidden="true" />
          <div>
            <p>{viewState.notice}</p>
          </div>
        </div>
      {/if}
    </div>

    <section class="app-tabs" aria-label="진단 보기">
      <div class="app-tablist-scroll">
        <div
          class="ny-tabs"
          role="tablist"
          aria-label="진단 보기"
          tabindex="-1"
          bind:this={tablistEl}
          onkeydown={handleTabKeydown}
        >
          {#each tabs as tab (tab.id)}
            <button
              id={`tab-${tab.id}`}
              class="ny-tab"
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              aria-controls={`panel-${tab.id}`}
              tabindex={activeTab === tab.id ? 0 : -1}
              data-tab={tab.id}
              onclick={() => {
                activeTab = tab.id;
              }}
            >
              {tab.label}
            </button>
          {/each}
        </div>
      </div>

      <div
        id="panel-overview"
        class="ny-tabpanel"
        role="tabpanel"
        aria-labelledby="tab-overview"
        hidden={activeTab !== 'overview'}
        tabindex="0"
      >
        <OverviewTab
          {snapshot}
          phase={viewState.phase}
          {busy}
          webHidSupported={viewState.webHidSupported}
          onRefresh={refresh}
          onStartVirtual={startVirtual}
          onConnectReal={connectReal}
        />
      </div>

      <div
        id="panel-diff"
        class="ny-tabpanel"
        role="tabpanel"
        aria-labelledby="tab-diff"
        hidden={activeTab !== 'diff'}
        tabindex="0"
      >
        <SnapshotDiffTab {snapshots} {snapshotStore} {mirror} />
      </div>

      <div
        id="panel-diagnostics"
        class="ny-tabpanel"
        role="tabpanel"
        aria-labelledby="tab-diagnostics"
        hidden={activeTab !== 'diagnostics'}
        tabindex="0"
      >
        <DiagnosticsTab
          {snapshot}
          phase={viewState.phase}
          {busy}
          onRefresh={refresh}
          onDisconnect={disconnect}
        />
      </div>

      <div
        id="panel-fields"
        class="ny-tabpanel"
        role="tabpanel"
        aria-labelledby="tab-fields"
        hidden={activeTab !== 'fields'}
        tabindex="0"
      >
        <FieldMapTab {decoded} {mirror} />
      </div>
    </section>
  </main>

  <InfoDialog open={infoOpen} onClose={closeInfo} />
</div>
