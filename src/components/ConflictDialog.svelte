<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { conflictFieldLabelKo } from '../lib/format.js';
  import { t } from '../lib/i18n.js';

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
    <h2 id="conflict-dialog-title" class="ny-section-title">{t('conflictDialog.title')}</h2>
    <p id="conflict-dialog-desc" class="ny-ui-body ssu-muted">
      {t('conflictDialog.body')}
    </p>

    <div class="ny-stack ssu-stack-tight">
      <span class="ny-field__label">{t('conflictDialog.changedOnMouse')}</span>
      <ul class="ssu-plain-list">
        {#each conflictFields as field (field)}
          <li>{conflictFieldLabelKo(field)}</li>
        {/each}
      </ul>
    </div>

    {#if changes.length > 0}
      <div class="ny-stack ssu-stack-tight">
        <span class="ny-field__label">{t('conflictDialog.changedByMe')}</span>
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
      {t('conflictDialog.refresh')}
    </button>
    <button class="ny-button ny-button--danger" type="button" onclick={overwrite}>
      {t('conflictDialog.overwrite')}
    </button>
  </div>
</dialog>
