/**
 * Per-field bookkeeping of the merge (docs/SPEC.md section 8): deep equality, applying a patch, the field stamps that
 * say who changed each field and when, and the conflicts of a patch made on an older copy.
 */
import { isPlainObject } from '../../shared/guests.js';

import type { FieldConflict } from '../../shared/sync.js';
import type { Caller } from '../access/ports.js';
import type { Doc, FieldStamp, FieldStamps, StoredDoc } from './ports.js';

export type Fields = Record<string, unknown>;

/** Set by the server on every doc: never data, never stamped, never taken from a client. */
const BOOKKEEPING_KEYS: ReadonlySet<string> = new Set(['id', 'eventId', 'updatedAt', 'updatedBy', 'deletedAt']);

/** The last opIds kept per doc: far more than a device queues for one doc between two answers. */
export const MAX_REMEMBERED_OPS = 50;

/** A doc seen as plain fields (docs are JSON objects; the model types have no index signature). */
export const fieldsOf = (doc: Doc): Fields => doc as unknown as Fields;

/** Own property only: a key such as `__proto__` never reaches the prototype. */
export const own = (record: Fields, key: string): unknown => (Object.hasOwn(record, key) ? record[key] : undefined);

/** JSON-like deep equality; key order is ignored and a missing key equals undefined. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => sameValue(item, b[index]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every(key => sameValue(own(a, key), own(b, key)));
  }
  return false;
}

/** The data fields of a doc (bookkeeping left out). */
export const dataKeys = (doc: Doc): string[] => Object.keys(doc).filter(key => !BOOKKEEPING_KEYS.has(key));

/** Same data, whatever the bookkeeping says. */
export function sameData(a: Doc, b: Doc): boolean {
  const keys = new Set([...dataKeys(a), ...dataKeys(b)]);
  return [...keys].every(key => sameValue(own(fieldsOf(a), key), own(fieldsOf(b), key)));
}

/** The patch applied: an undefined value removes the field (a cleared optional field). */
export function mergePatch<T extends Doc>(doc: T, patch: Fields): T {
  const next: Fields = { ...fieldsOf(doc) };
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) {
      delete next[field];
    } else {
      next[field] = value;
    }
  }
  return next as unknown as T;
}

/** Who changed a field last. A row without stamps (imported as is) changed every field at its `updatedAt`. */
export function stampOf(row: StoredDoc, field: string): FieldStamp {
  return row.stamps?.get(field) ?? { at: row.doc.updatedAt, by: row.doc.updatedBy };
}

/**
 * The stamps of `next` as it will be written: changed fields get `stamp`, the others keep theirs. Every known field
 * of the kind is stamped (present or not), so a field set for the first time later is not mistaken for a new change.
 */
export function restamp(
  old: StoredDoc | null,
  next: Doc,
  knownFields: readonly string[],
  stamp: FieldStamp
): FieldStamps {
  const keys = new Set([...knownFields, ...dataKeys(next), ...(old ? dataKeys(old.doc) : [])]);
  const stamps = new Map<string, FieldStamp>();
  for (const field of keys) {
    const unchanged = old !== null && sameValue(own(fieldsOf(old.doc), field), own(fieldsOf(next), field));
    stamps.set(field, unchanged ? stampOf(old, field) : stamp);
  }
  return stamps;
}

/** The device's own earlier change: its queue is ordered, so its later op wins over it without asking. */
const isOwnChange = (stamp: FieldStamp, caller: Caller): boolean =>
  stamp.deviceId !== undefined && stamp.deviceId !== '' && stamp.deviceId === caller.deviceId;

/**
 * Fields of the patch someone else changed on the server after `baseMs`, to a value other than the patch's. A field
 * changed to the same value is no conflict, and fields the patch does not touch never are (they merge).
 */
export function conflictsOf(row: StoredDoc, patch: Fields, baseMs: number, caller: Caller): FieldConflict[] {
  return Object.keys(patch).flatMap((field): FieldConflict[] => {
    const stamp = stampOf(row, field);
    const mine = patch[field];
    const server = own(fieldsOf(row.doc), field);
    if (Date.parse(stamp.at) <= baseMs || sameValue(mine, server) || isOwnChange(stamp, caller)) {
      return [];
    }
    return [{ field, mine: mine ?? null, server: server ?? null, serverBy: stamp.by, serverAt: stamp.at }];
  });
}

/** `opId` added to the remembered ops, the oldest dropped past MAX_REMEMBERED_OPS. */
export const rememberOp = (ops: readonly string[], opId: string): string[] =>
  [...ops.filter(op => op !== opId), opId].slice(-MAX_REMEMBERED_OPS);
