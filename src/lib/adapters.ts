// SPDX-License-Identifier: MPL-2.0
/**
 * Browser adapters for the app: WebHID device picking/opening and the
 * fixture-replay mock transport. Picking is separated from opening so a
 * canceled chooser leaves an existing real session intact and a selected
 * device is opened only after old-session teardown.
 */
import { createMockOp1Transport } from 'libyolk/mock';
import {
  getBrowserLockManager,
  isWebHidSupported,
  openOp1Device,
  pickOp1Device,
} from 'libyolk/webhid';
import type { SunnyAdapters } from './session-store.js';

export const browserAdapters: SunnyAdapters = {
  isWebHidSupported: () => isWebHidSupported(),
  getLocks: () => getBrowserLockManager(),
  createMockTransport: () => createMockOp1Transport(),
  pickRealDevice: async () => {
    const device = await pickOp1Device();
    if (!device) return null;
    return {
      open: () => openOp1Device(device, { writeScope: 'factory-reset' }),
    };
  },
};
