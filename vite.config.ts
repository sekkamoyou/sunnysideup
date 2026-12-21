// SPDX-License-Identifier: MPL-2.0
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defaultClientConditions, defineConfig } from 'vite';

const commitShaPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;

function resolveBuildCommit(): string {
  try {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (commitShaPattern.test(head)) return head.slice(0, 7).toLowerCase();
  } catch {
    // Fall back to GITHUB_SHA when git is unavailable.
  }
  const githubSha = process.env.GITHUB_SHA?.trim();
  if (githubSha && commitShaPattern.test(githubSha)) return githubSha.slice(0, 7).toLowerCase();
  return '—';
}

export default defineConfig(({ command }) => ({
  define: {
    'import.meta.env.VITE_BUILD_COMMIT': JSON.stringify(resolveBuildCommit()),
  },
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
