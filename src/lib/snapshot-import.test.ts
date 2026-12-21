// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import { OP1_8K_V2_FW0111_FIXTURE, decodeConfigFrame } from 'libyolk';
import {
  MAX_SNAPSHOT_FILE_BYTES,
  SnapshotImportError,
  parseSnapshotBytes,
  parseSnapshotText,
  type SnapshotImportErrorCode,
} from './snapshot-import.js';
import { SnapshotStore } from './snapshot-store.js';

const CONFIG = OP1_8K_V2_FW0111_FIXTURE.configWebHid;
const CONFIG_NATIVE = OP1_8K_V2_FW0111_FIXTURE.configNative;
const FW = OP1_8K_V2_FW0111_FIXTURE.firmwareWebHid;

function hex(bytes: ArrayLike<number>, separator = ' '): string {
  return Array.from(bytes, (byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join(separator);
}

function expectImportError(fn: () => unknown, code: SnapshotImportErrorCode): SnapshotImportError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(SnapshotImportError);
    const importError = error as SnapshotImportError;
    expect(importError.code).toBe(code);
    return importError;
  }
  throw new Error(`Expected SnapshotImportError(${code})`);
}

function addressDump(
  bytes: Uint8Array,
  style: 'colon' | '0x' | 'bracket' | 'plain-space' | 'plain-single',
): string {
  const lines: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const chunk = hex(bytes.subarray(offset, offset + 16));
    const address = offset.toString(16).toUpperCase().padStart(4, '0');
    switch (style) {
      case 'colon':
        lines.push(`${address}: ${chunk}`);
        break;
      case '0x':
        lines.push(`0x${address}: ${chunk}`);
        break;
      case 'bracket':
        lines.push(`[${address}] ${chunk}`);
        break;
      case 'plain-space':
        lines.push(`${address}  ${chunk}`);
        break;
      case 'plain-single':
        lines.push(`${address} ${chunk}`);
        break;
    }
  }
  return lines.join('\n');
}

describe('Format 1 — Native phase0-hid-dump.json', () => {
  it('extracts Config A1, A2, A1-read buffers and excludes FW/SET', () => {
    const dump = {
      device: { vendorId: 0x3367, productId: 0x1978, model: 'OP1 8K v2' },
      timestamp: '2026-12-18T05:00:00Z',
      buffers: {
        'FW A1 02': hex(FW),
        'Config A1': hex(CONFIG_NATIVE),
        'Config A2': hex(CONFIG_NATIVE),
        'Config A1-read': hex(CONFIG),
        'SET A0 11': hex(CONFIG_NATIVE),
      },
    };
    const result = parseSnapshotText(JSON.stringify(dump));
    expect(result.format).toBe('native-phase0-json');
    expect(result.candidates).toHaveLength(3);
    expect(result.candidates.map((candidate) => candidate.label)).toEqual([
      'buffers > Config A1',
      'buffers > Config A2',
      'buffers > Config A1-read',
    ]);
    expect(result.skipped.join(' ')).toContain('FW');
    expect(result.skipped.join(' ')).toContain('SET');
    expect(result.candidates.some((candidate) => /FW|SET/i.test(candidate.label))).toBe(false);

    const first = result.candidates[0]!;
    expect(first.format).toBe('native-phase0-json');
    expect(first.bytes).toEqual(CONFIG);
    expect(first.shape).toBe('native-1041-with-id');
    expect(first.rawLength).toBe(1041);
    expect(first.trailingByte).toBe(0);
    expect(first.decoded.pollingHz).toBe(8000);
    expect(first.decoded.smoothing).toBe('force-off');

    const third = result.candidates[2]!;
    expect(third.shape).toBe('webhid-1040-with-id');
    expect(third.rawLength).toBe(1040);
    expect(third.trailingByte).toBeNull();
    expect(third.bytes).toEqual(CONFIG);
  });

  it('supports array entries with label/hex and nested byte arrays', () => {
    const dump = {
      model: 'OP1 8K v2',
      captures: [
        { name: 'Config A1', hex: hex(CONFIG_NATIVE) },
        { label: 'Config A2', bytes: Array.from(CONFIG) },
        { name: 'SET Config A0', hex: hex(CONFIG_NATIVE) },
        { name: 'FW Config', hex: hex(FW) },
      ],
    };
    const result = parseSnapshotText(JSON.stringify(dump));
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[0]?.label).toBe('captures > [0] > Config A1');
    expect(result.candidates[1]?.label).toBe('captures > [1] > Config A2');
    expect(result.candidates[0]?.bytes).toEqual(CONFIG);
    expect(result.candidates[1]?.bytes).toEqual(CONFIG);
    expect(result.skipped).toHaveLength(2);
  });

  it('rejects dumps without any Config A1/A2/A1-read buffer', () => {
    const dump = {
      model: 'OP1 8K v2',
      buffers: { 'FW A1 02': hex(FW), 'SET A0 11': hex(CONFIG_NATIVE) },
    };
    expectImportError(() => parseSnapshotText(JSON.stringify(dump)), 'NO_CANDIDATES');
  });

  it('rejects malformed hex or wrong lengths inside extracted buffers', () => {
    const badHex = {
      model: 'OP1 8K v2',
      buffers: { 'Config A1': 'A1 0G' },
    };
    expectImportError(() => parseSnapshotText(JSON.stringify(badHex)), 'INVALID_HEX');

    const shortBuffer = {
      model: 'OP1 8K v2',
      buffers: { 'Config A1': hex(CONFIG.subarray(0, 24)) },
    };
    expectImportError(() => parseSnapshotText(JSON.stringify(shortBuffer)), 'INVALID_LENGTH');

    const truncatedFrame = {
      model: 'OP1 8K v2',
      buffers: { 'Config A1': hex(CONFIG.subarray(0, 1039)) },
    };
    expectImportError(() => parseSnapshotText(JSON.stringify(truncatedFrame)), 'INVALID_LENGTH');
  });

  it('classifies a native dump that also contains events[] as native BEFORE spike detection', () => {
    const dumpWithEvents = {
      device: { vendorId: 0x3367, productId: 0x1978 },
      descriptors: [{ reportId: 0x03 }],
      reads: [{ label: 'Config A2', hex: hex(CONFIG_NATIVE) }],
      buffers: {
        'Config A1': hex(CONFIG_NATIVE),
        'Config A1-read': hex(CONFIG),
        'FW A1 02': hex(FW),
        'SET A0 11': hex(CONFIG_NATIVE),
      },
      events: [
        { type: '원본', label: 'Load A0 응답', hex: hex(CONFIG) },
        { type: '원본', label: 'FW A1 02 응답', hex: hex(FW) },
      ],
    };
    const result = parseSnapshotText(JSON.stringify(dumpWithEvents));
    expect(result.format).toBe('native-phase0-json');
    expect(result.candidates.map((candidate) => candidate.label)).toEqual([
      'reads > [0] > Config A2',
      'buffers > Config A1',
      'buffers > Config A1-read',
    ]);
    expect(result.candidates.every((candidate) => candidate.bytes.length === 1040)).toBe(true);
    expect(result.candidates.every((candidate) => candidate.format === 'native-phase0-json')).toBe(true);
    expect(result.candidates.some((candidate) => candidate.label.includes('Load'))).toBe(false);
    expect(result.skipped.join(' ')).toContain('FW');
    expect(result.skipped.join(' ')).toContain('SET');
  });

  it('rejects JSON with mismatched vendorId/productId or vid/pid even when config bytes are valid', () => {
    expectImportError(
      () =>
        parseSnapshotText(
          JSON.stringify({
            vendorId: 1,
            productId: 1,
            buffers: { 'Config A1': hex(CONFIG) },
          }),
        ),
      'MODEL_MISMATCH',
    );
    expectImportError(
      () =>
        parseSnapshotText(
          JSON.stringify({
            device: { vid: 0x3367, pid: 0x1979 },
            buffers: { 'Config A1': hex(CONFIG) },
          }),
        ),
      'MODEL_MISMATCH',
    );
    expectImportError(
      () =>
        parseSnapshotText(
          JSON.stringify({
            schemaVersion: 1,
            library: 'libyolk@0.1.0',
            device: { vid: 0x1234, pid: 0x1978 },
            mirror: { canonicalHex: hex(CONFIG) },
          }),
        ),
      'MODEL_MISMATCH',
    );
    expectImportError(
      () =>
        parseSnapshotText(
          JSON.stringify({
            events: [{ type: '원본', label: 'Load A0', hex: hex(CONFIG) }],
            vendorId: '0x0001',
            productId: '0x1978',
          }),
        ),
      'MODEL_MISMATCH',
    );

    const valid = parseSnapshotText(
      JSON.stringify({
        vendorId: 0x3367,
        productId: 0x1978,
        device: { vid: '0x3367', pid: '0x1978' },
        buffers: { 'Config A1': hex(CONFIG) },
      }),
    );
    expect(valid.candidates[0]?.bytes).toEqual(CONFIG);

    const validDecimalStrings = parseSnapshotText(
      JSON.stringify({
        vendorId: '13159',
        productId: '6520',
        buffers: { 'Config A1': hex(CONFIG) },
      }),
    );
    expect(validDecimalStrings.candidates[0]?.bytes).toEqual(CONFIG);
  });
});

describe('Format 2 — WebHID spike JSON', () => {
  it('extracts only type "원본" + "Load ..." config responses and excludes FW', () => {
    const spike = {
      events: [
        { type: '원본', label: 'FW A1 02 응답', hex: hex(FW) },
        { type: '원본', label: 'Load A0 응답 #1', hex: hex(CONFIG_NATIVE) },
        { type: '원본', label: 'Load A1 응답 #2', data: Array.from(CONFIG) },
        { type: '요약', label: 'Load 요약', hex: hex(CONFIG) },
        { type: '원본', label: 'Input 0x03', hex: '03 50 05 20 00 80 01 FF' },
        { type: '원본', label: 'Load FW version', hex: hex(FW) },
      ],
    };
    const result = parseSnapshotText(JSON.stringify(spike));
    expect(result.format).toBe('webhid-spike-json');
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates.map((candidate) => candidate.label)).toEqual([
      'Load A0 응답 #1',
      'Load A1 응답 #2',
    ]);
    expect(result.candidates[0]?.bytes).toEqual(CONFIG);
    expect(result.candidates[0]?.rawLength).toBe(1041);
    expect(result.candidates[1]?.bytes).toEqual(CONFIG);
    expect(result.skipped.join(' ')).toContain('FW');
    expect(result.skipped.join(' ')).toContain('Load FW version');
  });

  it('rejects FW-only spikes and invalid Load payloads', () => {
    expectImportError(
      () =>
        parseSnapshotText(
          JSON.stringify({ events: [{ type: '원본', label: 'FW A1 02 응답', hex: hex(FW) }] }),
        ),
      'NO_CANDIDATES',
    );
    expectImportError(
      () =>
        parseSnapshotText(
          JSON.stringify({ events: [{ type: '원본', label: 'Load A0 응답', hex: 'ZZ' }] }),
        ),
      'INVALID_HEX',
    );
    expectImportError(
      () =>
        parseSnapshotText(
          JSON.stringify({
            events: [{ type: '원본', label: 'Load A0 응답', hex: hex(CONFIG.subarray(0, 100)) }],
          }),
        ),
      'INVALID_LENGTH',
    );
  });
});

describe('Format 3 — libyolk diagnostics bundle / backup JSON', () => {
  it('reads mirror.canonicalHex (and prefers it over rawHex)', () => {
    const bundle = {
      schemaVersion: 1,
      library: 'libyolk@0.1.0',
      exportedAt: '2026-12-18T06:00:00.000Z',
      device: { id: 'op1-8k-v2', displayName: 'Endgame Gear OP1 8K v2' },
      firmware: { display: '0x0111' },
      mirror: {
        canonicalHex: hex(CONFIG),
        rawHex: hex(CONFIG_NATIVE),
      },
    };
    const result = parseSnapshotText(JSON.stringify(bundle));
    expect(result.format).toBe('libyolk-bundle-json');
    expect(result.candidates).toHaveLength(1);
    const candidate = result.candidates[0]!;
    expect(candidate.label).toContain('canonicalHex');
    expect(candidate.bytes).toEqual(CONFIG);
    expect(candidate.decoded.pollingHz).toBe(8000);
    expect(candidate.notes.join(' ')).toContain('libyolk@0.1.0');
  });

  it('falls back to mirror.rawHex when canonicalHex is absent', () => {
    const bundle = {
      library: 'libyolk@0.1.0',
      schemaVersion: '1',
      device: { modelId: 'op1-8k-v2' },
      mirror: { rawHex: hex(CONFIG_NATIVE) },
    };
    const result = parseSnapshotText(JSON.stringify(bundle));
    expect(result.candidates).toHaveLength(1);
    const candidate = result.candidates[0]!;
    expect(candidate.label).toContain('rawHex');
    expect(candidate.bytes).toEqual(CONFIG);
    expect(candidate.rawLength).toBe(1041);
    expect(candidate.trailingByte).toBe(0);
    expect(candidate.shape).toBe('native-1041-with-id');
  });

  it('rejects wrong model, missing mirror, bad hex, and wrong length', () => {
    expectImportError(
      () =>
        parseSnapshotText(
          JSON.stringify({
            schemaVersion: 1,
            library: 'libyolk@0.1.0',
            device: { modelId: 'xm2-8k-v2' },
            mirror: { canonicalHex: hex(CONFIG) },
          }),
        ),
      'MODEL_MISMATCH',
    );
    expectImportError(
      () =>
        parseSnapshotText(
          JSON.stringify({ schemaVersion: 1, library: 'libyolk@0.1.0' }),
        ),
      'NO_CANDIDATES',
    );
    expectImportError(
      () =>
        parseSnapshotText(
          JSON.stringify({
            schemaVersion: 1,
            library: 'libyolk@0.1.0',
            mirror: { canonicalHex: 'GG' },
          }),
        ),
      'INVALID_HEX',
    );
    expectImportError(
      () =>
        parseSnapshotText(
          JSON.stringify({
            schemaVersion: 1,
            library: 'libyolk@0.1.0',
            mirror: { canonicalHex: hex(CONFIG.subarray(0, 512)) },
          }),
        ),
      'INVALID_LENGTH',
    );
  });
});

describe('Format 4 — Raw Hex text', () => {
  it('parses 1,040B and 1,041B space-separated hex', () => {
    const webhid = parseSnapshotText(hex(CONFIG));
    expect(webhid.format).toBe('raw-hex');
    expect(webhid.candidates).toHaveLength(1);
    expect(webhid.candidates[0]?.bytes).toEqual(CONFIG);
    expect(webhid.candidates[0]?.shape).toBe('webhid-1040-with-id');
    expect(webhid.candidates[0]?.decoded.pollingHz).toBe(8000);

    const native = parseSnapshotText(hex(CONFIG_NATIVE));
    expect(native.candidates[0]?.bytes).toEqual(CONFIG);
    expect(native.candidates[0]?.shape).toBe('native-1041-with-id');
    expect(native.candidates[0]?.rawLength).toBe(1041);
    expect(native.candidates[0]?.trailingByte).toBe(0);
  });

  it.each(['colon', '0x', 'bracket', 'plain-space', 'plain-single'] as const)(
    'parses address-prefixed dumps (%s) safely',
    (style) => {
      const result = parseSnapshotText(addressDump(CONFIG_NATIVE, style));
      expect(result.candidates).toHaveLength(1);
      expect(result.candidates[0]?.bytes).toEqual(CONFIG);
    },
  );

  it('parses contiguous hex chunks, 0x byte prefixes, comments, and BOM', () => {
    const contiguous = Array.from({ length: 65 }, (_, index) =>
      hex(CONFIG.subarray(index * 16, index * 16 + 16), ''),
    ).join('\n');
    const result = parseSnapshotText(`\uFEFF# dump\n${contiguous}\n`);
    expect(result.candidates[0]?.bytes).toEqual(CONFIG);

    const prefixed = Array.from(CONFIG, (byte) => `0x${byte.toString(16).padStart(2, '0')}`).join(' ');
    expect(parseSnapshotText(prefixed).candidates[0]?.bytes).toEqual(CONFIG);

    const jsonWithBom = `\uFEFF${JSON.stringify({
      model: 'OP1 8K v2',
      buffers: { 'Config A1': hex(CONFIG) },
    })}`;
    expect(parseSnapshotText(jsonWithBom).candidates[0]?.bytes).toEqual(CONFIG);
  });

  it('rejects invalid hex, wrong lengths, empty input, non-UTF8 bytes, and oversized files', () => {
    expectImportError(() => parseSnapshotText(''), 'EMPTY_INPUT');
    expectImportError(() => parseSnapshotText('   \n\t'), 'EMPTY_INPUT');
    expectImportError(() => parseSnapshotText('A1 0G'), 'INVALID_HEX');
    expectImportError(() => parseSnapshotText('A1 0'), 'INVALID_HEX');
    expectImportError(() => parseSnapshotText('A1 01 02'), 'INVALID_LENGTH');
    expectImportError(() => parseSnapshotText('00 '.repeat(1040)), 'INVALID_FRAME');
    expectImportError(() => parseSnapshotText(hex(CONFIG.subarray(0, 200))), 'INVALID_LENGTH');

    const tooLargeText = 'A'.repeat(MAX_SNAPSHOT_FILE_BYTES + 1);
    expectImportError(() => parseSnapshotText(tooLargeText), 'TOO_LARGE');
    expectImportError(() => parseSnapshotBytes(new Uint8Array(MAX_SNAPSHOT_FILE_BYTES + 1)), 'TOO_LARGE');
    expectImportError(
      () => parseSnapshotBytes(Uint8Array.from([0xff, 0xfe, 0xfd])),
      'INVALID_ENCODING',
    );
  });

  it('parses UTF-8 BOM bytes and rejects invalid JSON / arrays / model mismatch', () => {
    const ascii = new TextEncoder().encode(hex(CONFIG));
    const withBom = new Uint8Array(3 + ascii.length);
    withBom.set([0xef, 0xbb, 0xbf]);
    withBom.set(ascii, 3);
    const result = parseSnapshotBytes(withBom, 'capture.hex');
    expect(result.candidates[0]?.bytes).toEqual(CONFIG);
    expect(result.candidates[0]?.label).toContain('capture.hex');

    expectImportError(() => parseSnapshotText('{ not json'), 'INVALID_JSON');
    expectImportError(() => parseSnapshotText('[{"x":1}]'), 'UNSUPPORTED_FORMAT');
    expectImportError(
      () =>
        parseSnapshotText(
          JSON.stringify({
            model: 'XM2 8K v2',
            buffers: { 'Config A1': hex(CONFIG) },
          }),
        ),
      'MODEL_MISMATCH',
    );
  });

  it('rejects structurally invalid OP1 8K v2 frames (wrong model / corrupt data)', () => {
    const corrupt = CONFIG.slice();
    corrupt[30] = 0x00; // stageCount 0
    expectImportError(() => parseSnapshotText(hex(corrupt)), 'INVALID_FRAME');

    const badHeader = CONFIG.slice();
    badHeader[1] = 0x03;
    expectImportError(() => parseSnapshotText(hex(badHeader)), 'INVALID_FRAME');
  });
});

describe('SnapshotStore — A/B immutability and defensive cloning', () => {
  it('clones bytes on save and on read so external mutation never changes A/B', () => {
    const parsed = parseSnapshotText(hex(CONFIG_NATIVE));
    const candidate = parsed.candidates[0]!;
    const store = new SnapshotStore();
    const seen: number[] = [];
    const unsubscribe = store.subscribe((state) => {
      seen.push(state.A ? 1 : 0);
    });

    const saved = store.setSnapshot('A', {
      label: candidate.label,
      format: candidate.format,
      bytes: candidate.bytes,
      notes: candidate.notes,
    });
    expect(saved.bytes).toEqual(CONFIG);
    expect(saved.decoded.pollingHz).toBe(8000);

    // Mutating the parser candidate after saving must not affect stored A.
    const originalAngleSnapping = candidate.bytes[26]!;
    candidate.bytes[26] = 0x01;
    const stateA = store.getState().A!;
    expect(stateA.bytes[26]).toBe(originalAngleSnapping);

    // Mutating a returned copy must not affect stored A.
    stateA.bytes[26] = 0x01;
    expect(store.getState().A!.bytes[26]).toBe(originalAngleSnapping);

    // Mutating the return value of setSnapshot must not affect stored A.
    saved.bytes[26] = 0x01;
    expect(store.getState().A!.bytes[26]).toBe(originalAngleSnapping);

    // Deep-clone returned decoded config (raw + nested arrays/objects).
    saved.decoded.raw[27] = 0x00;
    (saved.decoded.liftOffLed as { raw: number }).raw = 0x99;
    (saved.decoded.ledRecordsRaw as number[])[0] = 0x00;
    (saved.decoded.cpiStages[0]!.raw as number[])[0] = 0x99;
    (saved.decoded.buttonSlots[0]!.actionBytes as number[])[0] = 0x99;
    let freshDecoded = store.getState().A!.decoded;
    expect(freshDecoded.raw[27]).toBe(0x0a);
    expect(freshDecoded.liftOffLed.raw).toBe(0x01);
    expect(freshDecoded.ledRecordsRaw[0]).toBe(0xff);
    expect(freshDecoded.cpiStages[0]!.raw[0]).toBe(0x00);
    expect(freshDecoded.buttonSlots[0]!.actionBytes[0]).toBe(0x00);

    // Mutating a getState() copy must not affect the stored record either.
    freshDecoded.raw[27] = 0x00;
    (freshDecoded.cpiStages[0]!.raw as number[])[0] = 0x77;
    (freshDecoded.buttonSlots[0]!.actionBytes as number[])[0] = 0x77;
    freshDecoded = store.getState().A!.decoded;
    expect(freshDecoded.raw[27]).toBe(0x0a);
    expect(freshDecoded.cpiStages[0]!.raw[0]).toBe(0x00);
    expect(freshDecoded.buttonSlots[0]!.actionBytes[0]).toBe(0x00);

    // B stores an independently cloned frame.
    const modified = CONFIG.slice();
    modified[26] = 0x01;
    store.setSnapshot('B', { label: 'B 스냅샷', format: 'raw-hex', bytes: modified });
    modified[26] = 0x00;
    expect(store.getState().B!.bytes[26]).toBe(0x01);
    expect(store.getState().A!.bytes[26]).toBe(originalAngleSnapping);
    expect(store.getState().B!.bytes).not.toBe(store.getState().A!.bytes);
    expect(store.getState().A!.decoded.angleSnapping).toBe(false);
    expect(store.getState().B!.decoded.angleSnapping).toBe(true);

    expect(seen.length).toBeGreaterThanOrEqual(3);
    store.clear('A');
    expect(store.getState().A).toBeNull();
    expect(store.getState().B).not.toBeNull();
    unsubscribe();
    const countBefore = seen.length;
    store.clearAll();
    expect(store.getState().B).toBeNull();
    expect(seen.length).toBe(countBefore);
  });

  it('rejects non-1040B snapshot input', () => {
    const store = new SnapshotStore();
    expect(() =>
      store.setSnapshot('A', { label: 'bad', format: 'raw-hex', bytes: new Uint8Array(1041) }),
    ).toThrowError(/1040/);
  });

  it('decodes a stored snapshot independently of the libyolk decoder', () => {
    const parsed = parseSnapshotText(hex(CONFIG));
    const store = new SnapshotStore();
    store.setSnapshot('A', {
      label: 'A',
      format: 'raw-hex',
      bytes: parsed.candidates[0]!.bytes,
    });
    const record = store.getState().A!;
    expect(record.decoded.buttonSlots[0]?.control).toEqual({
      kind: 'spdt',
      mode: 'gx-speed',
      raw: 0xf1,
    });
    expect(decodeConfigFrame(record.bytes).pollingHz).toBe(8000);
  });
});
