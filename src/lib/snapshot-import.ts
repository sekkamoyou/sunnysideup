// SPDX-License-Identifier: MPL-2.0
/**
 * Snapshot import parser for SunnySideUp.
 *
 * Explicitly supports four real input formats:
 * 1. Native `phase0-hid-dump.json` — Config A1 / A2 / A1-read buffers, FW/SET excluded
 * 2. WebHID spike JSON — `events[]` where `type === '원본'` and `label` starts with `Load ...`, FW excluded
 * 3. libyolk diagnostics bundle / backup JSON — `schemaVersion` / `library: 'libyolk@...'` with
 *    `mirror.canonicalHex` or `mirror.rawHex`
 * 4. Raw hex text — 1,040B or 1,041B space-separated hex, including dumps with address prefixes
 *
 * All parsed byte arrays are independent copies; SnapshotStore clones again on save.
 */
import {
  REPORT_ID_COMMAND,
  decodeConfigFrame,
  normalizeFeatureResponse,
  type DecodedConfig,
  type FrameShapeId,
} from 'libyolk';
import { t } from './i18n.js';

export const MAX_SNAPSHOT_FILE_BYTES = 16 * 1024 * 1024;
export const SNAPSHOT_CANONICAL_SIZE = 1040;
export const SNAPSHOT_NATIVE_SIZE = 1041;

export type SnapshotFormat =
  | 'native-phase0-json'
  | 'webhid-spike-json'
  | 'libyolk-bundle-json'
  | 'raw-hex';

export type SnapshotImportErrorCode =
  | 'TOO_LARGE'
  | 'INVALID_ENCODING'
  | 'INVALID_JSON'
  | 'INVALID_HEX'
  | 'INVALID_LENGTH'
  | 'INVALID_FRAME'
  | 'MODEL_MISMATCH'
  | 'NO_CANDIDATES'
  | 'EMPTY_INPUT'
  | 'UNSUPPORTED_FORMAT';

export class SnapshotImportError extends Error {
  readonly code: SnapshotImportErrorCode;

  constructor(code: SnapshotImportErrorCode, message: string) {
    super(message);
    this.name = 'SnapshotImportError';
    this.code = code;
  }
}

export interface SnapshotCandidate {
  readonly id: string;
  readonly label: string;
  readonly format: SnapshotFormat;
  /** Canonical 1,040B frame (defensive copy). */
  readonly bytes: Uint8Array;
  readonly decoded: DecodedConfig;
  readonly shape: FrameShapeId;
  readonly rawLength: number;
  readonly trailingByte: number | null;
  readonly notes: readonly string[];
}

export interface SnapshotParseResult {
  readonly format: SnapshotFormat;
  readonly candidates: readonly SnapshotCandidate[];
  readonly skipped: readonly string[];
}

export interface ParseSnapshotOptions {
  readonly fileName?: string;
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function humanizeLabel(raw: string): string {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-./[\]>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const EXCLUDED_TOKEN = /(^|\s)(fw|firmware|펌웨어|set|setfeature|set report|store|reset)(\s|$)/;
const OP1_8K_V2_PATTERN = /op1[\s_-]*8k[\s_-]*v2/i;
const OP1_8K_V2_VENDOR_ID = 0x3367;
const OP1_8K_V2_PRODUCT_ID = 0x1978;

function usbIdMatches(raw: unknown, expected: number): boolean {
  if (typeof raw === 'number') return Number.isInteger(raw) && raw === expected;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^0x[0-9a-f]+$/i.test(trimmed)) {
      return Number.parseInt(trimmed.slice(2), 16) === expected;
    }
    if (/^\d+$/.test(trimmed)) {
      // Accept decimal or bare-hex representations when either equals the expected ID.
      return Number.parseInt(trimmed, 10) === expected || Number.parseInt(trimmed, 16) === expected;
    }
    if (/^[0-9a-f]+$/i.test(trimmed)) {
      return Number.parseInt(trimmed, 16) === expected;
    }
  }
  return false;
}

/**
 * Strictly validates every vendorId/productId/vid/pid present anywhere in the
 * imported JSON against the OP1 8K v2 IDs (0x3367 / 0x1978).
 */
function assertDeviceIdsMatch(root: unknown): void {
  const visit = (value: unknown, path: string, depth: number): void => {
    if (depth > 12) return;
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        visit(value[index], `${path}[${index}].`, depth + 1);
      }
      return;
    }
    if (!isRecord(value)) return;
    for (const key of Object.keys(value)) {
      const normalized = key.replace(/[_\-\s]/g, '').toLowerCase();
      const raw = value[key];
      if (normalized === 'vendorid' || normalized === 'vid') {
        if (!usbIdMatches(raw, OP1_8K_V2_VENDOR_ID)) {
          throw new SnapshotImportError(
            'MODEL_MISMATCH',
            t('snapImport.vidMismatch', { path, key, raw: String(raw) }),
          );
        }
      } else if (normalized === 'productid' || normalized === 'pid') {
        if (!usbIdMatches(raw, OP1_8K_V2_PRODUCT_ID)) {
          throw new SnapshotImportError(
            'MODEL_MISMATCH',
            t('snapImport.pidMismatch', { path, key, raw: String(raw) }),
          );
        }
      }
    }
    for (const key of Object.keys(value)) {
      const child = value[key];
      if (child !== null && typeof child === 'object') visit(child, `${path}${key}.`, depth + 1);
    }
  };
  visit(root, '', 0);
}

function collectModelStrings(root: unknown): string[] {
  const out: string[] = [];
  if (!isRecord(root)) return out;
  for (const key of ['model', 'modelId', 'deviceModel', 'mouseModel']) {
    const value = root[key];
    if (typeof value === 'string' && value.trim().length > 0) out.push(value.trim());
  }
  const device = root['device'];
  if (isRecord(device)) {
    for (const key of ['modelId', 'model']) {
      const value = device[key];
      if (typeof value === 'string' && value.trim().length > 0) out.push(value.trim());
    }
    for (const key of ['displayName', 'name']) {
      const value = device[key];
      if (
        typeof value === 'string' &&
        value.trim().length > 0 &&
        /(op1|xm2|\b8k\b|mouse|마우스)/i.test(value)
      ) {
        out.push(value.trim());
      }
    }
  }
  return out;
}

function assertModelMatches(root: unknown): void {
  for (const model of collectModelStrings(root)) {
    if (!OP1_8K_V2_PATTERN.test(model)) {
      throw new SnapshotImportError(
        'MODEL_MISMATCH',
        t('snapImport.modelMismatch', { model }),
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Hex parsing (raw text + JSON hex strings)
// ---------------------------------------------------------------------------

interface AddressStrip {
  readonly content: string;
}

function stripAddressPrefix(line: string): AddressStrip {
  // 0x0010: A1 01 ... / 0x0010 A1 01 ... (4+ hex digits required for the
  // whitespace form so 2-digit byte tokens like `0xA1 0x01 ...` stay intact)
  let match = /^0x[0-9a-f]{1,8}\s*:\s*(.*)$/i.exec(line);
  if (match) return { content: match[1] ?? '' };
  match = /^0x[0-9a-f]{4,8}\s+(.*)$/i.exec(line);
  if (match) return { content: match[1] ?? '' };
  // [0010] A1 01 ... / [0010]: ...
  match = /^\[[0-9a-f]{1,8}\]\s*:?\s*(.*)$/i.exec(line);
  if (match) return { content: match[1] ?? '' };
  // 0010: A1 01 ... / 0010:A101...
  match = /^[0-9a-f]{1,8}:\s*(.*)$/i.exec(line);
  if (match) return { content: match[1] ?? '' };
  // 0010<TAB or 2+ spaces or pipe>A1 01 ...
  match = /^[0-9a-f]{4,8}(?:\t|\s{2,}|\s*\|\s*)(.*)$/i.exec(line);
  if (match) return { content: match[1] ?? '' };
  // 0000 A1 01 ... (4–8 hex digit address token followed only by byte tokens)
  match = /^[0-9a-f]{4,8}\s+([0-9a-f]{2}(?:[\s,]+[0-9a-f]{2})*)\s*$/i.exec(line);
  if (match) return { content: match[1] ?? '' };
  return { content: line };
}

function invalidHex(message: string): SnapshotImportError {
  return new SnapshotImportError('INVALID_HEX', message);
}

/**
 * Parses a byte dump text (space/comma separated bytes, contiguous hex chunks,
 * and optional address prefixes such as `0000:`, `0x0010`, `[0020]`).
 */
export function parseHexText(text: string): Uint8Array {
  const cleaned = text.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/);
  const bytes: number[] = [];

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const lineNumber = lineIndex + 1;
    let line = (lines[lineIndex] ?? '').trim();
    if (line.length === 0) continue;
    if (line.startsWith('#') || line.startsWith(';') || line.startsWith('//')) continue;
    const commentIndex = line.indexOf('//');
    if (commentIndex >= 0) {
      line = line.slice(0, commentIndex).trim();
      if (line.length === 0) continue;
    }
    const { content } = stripAddressPrefix(line);
    const body = content.trim();
    if (body.length === 0) continue;

    const tokens = body.split(/[\s,]+/).filter((token) => token.length > 0);
    if (tokens.length === 0) continue;
    for (const rawToken of tokens) {
      let token = rawToken;
      if (/^0x/i.test(token)) token = token.slice(2);
      if (token.length === 0 || token.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(token)) {
        throw invalidHex(t('snapImport.invalidHexLine', { line: lineNumber, token: rawToken }));
      }
      for (let i = 0; i < token.length; i += 2) {
        bytes.push(Number.parseInt(token.slice(i, i + 2), 16));
      }
    }
  }

  return Uint8Array.from(bytes);
}

// ---------------------------------------------------------------------------
// Candidate building
// ---------------------------------------------------------------------------

interface CandidateInput {
  readonly index: number;
  readonly format: SnapshotFormat;
  readonly label: string;
  readonly rawBytes: Uint8Array;
  readonly notes: readonly string[];
}

function buildCandidate(input: CandidateInput): SnapshotCandidate {
  if (input.rawBytes.length !== SNAPSHOT_CANONICAL_SIZE && input.rawBytes.length !== SNAPSHOT_NATIVE_SIZE) {
    throw new SnapshotImportError(
      'INVALID_LENGTH',
      t('snapImport.bufferLength', { label: input.label, actual: input.rawBytes.length }),
    );
  }
  let normalized;
  try {
    normalized = normalizeFeatureResponse(input.rawBytes, {
      kind: 'config',
      requestedReportId: REPORT_ID_COMMAND,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new SnapshotImportError(
      'INVALID_FRAME',
      t('snapImport.frameDecodeFailed', { label: input.label, message }),
    );
  }
  if (normalized.busy || normalized.status !== 0x01) {
    throw new SnapshotImportError(
      'INVALID_FRAME',
      t('snapImport.frameBusy', { label: input.label }),
    );
  }
  let decoded: DecodedConfig;
  try {
    decoded = decodeConfigFrame(normalized.canonicalFrame);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new SnapshotImportError(
      'INVALID_FRAME',
      t('snapImport.frameNotConfig', { label: input.label, message }),
    );
  }
  return {
    id: `${input.format}-${input.index}-${input.label}`,
    label: input.label,
    format: input.format,
    bytes: normalized.canonicalFrame.slice(),
    decoded,
    shape: normalized.shape,
    rawLength: normalized.rawLength,
    trailingByte: normalized.trailingByte,
    notes: [...input.notes],
  };
}

function payloadValueToBytes(value: unknown, label: string): Uint8Array {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      throw invalidHex(t('snapImport.bytesEmpty', { label }));
    }
    return parseHexText(trimmed);
  }
  if (Array.isArray(value)) {
    const out = new Uint8Array(value.length);
    for (let i = 0; i < value.length; i += 1) {
      const item = value[i];
      if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item > 255) {
        throw invalidHex(t('snapImport.byteIndexInvalid', { label, index: i }));
      }
      out[i] = item;
    }
    return out;
  }
  throw invalidHex(t('snapImport.payloadNotFound', { label }));
}

// ---------------------------------------------------------------------------
// Format 1: Native phase0-hid-dump.json
// ---------------------------------------------------------------------------

interface JsonLeaf {
  readonly path: string[];
  readonly value: unknown;
}

const PAYLOAD_KEYS = [
  'hex',
  'hexString',
  'dataHex',
  'responseHex',
  'rawHex',
  'payloadHex',
  'raw',
  'rawData',
  'rawBytes',
  'bytes',
  'data',
  'payload',
  'buffer',
  'response',
  'frame',
  'received',
  'value',
] as const;

function isByteArray(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => typeof item === 'number' && Number.isInteger(item) && item >= 0 && item <= 255)
  );
}

function findDirectPayload(record: JsonRecord): unknown {
  for (const key of PAYLOAD_KEYS) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) return value;
    if (isByteArray(value)) return value;
    if (isRecord(value)) {
      for (const nestedKey of PAYLOAD_KEYS) {
        const nested = value[nestedKey];
        if (typeof nested === 'string' && nested.trim().length > 0) return nested;
        if (isByteArray(nested)) return nested;
      }
    }
  }
  return undefined;
}

function collectLeaves(value: unknown, path: string[], out: JsonLeaf[], depth = 0): void {
  if (depth > 8) return;
  if (typeof value === 'string' || isByteArray(value)) {
    out.push({ path, value });
    return;
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      collectLeaves(value[index], [...path, `[${index}]`], out, depth + 1);
    }
    return;
  }
  if (!isRecord(value)) return;
  const labelProp =
    typeof value['name'] === 'string'
      ? value['name']
      : typeof value['label'] === 'string'
        ? value['label']
        : typeof value['id'] === 'string'
          ? value['id']
          : null;
  const payload = findDirectPayload(value);
  if (labelProp !== null && payload !== undefined) {
    out.push({ path: [...path, labelProp], value: payload });
    return;
  }
  for (const key of Object.keys(value)) {
    collectLeaves(value[key], [...path, key], out, depth + 1);
  }
}

function collectNativeLeaves(root: JsonRecord): JsonLeaf[] {
  const leaves: JsonLeaf[] = [];
  for (const key of Object.keys(root)) {
    // Native dumps also carry a top-level `events` array; native capture
    // buffers live in `buffers` / `reads` / `descriptors` etc.
    if (key.toLowerCase() === 'events') continue;
    collectLeaves(root[key], [key], leaves);
  }
  return leaves;
}

function selectNativeLeaves(root: JsonRecord): {
  selected: Array<{ leaf: JsonLeaf; human: string }>;
  skipped: string[];
} {
  const leaves = collectNativeLeaves(root);
  const skipped: string[] = [];
  const selected: Array<{ leaf: JsonLeaf; human: string }> = [];

  const isExcluded = (human: string): boolean => EXCLUDED_TOKEN.test(human);
  const isConfigBuffer = (human: string, path: string[]): boolean => {
    const mentionsConfig = /\bconfig\b|설정/.test(human) || path.some((part) => /\bconfig\b/i.test(part));
    const mentionsA = /\ba1\b|\ba2\b|a1 read/.test(human);
    const bareA = path.length > 0 && /^(a1|a2|a1 read)$/.test(humanizeLabel(path[path.length - 1] ?? ''));
    return (mentionsConfig && mentionsA) || bareA;
  };

  for (const leaf of leaves) {
    const rawLabel = leaf.path.join(' > ') || '(root)';
    const human = humanizeLabel(rawLabel);
    if (isExcluded(human)) {
      skipped.push(t('snapImport.skippedExcluded', { label: rawLabel }));
      continue;
    }
    if (isConfigBuffer(human, leaf.path)) {
      selected.push({ leaf, human });
    }
  }

  // Fallback: accept any remaining non-FW/SET config leaf when no A1/A2/A1-read
  // specific buffer was labelled.
  if (selected.length === 0) {
    for (const leaf of leaves) {
      const rawLabel = leaf.path.join(' > ') || '(root)';
      const human = humanizeLabel(rawLabel);
      if (isExcluded(human)) continue;
      if (/\bconfig\b|설정/.test(human)) selected.push({ leaf, human });
    }
  }

  return { selected, skipped };
}

function parseNativePhase0Dump(root: JsonRecord): SnapshotParseResult {
  const { selected, skipped } = selectNativeLeaves(root);
  const candidates: SnapshotCandidate[] = [];

  let candidateIndex = 0;
  for (const { leaf } of selected) {
    const rawLabel = leaf.path.join(' > ') || 'Config';
    const bytes = payloadValueToBytes(leaf.value, rawLabel);
    candidates.push(
      buildCandidate({
        index: candidateIndex,
        format: 'native-phase0-json',
        label: rawLabel,
        rawBytes: bytes,
        notes: [],
      }),
    );
    candidateIndex += 1;
  }

  if (candidates.length === 0) {
    throw new SnapshotImportError(
      'NO_CANDIDATES',
      t('snapImport.noNativeCandidates'),
    );
  }
  return { format: 'native-phase0-json', candidates, skipped };
}

function isNativeMarkerKey(key: string): boolean {
  return ['buffers', 'descriptors', 'reads', 'native', 'phasedump', 'phases'].includes(key.toLowerCase());
}

function hasSpikeLoadEvents(events: readonly unknown[]): boolean {
  return events.some((event) => {
    if (!isRecord(event)) return false;
    if (event['type'] !== '원본') return false;
    const label = event['label'];
    return typeof label === 'string' && /^load\b/.test(humanizeLabel(label));
  });
}

// ---------------------------------------------------------------------------
// Format 2: WebHID spike JSON
// ---------------------------------------------------------------------------

function parseWebHidSpike(root: JsonRecord): SnapshotParseResult {
  const events = root['events'];
  if (!Array.isArray(events)) {
    throw new SnapshotImportError('NO_CANDIDATES', t('snapImport.spikeNoEvents'));
  }
  const skipped: string[] = [];
  const candidates: SnapshotCandidate[] = [];
  let candidateIndex = 0;

  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (!isRecord(event)) continue;
    const type = event['type'];
    const labelValue = event['label'];
    const label = typeof labelValue === 'string' ? labelValue.trim() : '';
    const human = humanizeLabel(label);

    if (type === '원본' && /\b(fw|firmware|펌웨어)\b/.test(human)) {
      skipped.push(t('snapImport.skippedFw', { label: label || t('snapImport.eventIndex', { n: index }) }));
      continue;
    }
    if (type !== '원본') continue;
    if (!/^load\b/.test(human)) continue;
    if (EXCLUDED_TOKEN.test(human)) {
      skipped.push(t('snapImport.skippedFwSet', { label: label || t('snapImport.eventIndex', { n: index }) }));
      continue;
    }
    const payload = findDirectPayload(event);
    if (payload === undefined) {
      throw invalidHex(t('snapImport.eventPayloadNotFound', { label: label || t('snapImport.eventIndex', { n: index }) }));
    }
    const candidateLabel = label || t('snapImport.loadEventIndex', { n: index + 1 });
    const bytes = payloadValueToBytes(payload, candidateLabel);
    candidates.push(
      buildCandidate({
        index: candidateIndex,
        format: 'webhid-spike-json',
        label: candidateLabel,
        rawBytes: bytes,
        notes: [t('snapImport.spikeEventNote', { n: index + 1 })],
      }),
    );
    candidateIndex += 1;
  }

  if (candidates.length === 0) {
    throw new SnapshotImportError(
      'NO_CANDIDATES',
      t('snapImport.spikeNoCandidates'),
    );
  }
  return { format: 'webhid-spike-json', candidates, skipped };
}

// ---------------------------------------------------------------------------
// Format 3: libyolk diagnostics bundle / backup JSON
// ---------------------------------------------------------------------------

function looksLikeLibyolkBundle(root: JsonRecord): boolean {
  const mirror = root['mirror'];
  if (
    isRecord(mirror) &&
    (typeof mirror['canonicalHex'] === 'string' || typeof mirror['rawHex'] === 'string')
  ) {
    return true;
  }
  return typeof root['library'] === 'string' && root['library'].startsWith('libyolk@');
}

function parseLibyolkBundle(root: JsonRecord, options: ParseSnapshotOptions): SnapshotParseResult {
  const mirror = root['mirror'];
  if (!isRecord(mirror)) {
    throw new SnapshotImportError(
      'NO_CANDIDATES',
      t('snapImport.bundleNoMirror'),
    );
  }
  let key: 'canonicalHex' | 'rawHex';
  let hexValue: unknown;
  if (typeof mirror['canonicalHex'] === 'string') {
    key = 'canonicalHex';
    hexValue = mirror['canonicalHex'];
  } else if (typeof mirror['rawHex'] === 'string') {
    key = 'rawHex';
    hexValue = mirror['rawHex'];
  } else {
    throw new SnapshotImportError(
      'NO_CANDIDATES',
      t('snapImport.bundleNoHex'),
    );
  }
  const label = t('snapImport.bundleLabel', { key });
  const bytes = payloadValueToBytes(hexValue, label);
  const library = typeof root['library'] === 'string' ? root['library'] : null;
  const notes: string[] = [];
  if (library) notes.push(library);
  if (typeof root['schemaVersion'] === 'number' || typeof root['schemaVersion'] === 'string') {
    notes.push(`schemaVersion ${String(root['schemaVersion'])}`);
  }
  const candidate = buildCandidate({
    index: 0,
    format: 'libyolk-bundle-json',
    label: options.fileName ? `${label} (${options.fileName})` : label,
    rawBytes: bytes,
    notes,
  });
  return { format: 'libyolk-bundle-json', candidates: [candidate], skipped: [] };
}

// ---------------------------------------------------------------------------
// Format 4: Raw hex text
// ---------------------------------------------------------------------------

function parseRawHexSnapshot(text: string, options: ParseSnapshotOptions): SnapshotParseResult {
  const bytes = parseHexText(text);
  if (bytes.length === 0) {
    throw new SnapshotImportError('EMPTY_INPUT', t('snapImport.emptyInput'));
  }
  if (bytes.length !== SNAPSHOT_CANONICAL_SIZE && bytes.length !== SNAPSHOT_NATIVE_SIZE) {
    throw new SnapshotImportError(
      'INVALID_LENGTH',
      t('snapImport.rawLength', { n: bytes.length }),
    );
  }
  const label = options.fileName
    ? `Raw Hex · ${options.fileName}`
    : t('snapImport.rawHexLabelBytes', { n: bytes.length });
  const candidate = buildCandidate({
    index: 0,
    format: 'raw-hex',
    label,
    rawBytes: bytes,
    notes: [t('snapImport.rawHexNote', { n: bytes.length })],
  });
  return { format: 'raw-hex', candidates: [candidate], skipped: [] };
}

// ---------------------------------------------------------------------------
// Public entry points
// ---------------------------------------------------------------------------

export function parseSnapshotText(text: string, options: ParseSnapshotOptions = {}): SnapshotParseResult {
  if (typeof text !== 'string') {
    throw new SnapshotImportError('INVALID_ENCODING', t('snapImport.stringRead'));
  }
  if (text.length > MAX_SNAPSHOT_FILE_BYTES) {
    throw new SnapshotImportError(
      'TOO_LARGE',
      t('snapImport.tooLarge'),
    );
  }
  const withoutBom = text.replace(/^\uFEFF/, '');
  if (new TextEncoder().encode(withoutBom).byteLength > MAX_SNAPSHOT_FILE_BYTES) {
    throw new SnapshotImportError(
      'TOO_LARGE',
      t('snapImport.tooLarge'),
    );
  }
  const trimmed = withoutBom.trim();
  if (trimmed.length === 0) {
    throw new SnapshotImportError('EMPTY_INPUT', t('snapImport.emptyInput'));
  }

  if (trimmed.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new SnapshotImportError('INVALID_JSON', t('snapImport.jsonParse', { message }));
    }
    if (!isRecord(parsed)) {
      throw new SnapshotImportError('UNSUPPORTED_FORMAT', t('snapImport.unsupportedJson'));
    }
    assertModelMatches(parsed);
    assertDeviceIdsMatch(parsed);

    // Native phase0-hid-dump.json can also contain an `events[]` array, so
    // detect native capture buffers (outside `events`) BEFORE spike detection.
    if (selectNativeLeaves(parsed).selected.length > 0) {
      return parseNativePhase0Dump(parsed);
    }
    const events = parsed['events'];
    if (Array.isArray(events)) {
      const hasNativeMarkers = Object.keys(parsed).some(isNativeMarkerKey);
      if (hasSpikeLoadEvents(events) || !hasNativeMarkers) {
        return parseWebHidSpike(parsed);
      }
      return parseNativePhase0Dump(parsed);
    }

    const isBundle =
      looksLikeLibyolkBundle(parsed) ||
      (('schemaVersion' in parsed || 'library' in parsed) && isRecord(parsed['mirror']));
    if (isBundle) {
      return parseLibyolkBundle(parsed, options);
    }
    return parseNativePhase0Dump(parsed);
  }

  if (trimmed.startsWith('[') && /^\s*\[\s*[{"]/.test(trimmed)) {
    throw new SnapshotImportError('UNSUPPORTED_FORMAT', t('snapImport.unsupportedArray'));
  }

  return parseRawHexSnapshot(trimmed, options);
}

export function parseSnapshotBytes(input: Uint8Array, fileName?: string): SnapshotParseResult {
  if (!(input instanceof Uint8Array)) {
    throw new SnapshotImportError('INVALID_ENCODING', t('snapImport.bytesRead'));
  }
  if (input.byteLength > MAX_SNAPSHOT_FILE_BYTES) {
    throw new SnapshotImportError(
      'TOO_LARGE',
      t('snapImport.tooLarge'),
    );
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(input);
  } catch {
    throw new SnapshotImportError('INVALID_ENCODING', t('snapImport.utf8Read'));
  }
  return parseSnapshotText(text, fileName ? { fileName } : {});
}

export async function parseSnapshotFile(file: File): Promise<SnapshotParseResult> {
  if (file.size > MAX_SNAPSHOT_FILE_BYTES) {
    throw new SnapshotImportError(
      'TOO_LARGE',
      t('snapImport.tooLarge'),
    );
  }
  const buffer = await file.arrayBuffer();
  return parseSnapshotBytes(new Uint8Array(buffer), file.name);
}
