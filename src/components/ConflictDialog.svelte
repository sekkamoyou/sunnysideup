<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { conflictFieldLabelKo } from '../lib/format.js';

  interface Props {
    open: boolean;
    conflictFields: readonly string[];
    changes: readonly string[];
    onRefresh: () => void;
    onOverwrite: () => void;
  }

  let { open, conflictFields, changes, onRefresh, onOverwrite }: Props = $props();

  let dialogEl: HTMLDialogElement | null = $state(null);
  let refreshButton: HTMLButtonElement | null = $state(null);
  let suppressClose = false;

  $effect(() => {
    const isOpen = open;
    const dialog = dialogEl;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) dialog.showModal();
      refreshButton?.focus();
    } else if (dialog.open) {
      suppressClose = true;
      dialog.close();
    }
  });

  function handleClose(): void {
    if (suppressClose) {
      suppressClose = false;
      return;
    }
    if (open) onRefresh();
  }

  function refresh(): void {
    suppressClose = true;
    dialogEl?.close();
    onRefresh();
  }

  function overwrite(): void {
    suppressClose = true;
    dialogEl?.close();
    onOverwrite();
  }
</script>

<dialog
  class="ny-dialog"
  aria-labelledby="conflict-dialog-title"
  aria-describedby="conflict-dialog-desc"
  bind:this={dialogEl}
  onclose={handleClose}
>
  <div class="ny-stack">
    <h2 id="conflict-dialog-title" class="ny-section-title">마우스 설정이 바뀌었어요</h2>
    <p id="conflict-dialog-desc" class="ny-ui-body ssu-muted">
      마지막으로 읽은 뒤 마우스에서 같은 항목이 바뀌었어요. 새로 읽어서 확인하거나, 내 편집 내용으로 덮어쓸 수
      있어요.
    </p>

    <div class="ny-stack ssu-stack-tight">
      <span class="ny-field__label">마우스에서 바뀐 항목</span>
      <ul class="ssu-plain-list">
        {#each conflictFields as field (field)}
          <li>{conflictFieldLabelKo(field)}</li>
        {/each}
      </ul>
    </div>

    {#if changes.length > 0}
      <div class="ny-stack ssu-stack-tight">
        <span class="ny-field__label">내가 바꾼 항목</span>
        <ul class="ssu-plain-list">
          {#each changes as change (change)}
            <li>{change}</li>
          {/each}
        </ul>
      </div>
    {/if}
  </div>
  <div class="ny-actions ssu-dialog-actions">
    <button
      class="ny-button ny-button--secondary"
      type="button"
      bind:this={refreshButton}
      onclick={refresh}
    >
      마우스 설정으로 새로고침
    </button>
    <button class="ny-button ny-button--danger" type="button" onclick={overwrite}>
      내 편집 내용으로 덮어쓰기
    </button>
  </div>
</dialog>
