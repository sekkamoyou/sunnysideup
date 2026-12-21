// SPDX-License-Identifier: MPL-2.0
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte()],
  resolve: {
    conditions: ['@libyolk/source', ...defaultClientConditions],
  },
  ssr: {
    resolve: {
      conditions: ['@libyolk/source', ...defaultClientConditions],
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    restoreMocks: true,
    testTimeout: 10000,
    server: {
      deps: {
        inline: ['libyolk'],
      },
    },
  },
});
