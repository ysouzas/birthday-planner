/**
 * `POST mutations` (docs/SPEC.md section 8): the device's queue, applied in order, one answer per op. Every write is
 * a read-modify-write by ETag with up to MAX_ATTEMPTS tries. A patch carries only the fields the person changed and
 * the `baseUpdatedAt` of the copy it was made on: fields someone else changed since merge, the same field changed to
 * another value is a conflict (and nothing of that op is written).
 */
import { readRecord } from '../../shared/guests.js';
import { Refusal, refuse } from '../errors.js';
import { conflictsOf, mergePatch } from './fields.js';
import { parseOp } from './input.js';
import { isDeleted, storeOf, TARGETS } from './kinds.js';
import { checkedFields, planChanges, splitSpecials } from './links.js';
import { effective, writtenRow } from './rows.js';
import { EPOCH, isoAt } from './time.js';
import { deleteDoc, MAX_ATTEMPTS, writeContext } from './trash.js';

import type { Issue } from '../../shared/errors.js';
import type { MutationOp, MutationResult, MutationsResponse } from '../../shared/sync.js';
import type { Caller } from '../access/ports.js';
import type { Fields } from './fields.js';
import type { Doc, DocsDeps, StoredDoc } from './ports.js';
import type { Change, WriteContext } from './rows.js';

const applied = (op: MutationOp, doc: Doc): MutationResult => ({ opId: op.opId, status: 'applied', doc });

const firstIssue = (issues: readonly Issue[]): void => {
  const [first] = issues;
  if (first) {
    refuse('invalid', first.code, first.params);
  }
};

/**
 * Writes the changes all or nothing, the op's own doc remembering the opId. Answers the op's doc as stored now
 * (`unchanged` when only other docs moved), or null when a row changed meanwhile.
 */
async function commit(
  deps: DocsDeps,
  op: MutationOp,
  context: WriteContext,
  changes: readonly Change[],
  unchanged: Doc | null
): Promise<Doc | null> {
  const rows = changes.map(change =>
    writtenRow(op.target, change, context, change.next.id === op.docId ? op.opId : undefined)
  );
  if (!(await storeOf(deps, op.target).write(rows))) {
    return null;
  }
  return rows.find(row => row.doc.id === op.docId)?.doc ?? unchanged;
}

/**
 * A patch on `row`: conflicts first, then the merge and the rules that reach other docs. Answers the result, or null
 * when the write lost a race (read again and retry).
 */
async function patchRow(
  deps: DocsDeps,
  op: MutationOp,
  row: StoredDoc,
  base: string,
  caller: Caller
): Promise<MutationResult | null> {
  const { fields, specials } = splitSpecials(op.target, op.fields ?? {});
  const { patch, issues } = TARGETS[op.target].sanitize(fields);
  firstIssue(issues);
  const conflicts = conflictsOf(row, checkedFields(patch, specials), Date.parse(base), caller);
  if (conflicts.length > 0) {
    return { opId: op.opId, status: 'conflict', doc: row.doc, conflicts };
  }
  const context = writeContext(deps, caller);
  const merged = mergePatch(row.doc, patch);
  const changes = effective(await planChanges(deps, op.target, row, merged, specials, Object.keys(patch)));
  if (changes.length === 0) {
    return applied(op, row.doc);
  }
  const doc = await commit(deps, op, context, changes, row.doc);
  return doc ? applied(op, doc) : null;
}

/** Reads the doc of an op that needs one: missing and deleted docs are refused, a replayed op is answered as is. */
async function liveRow(deps: DocsDeps, op: MutationOp): Promise<StoredDoc | MutationResult> {
  const row = (await storeOf(deps, op.target).get(op.docId)) ?? refuse('not-found', 'doc-not-found');
  if (row.appliedOps.includes(op.opId)) {
    return applied(op, row.doc);
  }
  return isDeleted(row.doc) ? refuse('conflict', 'doc-deleted') : row;
}

const isResult = (value: StoredDoc | MutationResult): value is MutationResult => 'status' in value;

async function patchDoc(deps: DocsDeps, op: MutationOp, base: string, caller: Caller): Promise<MutationResult> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const row = await liveRow(deps, op);
    if (isResult(row)) {
      return row;
    }
    const result = await patchRow(deps, op, row, base, caller);
    if (result) {
      return result;
    }
  }
  return refuse('conflict', 'doc-busy');
}

/** A new doc from a `put`: every required field read by the shared readers, defaults for the rest. */
async function createDoc(deps: DocsDeps, op: MutationOp, caller: Caller): Promise<Doc | null> {
  const { fields, specials } = splitSpecials(op.target, op.fields ?? {});
  // A new budget is chosen through chooseBudget, so it is read as received first.
  const input: Fields = specials.choose ? { ...fields, status: 'received' } : fields;
  const read = readRecord(input, TARGETS[op.target].newDocReaders);
  if (!read.ok) {
    firstIssue(read.issues);
    return null;
  }
  const context = writeContext(deps, caller);
  const doc = {
    ...read.value,
    id: op.docId,
    eventId: deps.eventId,
    updatedAt: context.at,
    updatedBy: caller.name,
  } as unknown as Doc;
  const changes = await planChanges(deps, op.target, null, doc, specials, Object.keys(input));
  return commit(deps, op, context, changes, null);
}

/**
 * Create by client id. Resending never duplicates: a doc that exists already takes the `put` as a patch of the fields
 * it sent (same content = nothing to write), on the given base or, without one, on the epoch.
 */
async function putDoc(deps: DocsDeps, op: MutationOp, caller: Caller): Promise<MutationResult> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const row = await storeOf(deps, op.target).get(op.docId);
    if (row) {
      return row.appliedOps.includes(op.opId)
        ? applied(op, row.doc)
        : patchDoc(deps, op, op.baseUpdatedAt ?? EPOCH, caller);
    }
    const created = await createDoc(deps, op, caller);
    if (created) {
      return applied(op, created);
    }
  }
  return refuse('conflict', 'doc-busy');
}

/**
 * The party settings drive every count, total and seat, so only an admin device changes them. The role is the one
 * the guard read from the token's row, never anything the body says; checked before any read, so a refused op
 * learns nothing about the stored event.
 */
function checkAllowed(op: MutationOp, caller: Caller): void {
  if (op.target === 'event' && caller.role !== 'admin') {
    refuse('forbidden', 'event-admin-only');
  }
}

function runOp(deps: DocsDeps, op: MutationOp, caller: Caller): Promise<MutationResult> {
  checkAllowed(op, caller);
  if (op.action === 'put') {
    return putDoc(deps, op, caller);
  }
  if (op.action === 'delete') {
    return deleteDoc(deps, op, caller);
  }
  const base = op.baseUpdatedAt ?? refuse('invalid', 'field-invalid', { field: 'baseUpdatedAt' });
  return patchDoc(deps, op, base, caller);
}

const refused = (opId: string, error: Issue): MutationResult => ({ opId, status: 'refused', error });

async function applyOne(deps: DocsDeps, raw: unknown, index: number, caller: Caller): Promise<MutationResult> {
  const parsed = parseOp(raw, index);
  if (!parsed.ok) {
    return refused(parsed.opId, parsed.error);
  }
  try {
    return await runOp(deps, parsed.op, caller);
  } catch (err) {
    if (err instanceof Refusal) {
      return refused(parsed.op.opId, { code: err.code, ...(err.params && { params: err.params }) });
    }
    throw err;
  }
}

/** The ops in order, each answered on its own; a storage failure (not a bad op) fails the call so it is replayed. */
export async function applyMutations(
  deps: DocsDeps,
  ops: readonly unknown[],
  caller: Caller
): Promise<MutationsResponse> {
  const results: MutationResult[] = [];
  for (const [index, raw] of ops.entries()) {
    results.push(await applyOne(deps, raw, index, caller));
  }
  return { results, now: isoAt(deps.now()) };
}
