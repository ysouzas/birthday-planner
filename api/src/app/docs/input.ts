/** Reads the `POST mutations` body: the op list as a whole, then each op on its own (a bad op never fails the rest). */
import { isoDateTime, isPlainObject } from '../../shared/guests.js';
import { isDocId } from '../../shared/models.js';
import { EVENT_DOC_ID, MAX_MUTATION_OPS, MUTATION_ACTIONS } from '../../shared/sync.js';
import { refuse } from '../errors.js';
import { MUTATION_TARGETS } from './kinds.js';

import type { Issue } from '../../shared/errors.js';
import type { MutationOp } from '../../shared/sync.js';

/** The ops of the body, at most MAX_MUTATION_OPS; each one is checked later, alone. */
export function parseOps(body: Record<string, unknown>): unknown[] {
  const ops = body['ops'];
  if (!Array.isArray(ops)) {
    return refuse('invalid', 'field-invalid', { field: 'ops' });
  }
  if (ops.length > MAX_MUTATION_OPS) {
    refuse('invalid', 'field-too-many', { field: 'ops', max: MAX_MUTATION_OPS });
  }
  return ops;
}

/** Whether the body deletes anything (those calls get an activity line). */
export const hasDelete = (ops: readonly unknown[]): boolean =>
  ops.some(op => isPlainObject(op) && op['action'] === 'delete');

export type ParsedOp = { ok: true; op: MutationOp } | { ok: false; opId: string; error: Issue };

const invalid = (opId: string, field: string): ParsedOp => ({
  ok: false,
  opId,
  error: { code: 'field-invalid', params: { field } },
});

/** One op, or the first reason it cannot be applied (`opId` is '' when it has none usable). */
export function parseOp(raw: unknown, index: number): ParsedOp {
  const at = `ops[${index}]`;
  if (!isPlainObject(raw)) {
    return invalid('', at);
  }
  const opId = isDocId(raw['opId']) ? raw['opId'] : '';
  if (!opId) {
    return invalid('', `${at}.opId`);
  }
  const target = MUTATION_TARGETS.find(candidate => candidate === raw['target']);
  const action = MUTATION_ACTIONS.find(candidate => candidate === raw['action']);
  const docId = raw['docId'];
  if (!target) {
    return invalid(opId, `${at}.target`);
  }
  if (!action) {
    return invalid(opId, `${at}.action`);
  }
  if (!isDocId(docId) || (target === 'event' && docId !== EVENT_DOC_ID)) {
    return invalid(opId, `${at}.docId`);
  }
  const fields = raw['fields'];
  if (action !== 'delete' && !isPlainObject(fields)) {
    return invalid(opId, `${at}.fields`);
  }
  const base = raw['baseUpdatedAt'];
  if (base !== undefined && !isoDateTime(base, 'baseUpdatedAt').ok) {
    return invalid(opId, `${at}.baseUpdatedAt`);
  }
  const op: MutationOp = {
    opId,
    target,
    docId,
    action,
    ...(isPlainObject(fields) && { fields }),
    ...(typeof base === 'string' && { baseUpdatedAt: base }),
  };
  return { ok: true, op };
}
