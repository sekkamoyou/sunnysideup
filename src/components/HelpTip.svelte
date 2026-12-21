<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts" module>
  let helpTipSeq = 0;
</script>

<script lang="ts">
  import { CircleQuestionMark as CircleHelp } from '@lucide/svelte';
  import { t } from '../lib/i18n.js';

  interface Props {
    label: string;
    text: string;
    end?: boolean;
  }

  let { label, text, end = false }: Props = $props();

  const id = `ssu-help-${++helpTipSeq}`;
  let open = $state(false);
  let anchorEl: HTMLSpanElement | null = $state(null);

  function show(): void {
    open = true;
  }

  function hide(): void {
    open = false;
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    if (open && event.key === 'Escape') {
      hide();
    }
  }

  function onWindowPointerDown(event: PointerEvent): void {
    if (open && anchorEl && !anchorEl.contains(event.target as Node)) hide();
  }
</script>

<svelte:window onkeydown={onWindowKeydown} onpointerdown={onWindowPointerDown} />

<span class="ny-tooltip-anchor ssu-help" bind:this={anchorEl}>
  <button
    class="ny-button ny-button--transparent ny-button--icon ssu-help__btn"
    type="button"
    aria-label={t('common.helpAria', { label })}
    aria-describedby={id}
    aria-expanded={open}
    onclick={() => (open ? hide() : show())}
    onpointerenter={show}
    onpointerleave={hide}
    onfocus={show}
    onblur={hide}
  >
    <CircleHelp class="ny-icon" aria-hidden="true" />
  </button>
  <span class="ny-tooltip {end ? 'ny-tooltip--end' : ''}" role="tooltip" {id} hidden={!open}>{text}</span>
</span>

<style>
  .ssu-help {
    display: inline-flex;
    flex: none;
  }

  .ssu-help__btn {
    width: 32px;
    min-height: 32px;
    height: 32px;
    padding: 0;
    color: var(--text-2);
    background: transparent;
  }

  .ssu-help__btn :global(.ny-icon) {
    width: 16px;
    height: 16px;
  }

  .ny-tooltip {
    top: calc(100% + var(--space-1));
  }
</style>
