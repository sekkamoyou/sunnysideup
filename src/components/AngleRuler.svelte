<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import { t } from '../lib/i18n.js';
  interface Props {
    value: number;
    onInput: (value: number) => void;
  }

  let { value, onInput }: Props = $props();

  const ticks = Array.from({ length: 17 }, (_, index) => index);
  const ratio = $derived(Math.min(1, Math.max(0, (value + 127) / 254)));

  function handleInput(event: Event): void {
    const next = Number.parseInt((event.currentTarget as HTMLInputElement).value, 10);
    if (!Number.isFinite(next)) return;
    onInput(next);
  }
</script>

<div class="ssu-angle-ruler">
  <span class="ssu-angle-ruler__bound ssu-angle-ruler__bound--min" aria-hidden="true">−127°</span>
  <div class="ssu-angle-ruler__track-wrap">
    <div class="ssu-angle-ruler__track" aria-hidden="true"></div>
    <div class="ssu-angle-ruler__ticks" aria-hidden="true">
      {#each ticks as tick (tick)}
        <span
          class="ssu-angle-ruler__tick"
          class:is-major={tick % 4 === 0}
          style={`left:${(tick / (ticks.length - 1)) * 100}%`}
        ></span>
      {/each}
    </div>
    <span class="ssu-angle-ruler__knob" style={`left:${ratio * 100}%`} aria-hidden="true"></span>
    <input
      class="ssu-angle-ruler__range"
      type="range"
      min="-127"
      max="127"
      step="1"
      {value}
      aria-label={t('stage.angleSliderAria')}
      aria-valuetext={`${value}°`}
      oninput={handleInput}
    />
  </div>
  <span class="ssu-angle-ruler__bound ssu-angle-ruler__bound--max" aria-hidden="true">+127°</span>
</div>
