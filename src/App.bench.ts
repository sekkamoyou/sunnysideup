// SPDX-License-Identifier: MPL-2.0
// @vitest-environment jsdom
import { bench, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { DEFAULT_MAX_TELEMETRY_RECORDS } from 'libyolk';
import { createMockOp1Transport } from 'libyolk/mock';
import App from './App.svelte';
import { browserAdapters } from './lib/adapters.js';
import { setLocale } from './lib/i18n.js';
import { SunnySessionStore } from './lib/session-store.js';

// Include delivery through the session, store and Svelte DOM update. Each
// report is flushed separately so a batch cannot collapse to one render.
setLocale('en');
window.history.replaceState({}, '', '/?virtual=1');
HTMLDialogElement.prototype.showModal = function () { this.open = true; };

function dashboard(packetsVisible = false) {
  let app: ReturnType<typeof mount>;
  let transport: ReturnType<typeof createMockOp1Transport>;
  return {
    get transport() { return transport; },
    options: {
      async setup() {
        transport = createMockOp1Transport();
        vi.spyOn(browserAdapters, 'createMockTransport').mockReturnValue(transport);
        app = mount(App, { target: document.body });
        flushSync();
        await vi.waitFor(() => {
          if (!document.querySelector('.ssu-main--connected')) throw new Error('Not connected');
        });
        for (let i = 0; i < DEFAULT_MAX_TELEMETRY_RECORDS; i++) transport.emitObserved03_50();
        flushSync();
        if (packetsVisible) {
          document.getElementById('device-menu-trigger')!.click();
          flushSync();
          const buttons = document.querySelectorAll<HTMLButtonElement>('#device-menu button');
          [...buttons].find((button) => button.textContent?.includes('Diagnostics'))!.click();
          flushSync();
          document.getElementById('diag-tab-diagnostics')!.click();
          flushSync();
          if (!document.querySelector('dialog[open] #diag-panel-diagnostics tbody tr')) {
            throw new Error('Expected a populated packet journal');
          }
        }
      },
      teardown() {
        void unmount(app);
        vi.restoreAllMocks();
      },
    },
  };
}

const background = dashboard();
bench('observed 03 50 report, diagnostics closed', () => {
  background.transport.emitObserved03_50();
  flushSync();
}, background.options);

for (const visible of [false, true]) {
  const view = dashboard(visible);
  let divider = 1;
  bench(`live polling change, diagnostics ${visible ? 'visible' : 'closed'}`, () => {
    divider = divider === 1 ? 2 : 1;
    view.transport.emitInputReport(0x03, [0x06, divider]);
    flushSync();
  }, view.options);
}

bench('virtual session connect, apply, verify and disconnect (no UI)', async () => {
  const store = new SunnySessionStore(browserAdapters);
  try {
    const snapshot = await store.startVirtual();
    if (!snapshot?.mirror) throw new Error('Missing fixture config');
    const result = await store.applyConfig({ pollingHz: 4000 }, {
      baseFrame: snapshot.mirror.canonicalFrame,
    });
    if (result.outcome !== 'verified') throw new Error('Unexpected apply outcome');
  } finally {
    await store.destroy();
  }
}, { warmupIterations: 2 });
