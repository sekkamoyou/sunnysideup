<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { CircleExclamationPoint as CircleAlert, Info, Mouse, Usb } from '@lucide/svelte';
  import type { PendingCommitView } from '../lib/pending-commit.js';
  import { errorHintKo, errorTitleKo } from '../lib/errors.js';
  import type { SunnyStoreError, SunnyStorePhase } from '../lib/session-store.js';

  interface Props {
    webHidSupported: boolean;
    phase: SunnyStorePhase;
    error: SunnyStoreError | null;
    pending: PendingCommitView | null;
    onConnectReal: () => void;
    onStartVirtual: () => void;
  }

  let { webHidSupported, phase, error, pending, onConnectReal, onStartVirtual }: Props = $props();

  const busy = $derived(phase === 'requesting' || phase === 'connecting');
</script>

<section class="ssu-landing ny-panel ny-panel--spacious ny-material--layer" aria-labelledby="landing-title">
  <div class="ssu-landing__art" aria-hidden="true">
    <svg viewBox="0 0 180 120" class="ssu-landing-svg" fill="none">
      <rect x="52" y="14" width="76" height="94" rx="34" stroke="var(--border-strong)" stroke-width="1.6" />
      <path d="M90 16v40" stroke="var(--border-strong)" stroke-width="1.4" />
      <path d="M66 34c0-8 6-16 14-18" stroke="var(--border)" stroke-width="1.4" stroke-linecap="round" />
      <rect x="84" y="26" width="12" height="26" rx="6" stroke="var(--accent)" stroke-width="1.6" />
      <path d="M90 38v6" stroke="var(--accent)" stroke-width="1.6" stroke-linecap="round" />
      <rect x="40" y="42" width="10" height="18" rx="5" stroke="var(--border-strong)" stroke-width="1.4" />
      <rect x="40" y="64" width="10" height="18" rx="5" stroke="var(--border-strong)" stroke-width="1.4" />
      <path d="M90 108v0" stroke="var(--border)" />
    </svg>
  </div>

  <div class="ny-stack ssu-landing__copy">
    <h2 id="landing-title" class="ny-page-title">OP1 8K v2를 연결해 주세요</h2>
    <p class="ny-ui-body">
      마우스를 연결하면 저장된 CPI, 폴링레이트, 센서와 버튼 설정을 불러옵니다. 기기가 없어도 가상 기기로 모든 설정
      화면을 체험할 수 있어요.
    </p>
  </div>

  {#if !webHidSupported}
    <div class="ny-alert ny-alert--warn">
      <CircleAlert class="ny-icon" aria-hidden="true" />
      <div>
        <strong>이 브라우저는 WebHID를 지원하지 않아요</strong>
        <p>실물 마우스 연결은 Chrome이나 Edge에서 사용할 수 있어요. 가상 기기로 미리보기는 지금도 그대로 동작해요.</p>
      </div>
    </div>
  {/if}

  {#if pending}
    <div class="ny-alert ny-alert--warn" role="status">
      <CircleAlert class="ny-icon" aria-hidden="true" />
      <div>
        <strong>이전에 마우스에 적용한 설정이 끝까지 확인되지 않았어요</strong>
        <p>
          마우스를 다시 연결한 뒤 ‘마우스에서 다시 읽기’로 실제 설정을 확인해 주세요. 만약 적용이 됐다면 설정이
          반영되어 있을 수 있어요.
        </p>
      </div>
    </div>
  {/if}

  {#if error}
    <div class="ny-alert ny-alert--danger" role="alert">
      <CircleAlert class="ny-icon" aria-hidden="true" />
      <div>
        <strong>{errorTitleKo(error.code)}</strong>
        <p>{errorHintKo(error.code)}</p>
        <p class="ssu-mono">{error.message} ({error.code})</p>
      </div>
    </div>
  {/if}

  <div class="ny-actions ssu-landing__actions">
    <button
      class="ny-button"
      type="button"
      onclick={onConnectReal}
      disabled={busy || !webHidSupported}
      aria-busy={phase === 'requesting'}
    >
      {#if phase !== 'requesting'}
        <Usb class="ny-icon" aria-hidden="true" />
      {/if}
      <span class="ny-button__label">마우스 연결</span>
      {#if phase === 'requesting'}
        <span class="ny-spinner" aria-hidden="true"></span>
        <span class="ny-visually-hidden">기기 선택을 기다리는 중</span>
      {/if}
    </button>
    <button
      class="ny-button ny-button--secondary"
      type="button"
      onclick={onStartVirtual}
      disabled={busy}
      aria-busy={phase === 'connecting'}
    >
      {#if phase !== 'connecting'}
        <Mouse class="ny-icon" aria-hidden="true" />
      {/if}
      <span class="ny-button__label">가상 기기로 미리보기</span>
      {#if phase === 'connecting'}
        <span class="ny-spinner" aria-hidden="true"></span>
        <span class="ny-visually-hidden">가상 기기를 연결하는 중</span>
      {/if}
    </button>
  </div>

  <p class="ny-caption ssu-landing__note">
    <Info class="ny-icon ny-icon--sm" aria-hidden="true" />
    가상 기기에서는 모든 설정을 자유롭게 바꾸고 적용할 수 있어요. 실물 마우스는 USBPcap 검증이 끝날 때까지 읽기
    전용이에요.
  </p>
</section>
