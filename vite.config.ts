// SPDX-License-Identifier: MPL-2.0
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defaultClientConditions, defineConfig } from 'vite';

export default defineConfig(({ command }) => ({
  plugins: [svelte()],
  resolve: {
    conditions:
      command === 'serve'
        ? ['@libyolk/source', ...defaultClientConditions]
        : [...defaultClientConditions],
  },
  server: {
    fs: {
      allow: ['.', '../libyolk'],
    },
  },
}));
