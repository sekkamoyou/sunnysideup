<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { resolveLodMm } from 'libyolk';
  import type { DriverDraft } from '../lib/driver-draft.js';
  import { decodedButtonActionLabelKo, buttonSlotShortLabelKo } from '../lib/format.js';
  import { formatNumber, t, type MessageKey } from '../lib/i18n.js';

  interface Props {
    draft: DriverDraft;
    selectedSlot: number | null;
    leftHanded: boolean;
    onSelectButton: (slot: number) => void;
    onOpenMapping: (slot: number) => void;
    onToggleLeftHanded: (checked: boolean) => void;
  }

  let { draft, selectedSlot, leftHanded, onSelectButton, onOpenMapping, onToggleLeftHanded }: Props =
    $props();

  let hoveredSlot = $state<number | null>(null);

  interface SvgButton {
    readonly slot: number;
    readonly labelKey: MessageKey;
    readonly path: string;
  }

  const svgButtons: readonly SvgButton[] = [
    {
      slot: 0,
      labelKey: 'action.mouse.left',
      path: 'M 108.8 37 L 95 37 C 81 37 70 42 64.3 49.5 C 60.3 55 58.5 64.5 58.5 77 L 58.5 109.5 C 58.5 116.5 61.8 122 68.5 122 L 108.8 122 L 108.8 97 L 101.5 97 L 101.5 63.5 C 101.5 57.2 103.5 53.2 108.8 52.3 Z',
    },
    {
      slot: 1,
      labelKey: 'action.mouse.right',
      path: 'M 111.2 37 L 125 37 C 139 37 150 42 155.7 49.5 C 159.7 55 161.5 64.5 161.5 77 L 161.5 109.5 C 161.5 116.5 158.2 122 151.5 122 L 111.2 122 L 111.2 97 L 118.5 97 L 118.5 63.5 C 118.5 57.2 116.5 53.2 111.2 52.3 Z',
    },
    {
      slot: 6,
      labelKey: 'diagram.wheelUp',
      path: 'M 103.6 56.8 L 110 52.1 L 116.4 56.8 L 114.2 57.9 L 110 54.9 L 105.8 57.9 Z',
    },
    {
      slot: 2,
      labelKey: 'action.mouse.middle',
      path: 'M 109 57.5 L 111 57.5 A 6 6 0 0 1 117 63.5 L 117 82.5 A 6 6 0 0 1 111 88.5 L 109 88.5 A 6 6 0 0 1 103 82.5 L 103 63.5 A 6 6 0 0 1 109 57.5 Z',
    },
    {
      slot: 7,
      labelKey: 'diagram.wheelDown',
      path: 'M 103.6 90.2 L 105.8 89.1 L 110 92.1 L 114.2 89.1 L 116.4 90.2 L 110 94.1 Z',
    },
    {
      slot: 3,
      labelKey: 'action.mouse.forward',
      path: 'M 55.3 104.2 C 52.2 105.8 50 110 49.2 116.2 C 48.5 121.5 48.5 127.5 49.3 132 C 49.8 134 51.5 134.8 53.5 134.2 L 55.3 133.8 Z',
    },
    {
      slot: 4,
      labelKey: 'action.mouse.back',
      path: 'M 55.3 137.8 C 51.8 139.8 49.8 144.8 49.1 151 C 48.5 157.2 48.8 163 49.8 167.2 C 50.3 169.2 52 170 54 169.4 L 55.3 169 Z',
    },
  ];

  const mappingSlots = [0, 1, 2, 3, 4, 6, 7] as const;

  function buttonFor(slot: number) {
    return draft.buttons.find((button) => button.slot === slot) ?? null;
  }

  function actionLabel(slot: number): string {
    const button = buttonFor(slot);
    return button ? decodedButtonActionLabelKo(button.action) : '—';
  }

  function activate(slot: number): void {
    onSelectButton(slot);
    onOpenMapping(slot);
  }

  function svgKeydown(event: KeyboardEvent, slot: number): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      activate(slot);
    }
  }

  function enterHover(slot: number): void {
    hoveredSlot = slot;
  }

  function leaveHover(slot: number): void {
    if (hoveredSlot === slot) hoveredSlot = null;
  }

  const activeStage = $derived(
    draft.stages[Math.min(draft.activeStageIndex, Math.max(0, draft.cpiStageCount - 1))] ?? null,
  );
  const activeCpiLabel = $derived.by(() => {
    if (!activeStage) return '—';
    if (activeStage.xySplit) {
      return `${formatNumber(activeStage.x)} × ${formatNumber(activeStage.y)}`;
    }
    return `${formatNumber(activeStage.x)} CPI`;
  });
  const lodLabel = $derived.by(() => {
    const mm = resolveLodMm(draft.lodIndex, draft.glassMode);
    return mm === null ? '—' : `${mm.toFixed(1)} mm`;
  });
</script>

<div class="ny-panel ny-material--layer ssu-mouse-aside">
  <div class="ny-stack">
    <h2 class="ny-section-title">OP1 8K v2</h2>

    <svg class="ssu-mouse-svg" viewBox="0 0 220 300" role="group" aria-label={t('stage.diagramAria')}>
      <path class="ssu-svg-cable" d="M 110 4 L 110 20" />
      <path
        class="ssu-svg-strain"
        d="M 104.2 36 L 105.8 29.5 L 104.6 23.5 L 106.5 20 L 113.5 20 L 115.4 23.5 L 114.2 29.5 L 115.8 36 Z"
      />
      <path
        class="ssu-svg-strain-line"
        d="M 106.4 24.5 H 113.6 M 105.8 29 H 114.2 M 105.2 33.5 H 114.8"
      />

      <path
        class="ssu-svg-body"
        d="M 110 34 C 124 34 138 36 148 41.5 C 157 46.5 162.5 54 164.3 64 C 165.2 70 165.4 79 165.4 90 L 165.4 112 C 165.6 122 166 132 166 142 C 166 154 165.8 164 166 174 C 166.6 183 168.8 192 170.2 201 C 170.8 206 171 211 170.2 216 C 166.5 244 143 270 110 270 C 77 270 53.5 244 49.8 216 C 49 211 49.2 206 49.8 201 C 51.2 192 53.4 183 54 174 C 54.2 164 54 154 54 142 C 54 132 54.4 122 54.6 112 L 54.6 90 C 54.6 79 54.8 70 55.7 64 C 57.5 54 63 46.5 72 41.5 C 82 36 96 34 110 34 Z"
      />
      <path
        class="ssu-svg-ledge"
        d="M 110 37.2 C 123 37.2 136 39.2 145.5 44.3 C 153.5 48.7 158.6 55.5 160.2 64.6 C 161 70.4 161.2 79 161.2 90 L 161.2 112 C 161.4 122 161.8 132 161.8 142 C 161.8 154 161.6 164 161.8 174 C 162.4 183 164.5 192 165.9 201 C 166.4 205 166.5 210 165.8 214.5 C 162.2 239.5 140.5 263.8 110 263.8 C 79.5 263.8 57.8 239.5 54.2 214.5 C 53.5 210 53.6 205 54.1 201 C 55.5 192 57.6 183 58.2 174 C 58.4 164 58.2 154 58.2 142 C 58.2 132 58.6 122 58.8 112 L 58.8 90 C 58.8 79 59 70.4 59.8 64.6 C 61.4 55.5 66.5 48.7 74.5 44.3 C 84 39.2 97 37.2 110 37.2 Z"
      />

      {#each svgButtons.filter((button) => button.slot === 3 || button.slot === 4) as button (button.slot)}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (SVG buttons are keyboard-operable) -->
        <g
          class="ssu-svg-button"
          class:is-selected={selectedSlot === button.slot}
          class:is-hovered={hoveredSlot === button.slot}
          role="button"
          tabindex="0"
          aria-label={t('diagram.editAria', { label: t(button.labelKey) })}
          onclick={() => activate(button.slot)}
          onkeydown={(event) => svgKeydown(event, button.slot)}
          onpointerenter={() => enterHover(button.slot)}
          onpointerleave={() => leaveHover(button.slot)}
          onfocus={() => enterHover(button.slot)}
          onblur={() => leaveHover(button.slot)}
        >
          <path class="ssu-svg-target" d={button.path} />
        </g>
      {/each}

      {#each svgButtons.filter((button) => button.slot === 0 || button.slot === 1) as button (button.slot)}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (SVG buttons are keyboard-operable) -->
        <g
          class="ssu-svg-button"
          class:is-selected={selectedSlot === button.slot}
          class:is-hovered={hoveredSlot === button.slot}
          role="button"
          tabindex="0"
          aria-label={t('diagram.editAria', { label: t(button.labelKey) })}
          onclick={() => activate(button.slot)}
          onkeydown={(event) => svgKeydown(event, button.slot)}
          onpointerenter={() => enterHover(button.slot)}
          onpointerleave={() => leaveHover(button.slot)}
          onfocus={() => enterHover(button.slot)}
          onblur={() => leaveHover(button.slot)}
        >
          <path class="ssu-svg-target" d={button.path} />
        </g>
      {/each}

      <path
        class="ssu-svg-wheel-well"
        d="M 103 52 Q 103 49.5 110 49.5 Q 117 49.5 117 52 L 117 91 Q 117 94 110 94 Q 103 94 103 91 Z"
      />

      {#each svgButtons.filter((button) => button.slot === 6 || button.slot === 2 || button.slot === 7) as button (button.slot)}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (SVG buttons are keyboard-operable) -->
        <g
          class="ssu-svg-button"
          class:is-selected={selectedSlot === button.slot}
          class:is-hovered={hoveredSlot === button.slot}
          role="button"
          tabindex="0"
          aria-label={t('diagram.editAria', { label: t(button.labelKey) })}
          onclick={() => activate(button.slot)}
          onkeydown={(event) => svgKeydown(event, button.slot)}
          onpointerenter={() => enterHover(button.slot)}
          onpointerleave={() => leaveHover(button.slot)}
          onfocus={() => enterHover(button.slot)}
          onblur={() => leaveHover(button.slot)}
        >
          <path class="ssu-svg-target" d={button.path} />
          {#if button.slot === 2}
            <path
              class="ssu-svg-tick"
              d="M 105.3 63 H 114.7 M 105.3 67.5 H 114.7 M 105.3 72 H 114.7 M 105.3 76.5 H 114.7 M 105.3 81 H 114.7 M 105.3 85 H 114.7"
            />
          {/if}
        </g>
      {/each}
    </svg>
  </div>

  <ul class="ny-list--compact ssu-mapping-list" aria-label={t('diagram.listAria')}>
    {#each mappingSlots as slot (slot)}
      <li class="ny-list-row">
        <button
          class="ssu-row-button"
          class:is-selected={selectedSlot === slot}
          class:is-hovered={hoveredSlot === slot}
          type="button"
          onclick={() => activate(slot)}
          onpointerenter={() => enterHover(slot)}
          onpointerleave={() => leaveHover(slot)}
          onfocus={() => enterHover(slot)}
          onblur={() => leaveHover(slot)}
          aria-label={`${t('diagram.editAria', { label: buttonSlotShortLabelKo(slot) })}: ${actionLabel(slot)}`}
        >
          <span>{buttonSlotShortLabelKo(slot)}</span>
          <span class="ny-caption">{actionLabel(slot)}</span>
        </button>
      </li>
    {/each}
  </ul>

  <label class="ny-choice">
    <input
      class="ny-checkbox"
      type="checkbox"
      checked={leftHanded}
      onchange={(event) => onToggleLeftHanded(event.currentTarget.checked)}
    />
    {t('stage.leftHanded')}
  </label>

  <div class="ssu-core-summary" aria-label={t('diagram.summaryAria')}>
    <div>
      <span class="ny-caption">{t('diagram.activeCpi')}</span>
      <span class="ny-data-value">{activeCpiLabel}</span>
    </div>
    <div>
      <span class="ny-caption">{t('diagram.polling')}</span>
      <span class="ny-data-value">{t('common.hz', { value: formatNumber(draft.pollingHz) })}</span>
    </div>
    <div>
      <span class="ny-caption">{t('diagram.lod')}</span>
      <span class="ny-data-value">{lodLabel}</span>
    </div>
  </div>
</div>
