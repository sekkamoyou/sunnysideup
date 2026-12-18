<script lang="ts">
  import { Monitor, Moon, Sun } from '@lucide/svelte';
  import type { ThemeMode } from '../lib/theme.js';

  interface Props {
    theme: ThemeMode;
    onChange: (mode: ThemeMode) => void;
  }

  let { theme, onChange }: Props = $props();

  const options: readonly { mode: ThemeMode; label: string }[] = [
    { mode: 'light', label: '라이트' },
    { mode: 'dark', label: '다크' },
    { mode: 'system', label: '시스템' },
  ];
</script>

<div class="app-chip-row" role="group" aria-label="테마">
  {#each options as option (option.mode)}
    <button
      type="button"
      class="ny-chip ny-chip--sm"
      aria-pressed={theme === option.mode}
      onclick={() => onChange(option.mode)}
    >
      {#if option.mode === 'light'}
        <Sun class="ny-icon ny-icon--sm" aria-hidden="true" />
      {:else if option.mode === 'dark'}
        <Moon class="ny-icon ny-icon--sm" aria-hidden="true" />
      {:else}
        <Monitor class="ny-icon ny-icon--sm" aria-hidden="true" />
      {/if}
      <span>{option.label}</span>
    </button>
  {/each}
</div>
