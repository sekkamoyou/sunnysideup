<script lang="ts">
  import { ShieldCheck } from '@lucide/svelte';

  interface Props {
    open: boolean;
    onClose: () => void;
  }

  let { open, onClose }: Props = $props();
  let dialogEl: HTMLDialogElement | null = $state(null);
  let closeButton: HTMLButtonElement | null = $state(null);

  $effect(() => {
    const isOpen = open;
    const dialog = dialogEl;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) dialog.showModal();
      closeButton?.focus();
    } else if (dialog.open) {
      dialog.close();
    }
  });

  function handleClose(): void {
    if (open) onClose();
  }

  function closeDialog(): void {
    dialogEl?.close();
  }
</script>

<dialog
  class="ny-dialog"
  bind:this={dialogEl}
  aria-labelledby="info-dialog-title"
  aria-describedby="info-dialog-desc"
  onclose={handleClose}
>
  <div class="app-dialog-stack">
    <div class="app-inline">
      <ShieldCheck class="ny-icon ny-icon--lg" aria-hidden="true" />
      <h2 id="info-dialog-title" class="ny-section-title app-dialog-title">읽기 전용 진단 도구</h2>
    </div>
    <p id="info-dialog-desc" class="app-dialog-desc">
      SunnySideUp은 OP1 8K v2의 설정을 읽기만 합니다. 펌웨어 조회(A1 02)와 설정 로드(A1 12)만 기기로 보내고,
      나머지 쓰기 명령은 라이브러리 경계에서 차단됩니다.
    </p>
    <ul class="app-dialog-list">
      <li>
        <strong>가상 기기</strong> — Phase 0에서 실측한 FW 0x0111 덤프를 그대로 재생합니다. WebHID가 없는
        브라우저에서도 동작합니다.
      </li>
      <li>
        <strong>실물 기기</strong> — Windows Chromium(Chrome/Edge)에서 WebHID로 연결합니다. 0x03 실시간
        리포트가 보이지 않으면 ‘다시 읽기’로 최신 설정을 확인하세요.
      </li>
      <li>
        <strong>스냅샷 비교</strong> — phase0 덤프 JSON, WebHID 스파이크 JSON, libyolk 진단 번들 JSON,
        Raw Hex(1,040/1,041바이트)를 A/B로 불러와 바이트 단위로 비교합니다.
      </li>
    </ul>
  </div>
  <div class="app-dialog-actions">
    <button class="ny-button" type="button" bind:this={closeButton} onclick={closeDialog}>닫기</button>
  </div>
</dialog>
