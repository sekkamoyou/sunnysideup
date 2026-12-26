// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { setLocale } from './i18n.js';
import { MouseSession, OP1_8K_V2_FW0111_FIXTURE, OP1_8K_V2_FW0111_SHA256 } from 'libyolk';
import { createMockOp1Transport } from 'libyolk/mock';
import { version as libyolkVersion } from '../../../libyolk/package.json';
import { buildDiagnosticsBundle } from './diagnostics-export.js';
import { parseSnapshotText } from './snapshot-import.js';

async function createConnectedSnapshot() {
  const transport = createMockOp1Transport();
  const session = new MouseSession({
    transport,
    firmwareDelayMs: 0,
    configDelayMs: 0,
    busyRetryDelayMs: 0,
  });
  const snapshot = await session.connect();
  return { session, snapshot };
}

beforeEach(() => {
  setLocale('ko');
});

afterEach(() => {
  setLocale(null);
});

describe('buildDiagnosticsBundle', () => {
  it('includes source and computes SHA-256 on demand (never stale or null)', async () => {
    const { session, snapshot } = await createConnectedSnapshot();
    let calls = 0;
    const first = await buildDiagnosticsBundle(snapshot, {
      now: () => new Date('2026-12-18T00:00:00.000Z'),
      computeSha256: async (bytes) => {
        calls += 1;
        expect(bytes).toEqual(OP1_8K_V2_FW0111_FIXTURE.configWebHid);
        return 'A'.repeat(64);
      },
    });
    expect(calls).toBe(1);
    expect(first.source).toBe('mock');
    expect(first.exportedAt).toBe('2026-12-18T00:00:00.000Z');
    expect(first.mirror.sha256).toBe('A'.repeat(64));
    expect(first.mirror.canonicalHex).toBe(
      Array.from(OP1_8K_V2_FW0111_FIXTURE.configWebHid, (byte) =>
        byte.toString(16).toUpperCase().padStart(2, '0'),
      ).join(' '),
    );

    // A second export calls the hash function again instead of reusing a cache.
    const second = await buildDiagnosticsBundle(snapshot, {
      computeSha256: async () => {
        calls += 1;
        return 'B'.repeat(64);
      },
    });
    expect(calls).toBe(2);
    expect(second.mirror.sha256).toBe('B'.repeat(64));
    expect(first.mirror.sha256).toBe('A'.repeat(64));

    await session.disconnect();
  });

  it('uses the same single cloned bytes for sha256 and canonicalHex (mid-await mutation of original is isolated)', async () => {
    const { session, snapshot } = await createConnectedSnapshot();
    const originalFrame = snapshot.mirror!.canonicalFrame;
    expect(originalFrame[21]).toBe(0x01);

    let releaseHash: ((value: string) => void) | null = null;
    const hashGate = new Promise<string>((resolve) => {
      releaseHash = resolve;
    });
    let seenFrame: Uint8Array | null = null;
    const pending = buildDiagnosticsBundle(snapshot, {
      computeSha256: async (bytes) => {
        seenFrame = bytes;
        return hashGate;
      },
    });
    await Promise.resolve();
    // Mutate the snapshot's original frame while the async hash is pending.
    originalFrame[21] = 0x08;
    releaseHash!('C'.repeat(64));
    const bundle = await pending;

    expect(seenFrame).not.toBe(originalFrame);
    expect(seenFrame![21]).toBe(0x01); // cloned before await
    const bytesInHex = bundle.mirror.canonicalHex.split(' ');
    expect(bytesInHex[21]).toBe('01'); // hex came from the same pre-mutation clone
    expect(bundle.mirror.sha256).toBe('C'.repeat(64));

    // Restore the snapshot frame for other assertions in this test.
    originalFrame[21] = 0x01;
    await session.disconnect();
  });

  it('computes the real SHA-256 and round-trips through snapshot import format 3', async () => {
    const { session, snapshot } = await createConnectedSnapshot();
    const bundle = await buildDiagnosticsBundle(snapshot);
    expect(bundle.source).toBe('mock');
    expect(bundle.mirror.sha256).toBe(OP1_8K_V2_FW0111_SHA256.configWebHid);
    expect(bundle.device?.vendorId).toBe(0x3367);
    expect(bundle.device?.productId).toBe(0x1978);

    const parsed = parseSnapshotText(JSON.stringify(bundle));
    expect(parsed.format).toBe('libyolk-bundle-json');
    expect(parsed.candidates).toHaveLength(1);
    expect(parsed.candidates[0]?.notes).toContain(`libyolk@${libyolkVersion}`);
    expect(parsed.candidates[0]?.bytes).toEqual(OP1_8K_V2_FW0111_FIXTURE.configWebHid);
    expect(parsed.candidates[0]?.decoded.pollingHz).toBe(8000);

    await session.disconnect();
  });

  it('rejects export when there is no mirror or SHA-256 cannot be computed', async () => {
    const { session } = await createConnectedSnapshot();
    const emptySession = new MouseSession({
      transport: createMockOp1Transport(),
      firmwareDelayMs: 0,
      configDelayMs: 0,
    });
    const beforeConnect = emptySession.getSnapshot();
    await expect(buildDiagnosticsBundle(beforeConnect)).rejects.toThrowError(/스냅샷/);

    const { snapshot } = await createConnectedSnapshot();
    await expect(
      buildDiagnosticsBundle(snapshot, { computeSha256: async () => null }),
    ).rejects.toThrowError(/SHA-256/);
    await session.disconnect();
  });
});
