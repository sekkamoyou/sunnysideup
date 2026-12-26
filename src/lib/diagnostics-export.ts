// SPDX-License-Identifier: MPL-2.0
/**
 * libyolk-compatible diagnostics bundle builder.
 *
 * - Includes `source` ('webhid' | 'mock') so exported bundles identify where
 *   the snapshot came from.
 * - Computes SHA-256 on demand from the exact canonical bytes being exported,
 *   so it can never reuse a stale/null cached hash.
 * - The output re-imports through `snapshot-import.ts` (format 3).
 */
import type {
  DeviceCapabilities,
  DeviceDefinition,
  InputTelemetryRecord,
  LiveState,
  MouseSessionSnapshot,
  SessionSource,
} from 'libyolk';
import { version as libyolkVersion } from '../../../libyolk/package.json';
import { bytesToHex, sha256Hex } from './format.js';
import type { FrameShapeId } from 'libyolk';
import { t } from './i18n.js';

export interface DiagnosticsBundleFirmware {
  readonly firmwareRaw: number;
  readonly display: string;
  readonly majorByte: number;
  readonly minorByte: number;
  readonly vendorId: number;
  readonly productId: number;
  readonly knownFirmware: boolean;
}

export interface DiagnosticsBundle {
  readonly schemaVersion: 1;
  readonly library: `libyolk@${string}`;
  readonly source: SessionSource;
  readonly exportedAt: string;
  readonly device: DeviceDefinition | null;
  readonly firmware: DiagnosticsBundleFirmware | null;
  readonly capabilities: DeviceCapabilities | null;
  readonly mirror: {
    readonly shape: FrameShapeId;
    readonly reportId: number;
    readonly rawLength: number;
    readonly trailingByte: number | null;
    readonly usedFallback: boolean;
    readonly stale: boolean;
    readonly generation: number;
    readonly canonicalHex: string;
    readonly sha256: string;
  };
  readonly liveState: LiveState | null;
  readonly telemetry: readonly InputTelemetryRecord[];
  readonly locks: MouseSessionSnapshot['locks'];
}

export interface BuildDiagnosticsBundleOptions {
  readonly now?: () => Date;
  readonly computeSha256?: (bytes: Uint8Array) => Promise<string | null>;
}

export async function buildDiagnosticsBundle(
  snapshot: MouseSessionSnapshot,
  options: BuildDiagnosticsBundleOptions = {},
): Promise<DiagnosticsBundle> {
  const mirror = snapshot.mirror;
  if (!mirror) {
    throw new Error(t('diagnostics.noSnapshot'));
  }
  const computeSha = options.computeSha256 ?? sha256Hex;
  // Clone once up front and use this exact clone for both the hex payload and
  // SHA-256 so mutating the original buffer during the await cannot produce a
  // hash/hex mismatch.
  const frameBytes = mirror.canonicalFrame.slice();
  const canonicalHex = bytesToHex(frameBytes);
  const sha256 = await computeSha(frameBytes);
  if (!sha256) {
    throw new Error(t('diagnostics.noHash'));
  }
  const now = options.now ?? (() => new Date());
  return {
    schemaVersion: 1,
    library: `libyolk@${libyolkVersion}`,
    source: snapshot.source,
    exportedAt: now().toISOString(),
    device: snapshot.device,
    firmware: snapshot.firmware
      ? {
          firmwareRaw: snapshot.firmware.firmwareRaw,
          display: snapshot.firmware.display,
          majorByte: snapshot.firmware.majorByte,
          minorByte: snapshot.firmware.minorByte,
          vendorId: snapshot.firmware.vendorId,
          productId: snapshot.firmware.productId,
          knownFirmware: snapshot.firmware.knownFirmware,
        }
      : null,
    capabilities: snapshot.capabilities,
    mirror: {
      shape: mirror.shape,
      reportId: mirror.reportId,
      rawLength: mirror.rawLength,
      trailingByte: mirror.trailingByte,
      usedFallback: mirror.usedFallback,
      stale: mirror.stale,
      generation: mirror.generation,
      canonicalHex,
      sha256,
    },
    liveState: snapshot.liveState,
    telemetry: snapshot.telemetry,
    locks: snapshot.locks,
  };
}
