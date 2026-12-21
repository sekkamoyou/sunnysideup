<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import type { DecodedConfig } from 'libyolk';
  import type { DriverDraft } from '../lib/driver-draft.js';
  import type { SectionTab } from '../lib/sections.js';
  import ButtonsPanel from './ButtonsPanel.svelte';
  import PerformancePanel from './PerformancePanel.svelte';
  import SensorPanel from './SensorPanel.svelte';

  interface Props {
    draft: DriverDraft | null;
    base: DecodedConfig | null;
    activeTab: SectionTab;
    selectedStage: number;
    selectedSlot: number;
    devicePollingHz: number;
    onSelectStage: (index: number) => void;
    onUpdate: (mutator: (draft: DriverDraft) => void) => void;
  }

  let {
    draft,
    base,
    activeTab,
    selectedStage,
    selectedSlot,
    devicePollingHz,
    onSelectStage,
    onUpdate,
  }: Props = $props();
</script>

<div class="ssu-settings" class:ssu-settings--idle={draft === null}>
  {#if activeTab === 'performance' || draft === null || base === null}
    <PerformancePanel
      {draft}
      {base}
      {selectedStage}
      {onSelectStage}
      {onUpdate}
    />
  {:else if activeTab === 'buttons'}
    <ButtonsPanel {draft} {base} {selectedSlot} {onUpdate} />
  {:else}
    <SensorPanel {draft} {base} {devicePollingHz} {onUpdate} />
  {/if}
</div>
