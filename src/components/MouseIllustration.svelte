<!-- SPDX-License-Identifier: MPL-2.0 -->
<script lang="ts">
  import {
    CONNECTED_MOUSE_VECTORS,
    IDLE_OUTLINE_VECTORS,
    SENSOR_AXIS_CENTER,
    SENSOR_MOUSE_VECTORS,
    sensorArcPath,
    type DesignVectorShape,
  } from '../lib/design-vectors.js';

  type Variant = 'outline' | 'connected' | 'sensor';

  interface Props {
    variant: Variant;
    ledColor?: string;
    angleTuning?: number;
  }

  let { variant, ledColor = '#22c55e', angleTuning = 0 }: Props = $props();

  const shapes = $derived<readonly DesignVectorShape[]>(
    variant === 'outline'
      ? IDLE_OUTLINE_VECTORS
      : variant === 'connected'
        ? CONNECTED_MOUSE_VECTORS
        : SENSOR_MOUSE_VECTORS,
  );

  function shapeFill(shape: DesignVectorShape): string {
    if (variant === 'connected' && shape.name === 'op1/led-underglow') {
      return ledColor;
    }
    return shape.fill ?? 'none';
  }

  function shapeStyle(shape: DesignVectorShape): string | undefined {
    return shape.filter ? `filter:${shape.filter}` : undefined;
  }

  const AXIS_CENTER = `${SENSOR_AXIS_CENTER.x} ${SENSOR_AXIS_CENTER.y}`;

  function isRotatingAxis(shape: DesignVectorShape): boolean {
    return variant === 'sensor' && shape.name === 'sensor/axis';
  }

  function shapePath(shape: DesignVectorShape): string {
    if (shape.name === 'sensor/arc') return sensorArcPath(angleTuning);
    return shape.d ?? '';
  }

  function shapeTransform(shape: DesignVectorShape): string {
    const base = `translate(${shape.x} ${shape.y})`;
    if (!isRotatingAxis(shape) || angleTuning === 0) return base;
    return `rotate(${angleTuning} ${AXIS_CENTER}) ${base}`;
  }

  const angleLabel = $derived(
    angleTuning === 0
      ? '0°'
      : `${angleTuning > 0 ? '+' : '−'}${Math.abs(angleTuning)}°`,
  );
</script>

{#snippet renderShape(shape: DesignVectorShape)}
  {#if shape.kind === 'ellipse'}
    <ellipse
      data-vector={shape.name}
      cx={shape.cx}
      cy={shape.cy}
      rx={shape.rx}
      ry={shape.ry}
      fill={shapeFill(shape)}
      fill-opacity={shape.opacity}
      stroke={shape.stroke}
      stroke-width={shape.strokeWidth}
      style={shapeStyle(shape)}
    />
  {:else}
    <path
      data-vector={shape.name}
      d={shapePath(shape)}
      transform={shapeTransform(shape)}
      data-rotation={isRotatingAxis(shape) ? angleTuning : undefined}
      fill={shapeFill(shape)}
      fill-rule={shape.fillRule}
      fill-opacity={shape.opacity}
      stroke={shape.stroke}
      stroke-width={shape.strokeWidth}
      stroke-linecap="round"
      stroke-linejoin="round"
      style={shapeStyle(shape)}
    />
  {/if}
{/snippet}

<svg
  class="ssu-mouse-svg ssu-mouse-svg--{variant}"
  viewBox="0 0 206 402"
  role="presentation"
  aria-hidden="true"
  focusable="false"
  data-illustration={variant}
  data-led-color={variant === 'connected' ? ledColor : undefined}
  data-axis-rotation={variant === 'sensor' ? angleTuning : undefined}
>
  {#if variant !== 'outline'}
    <defs>
      <linearGradient id="ssu-mouse-body" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffffff" />
        <stop offset="1" stop-color="#e3eaf1" />
      </linearGradient>
      <linearGradient id="ssu-mouse-button" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffffff" />
        <stop offset="1" stop-color="#f1f5f9" />
      </linearGradient>
      <linearGradient id="ssu-sensor-body" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#35404e" />
        <stop offset="1" stop-color="#1b2531" />
      </linearGradient>
      <linearGradient id="ssu-sensor-skate" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#f4f8fc" />
        <stop offset="1" stop-color="#ccdae6" />
      </linearGradient>
      <linearGradient id="ssu-sensor-label" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#8b98a5" />
        <stop offset="0.45" stop-color="#657381" />
        <stop offset="0.75" stop-color="#2a3542" />
        <stop offset="1" stop-color="#111923" />
      </linearGradient>
    </defs>
  {/if}
  {#each shapes as shape (shape.name)}
    {@render renderShape(shape)}
  {/each}
  {#if variant === 'sensor'}
    <text
      class="ssu-sensor-angle-value"
      x={SENSOR_AXIS_CENTER.x}
      y="97"
      text-anchor="middle"
      data-angle-tuning={angleTuning}
    >{angleLabel}</text>
  {/if}
</svg>

<style>
  .ssu-mouse-svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  .ssu-sensor-angle-value {
    fill: #e8f2fb;
    font-family: var(--font);
    font-size: 14px;
    font-weight: 700;
  }
</style>
