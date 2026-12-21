<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { resolveLodMm } from 'libyolk';
  import type { DecodedConfig } from 'libyolk';
  import type { DriverDraft } from '../lib/driver-draft.js';
  import { decodedButtonActionLabelKo, buttonSlotShortLabelKo } from '../lib/format.js';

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

  interface SvgButton {
    readonly slot: number;
    readonly label: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly rx: number;
    readonly text: string;
    readonly textX: number;
    readonly textY: number;
  }

  const svgButtons: readonly SvgButton[] = [
    { slot: 0, label: '좌클릭', x: 58, y: 24, width: 44, height: 74, rx: 14, text: '좌', textX: 80, textY: 62 },
    { slot: 1, label: '우클릭', x: 118, y: 24, width: 44, height: 74, rx: 14, text: '우', textX: 140, textY: 62 },
    { slot: 6, label: '휠 위로', x: 97, y: 20, width: 26, height: 18, rx: 8, text: '↑', textX: 110, textY: 33 },
    { slot: 2, label: '휠 클릭', x: 97, y: 42, width: 26, height: 34, rx: 10, text: '휠', textX: 110, textY: 62 },
    { slot: 7, label: '휠 아래로', x: 97, y: 80, width: 26, height: 18, rx: 8, text: '↓', textX: 110, textY: 93 },
    { slot: 3, label: '앞으로', x: 30, y: 92, width: 22, height: 32, rx: 9, text: '앞', textX: 41, textY: 112 },
    { slot: 4, label: '뒤로', x: 30, y: 130, width: 22, height: 32, rx: 9, text: '뒤', textX: 41, textY: 150 },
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

  const activeStage = $derived(
    draft.stages[Math.min(draft.activeStageIndex, Math.max(0, draft.cpiStageCount - 1))] ?? null,
  );
  const activeCpiLabel = $derived.by(() => {
    if (!activeStage) return '—';
    if (activeStage.xySplit) {
      return `${activeStage.x.toLocaleString('ko-KR')} × ${activeStage.y.toLocaleString('ko-KR')}`;
    }
    return `${activeStage.x.toLocaleString('ko-KR')} CPI`;
  });
  const lodLabel = $derived.by(() => {
    const mm = resolveLodMm(draft.lodIndex, draft.glassMode);
    return mm === null ? '—' : `${mm.toFixed(1)} mm`;
  });
</script>

<div class="ny-panel ny-material--layer ssu-mouse-aside">
  <div class="ny-stack">
    <div class="ny-stack">
      <h2 class="ny-section-title">OP1 8K v2</h2>
      <p class="ny-caption">마우스 그림이나 목록에서 버튼을 골라 매핑을 바꿀 수 있어요.</p>
    </div>

    <svg class="ssu-mouse-svg" viewBox="0 0 220 300" role="group" aria-label="OP1 8K v2 버튼 다이어그램">
      <path
        class="ssu-svg-body"
        d="M110 12 C152 12 174 48 174 104 L174 190 C174 242 150 286 110 286 C70 286 46 242 46 190 L46 104 C46 48 68 12 110 12 Z"
      />
      <path d="M110 14 L110 108" stroke="var(--border)" stroke-width="1.2" />
      {#each svgButtons as button (button.slot)}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (SVG buttons are keyboard-operable) -->
        <g
          class="ssu-svg-button"
          class:is-selected={selectedSlot === button.slot}
          role="button"
          tabindex="0"
          aria-label={`${button.label} 매핑 편집`}
          onclick={() => activate(button.slot)}
          onkeydown={(event) => svgKeydown(event, button.slot)}
        >
          <rect x={button.x} y={button.y} width={button.width} height={button.height} rx={button.rx} />
          <text x={button.textX} y={button.textY} text-anchor="middle">{button.text}</text>
        </g>
      {/each}
    </svg>
  </div>

  <ul class="ny-list--compact ssu-mapping-list" aria-label="버튼 매핑 요약">
    {#each mappingSlots as slot (slot)}
      <li class="ny-list-row">
        <button
          class="ssu-row-button"
          class:is-selected={selectedSlot === slot}
          type="button"
          onclick={() => activate(slot)}
          aria-label={`${buttonSlotShortLabelKo(slot)} 매핑 편집: ${actionLabel(slot)}`}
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
    왼손잡이 모드
  </label>

  <div class="ssu-core-summary" aria-label="현재 핵심 설정">
    <div>
      <span class="ny-caption">활성 CPI</span>
      <span class="ny-data-value">{activeCpiLabel}</span>
    </div>
    <div>
      <span class="ny-caption">폴링레이트</span>
      <span class="ny-data-value">{draft.pollingHz.toLocaleString('ko-KR')} Hz</span>
    </div>
    <div>
      <span class="ny-caption">LOD</span>
      <span class="ny-data-value">{lodLabel}</span>
    </div>
  </div>
</div>
