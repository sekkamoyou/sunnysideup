// SPDX-License-Identifier: MPL-2.0
/**
 * Snapshot A/B store. Every saved and returned byte array is an independent
 * copy so mutating a source buffer, a parser result, or a returned record can
 * never alter the stored A/B snapshots.
 */
import { decodeConfigFrame, type ButtonControl, type DecodedConfig } from 'libyolk';
import { t } from './i18n.js';
import { SNAPSHOT_CANONICAL_SIZE, type SnapshotFormat } from './snapshot-import.js';

export type SnapshotSlot = 'A' | 'B';

export type SnapshotRecordFormat = SnapshotFormat | 'session';

export interface SnapshotRecordInput {
  readonly label: string;
  readonly format: SnapshotRecordFormat;
  readonly bytes: Uint8Array;
  readonly notes?: readonly string[];
  readonly savedAt?: number;
}

export interface SnapshotRecord {
  readonly slot: SnapshotSlot;
  readonly label: string;
  readonly format: SnapshotRecordFormat;
  readonly bytes: Uint8Array;
  readonly decoded: DecodedConfig;
  readonly savedAt: number;
  readonly notes: readonly string[];
}

export interface SnapshotStoreState {
  readonly A: SnapshotRecord | null;
  readonly B: SnapshotRecord | null;
}

function cloneDecodedConfig(decoded: DecodedConfig): DecodedConfig {
  return {
    ...decoded,
    raw: decoded.raw.slice(),
    liftOffLed: { ...decoded.liftOffLed },
    ledRecordsRaw: [...decoded.ledRecordsRaw],
    cpiStages: decoded.cpiStages.map((stage) => ({ ...stage, raw: [...stage.raw] })),
    buttonSlots: decoded.buttonSlots.map((slot) => {
      const control: ButtonControl = { ...slot.control };
      return {
        ...slot,
        actionBytes: [...slot.actionBytes],
        control,
      };
    }),
    warnings: {
      ...decoded.warnings,
      spdtIgnoredSlots: [...decoded.warnings.spdtIgnoredSlots],
      unknownActionSlots: [...decoded.warnings.unknownActionSlots],
      unknownReservedNonZeroOffsets: [...decoded.warnings.unknownReservedNonZeroOffsets],
    },
  };
}

function cloneRecord(record: SnapshotRecord | null): SnapshotRecord | null {
  if (!record) return null;
  return {
    ...record,
    bytes: record.bytes.slice(),
    decoded: cloneDecodedConfig(record.decoded),
    notes: [...record.notes],
  };
}

export class SnapshotStore {
  #A: SnapshotRecord | null = null;
  #B: SnapshotRecord | null = null;
  readonly #listeners = new Set<(state: SnapshotStoreState) => void>();

  subscribe(listener: (state: SnapshotStoreState) => void): () => void {
    this.#listeners.add(listener);
    listener(this.getState());
    return () => {
      this.#listeners.delete(listener);
    };
  }

  getState(): SnapshotStoreState {
    return { A: cloneRecord(this.#A), B: cloneRecord(this.#B) };
  }

  get(slot: SnapshotSlot): SnapshotRecord | null {
    return cloneRecord(slot === 'A' ? this.#A : this.#B);
  }

  setSnapshot(slot: SnapshotSlot, input: SnapshotRecordInput): SnapshotRecord {
    if (!(input.bytes instanceof Uint8Array) || input.bytes.length !== SNAPSHOT_CANONICAL_SIZE) {
      throw new Error(
        t('snapshot.wrongBytes', { expected: SNAPSHOT_CANONICAL_SIZE, actual: input.bytes.length }),
      );
    }
    const copy = input.bytes.slice();
    const decoded = decodeConfigFrame(copy);
    const record: SnapshotRecord = {
      slot,
      label: input.label,
      format: input.format,
      bytes: copy,
      decoded,
      savedAt: input.savedAt ?? Date.now(),
      notes: [...(input.notes ?? [])],
    };
    if (slot === 'A') this.#A = record;
    else this.#B = record;
    this.#emit();
    return cloneRecord(record) as SnapshotRecord;
  }

  clear(slot: SnapshotSlot): void {
    if (slot === 'A') this.#A = null;
    else this.#B = null;
    this.#emit();
  }

  clearAll(): void {
    this.#A = null;
    this.#B = null;
    this.#emit();
  }

  #emit(): void {
    if (this.#listeners.size === 0) return;
    const state = this.getState();
    for (const listener of [...this.#listeners]) listener(state);
  }
}
