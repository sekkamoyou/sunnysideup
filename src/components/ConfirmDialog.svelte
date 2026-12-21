<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { t } from '../lib/i18n.js';
  interface Props {
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    cancelLabel?: string;
    danger?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
  }

  let {
    open,
    title,
    description,
    confirmLabel,
    cancelLabel = '',
    danger = true,
    onConfirm,
    onCancel,
  }: Props = $props();

  let dialogEl: HTMLDialogElement | null = $state(null);
  let cancelButton: HTMLButtonElement | null = $state(null);
  let suppressClose = false;

  $effect(() => {
    const isOpen = open;
    const dialog = dialogEl;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) dialog.showModal();
      cancelButton?.focus();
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
    if (open) onCancel();
  }

  function cancel(): void {
    suppressClose = true;
    dialogEl?.close();
    onCancel();
  }

  function confirm(): void {
    suppressClose = true;
    dialogEl?.close();
    onConfirm();
  }
</script>

<dialog
  class="ny-dialog"
  role="alertdialog"
  aria-labelledby="confirm-dialog-title"
  aria-describedby="confirm-dialog-desc"
  bind:this={dialogEl}
  onclose={handleClose}
>
  <div class="ny-stack">
    <h2 id="confirm-dialog-title" class="ny-section-title">{title}</h2>
    <p id="confirm-dialog-desc" class="ny-ui-body ssu-muted">{description}</p>
  </div>
  <div class="ny-actions ssu-dialog-actions">
    <button class="ny-button ny-button--secondary" type="button" bind:this={cancelButton} onclick={cancel}>
      {cancelLabel || t('common.cancel')}
    </button>
    <button class={danger ? 'ny-button ny-button--danger' : 'ny-button'} type="button" onclick={confirm}>
      {confirmLabel}
    </button>
  </div>
</dialog>
