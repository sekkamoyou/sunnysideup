// SPDX-License-Identifier: MPL-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserAdapters } from './adapters.js';

function fakeOp1Device(): {
  device: {
    vendorId: number;
    productId: number;
    productName: string;
    opened: boolean;
    collections: Array<Record<string, unknown>>;
    open(): Promise<void>;
    close(): Promise<void>;
    sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
    receiveFeatureReport(reportId: number): Promise<DataView>;
    addEventListener(): void;
    removeEventListener(): void;
  };
  state: { opened: boolean };
} {
  const state = { opened: false };
  const device = {
    vendorId: 0x3367,
    productId: 0x1978,
    productName: 'Endgame Gear OP1 8K v2',
    get opened(): boolean {
      return state.opened;
    },
    collections: [
      {
        usagePage: 0xff01,
        usage: 0x0002,
        featureReports: [
          {
            reportId: 0xa0,
            items: [{ reportSize: 8, reportCount: 1040, isConstant: true }],
          },
          { reportId: 0xa1 },
        ],
      },
    ],
    async open(): Promise<void> {
      state.opened = true;
    },
    async close(): Promise<void> {
      state.opened = false;
    },
    async sendFeatureReport(): Promise<void> {},
    async receiveFeatureReport(): Promise<DataView> {
      return new DataView(new ArrayBuffer(0));
    },
    addEventListener(): void {},
    removeEventListener(): void {},
  };
  return { device, state };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('browserAdapters real WebHID opening', () => {
  it('opens the picked OP1 device with factory-reset transport scope', async () => {
    const { device, state } = fakeOp1Device();
    const requestDevice = vi.fn(async () => [device]);
    vi.stubGlobal('navigator', {
      hid: {
        requestDevice,
        getDevices: async () => [],
      },
    });

    const handle = await browserAdapters.pickRealDevice();
    expect(requestDevice).toHaveBeenCalledTimes(1);
    expect(handle).not.toBeNull();
    expect(state.opened).toBe(false);

    const transport = await handle!.open();
    expect(transport.kind).toBe('webhid');
    expect(transport.writeScope).toBe('factory-reset');
    expect(state.opened).toBe(true);
    await transport.close();
    expect(state.opened).toBe(false);
  });

  it('leaves the current connection untouched when the picker is cancelled', async () => {
    vi.stubGlobal('navigator', {
      hid: {
        requestDevice: async () => [],
        getDevices: async () => [],
      },
    });
    await expect(browserAdapters.pickRealDevice()).resolves.toBeNull();
  });
});
