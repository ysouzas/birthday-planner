/** Builds the rows a change writes: server bookkeeping, field stamps, the replay guard and the size limit. */
import { refuse } from '../errors.js';
import { rememberOp, restamp, sameData } from './fields.js';
import { TARGETS } from './kinds.js';

import type { MutationTarget } from '../../shared/sync.js';
import type { Caller } from '../access/ports.js';
import type { Doc, StoredDoc } from './ports.js';

/**
 * Table Storage keeps at most 64 KiB (UTF-16, so 32 Ki characters) in one string property; the doc JSON must fit in
 * its `doc` column.
 */
export const MAX_DOC_JSON_LENGTH = 32_000;

/** Who writes and when: every row of one change gets the same `updatedAt`. */
export interface WriteContext {
  caller: Caller;
  /** Server clock, ISO. */
  at: string;
}

/** A doc to write: the row it replaces (null for a new one) and the doc as it will be. */
export interface Change {
  old: StoredDoc | null;
  next: Doc;
}

/**
 * The row to write for `change`: `updatedAt` / `updatedBy` from the server, stamps for the fields that changed, and
 * `opId` remembered when this is the op's own doc.
 */
export function writtenRow(target: MutationTarget, change: Change, context: WriteContext, opId?: string): StoredDoc {
  const doc: Doc = { ...change.next, updatedAt: context.at, updatedBy: context.caller.name };
  if (JSON.stringify(doc).length > MAX_DOC_JSON_LENGTH) {
    refuse('invalid', 'doc-too-large');
  }
  const stamp = {
    at: context.at,
    by: context.caller.name,
    ...(context.caller.deviceId && { deviceId: context.caller.deviceId }),
  };
  const appliedOps = change.old?.appliedOps ?? [];
  return {
    doc,
    stamps: restamp(change.old, doc, TARGETS[target].fields, stamp),
    appliedOps: opId === undefined ? appliedOps : rememberOp(appliedOps, opId),
    version: change.old?.version,
  };
}

/** Changes that would write the same data again are left out (a deleted doc coming back is a change). */
export const effective = (changes: readonly Change[]): Change[] =>
  changes.filter(
    ({ old, next }) => old === null || !sameData(old.doc, next) || (old.doc.deletedAt ?? '') !== (next.deletedAt ?? '')
  );
