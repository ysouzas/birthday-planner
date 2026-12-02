import { computed, inject, Service, signal } from '@angular/core';

import { LINK_FIELD } from '@shared/groups';

import { LocalDb } from './local-db';

import type { ConflictChoice, ConflictRecord, QueuedOp, Snapshot } from './local-db';
import type { Issue } from '@shared/errors';
import type { EventDoc, Id } from '@shared/models';
import type { AnyDoc, MutationOp, MutationResult, MutationTarget } from '@shared/sync';

/** A change the person made, before it gets its `opId`. */
export type NewOp = Omit<MutationOp, 'opId'>;

/** A server doc an answer carried, for the copy. */
export interface ServerDoc {
  target: MutationTarget;
  doc: AnyDoc | EventDoc;
}

/** An op the server refused: dropped, and its reason shown until dismissed. */
export interface RefusedOp {
  opId: string;
  target: MutationTarget;
  docId: Id;
  issue: Issue;
}

/** What one answer of `POST /api/mutations` did to the queue. */
export interface Settled {
  /** Server docs to store in the copy (applied ops and the current version of conflicting ones). */
  docs: ServerDoc[];
  /** How many ops got an answer and left the queue. */
  settled: number;
}

/** A promise resolved from outside (ES2022 has no Promise.withResolvers). */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>(done => (resolve = done));
  return { promise, resolve };
}

const FALLBACK_ISSUE: Issue = { code: 'server-error' };

const sameDoc = (a: NewOp, b: NewOp): boolean => a.target === b.target && a.docId === b.docId;

/** A line between two boxes is one change per pair: two of them in a row are two ops, never one. */
const drawsLine = (op: NewOp): boolean => Object.hasOwn(op.fields ?? {}, LINK_FIELD);

/** Patches of the same doc touching only fields the waiting one already has: one op is enough. */
function canCoalesce(tail: QueuedOp | undefined, op: NewOp): tail is QueuedOp {
  return (
    tail !== undefined &&
    !tail.sent &&
    !drawsLine(op) &&
    !drawsLine(tail.op) &&
    tail.op.action === 'patch' &&
    op.action === 'patch' &&
    sameDoc(tail.op, op) &&
    Object.keys(op.fields ?? {}).every(field => Object.hasOwn(tail.op.fields ?? {}, field))
  );
}

/** The fields to send again once every clashing field has a decision: the rest of the op plus "keep mine" ones. */
function keptFields(record: ConflictRecord): Record<string, unknown> {
  const theirs = new Set(record.conflicts.filter(c => record.choices[c.field] === 'theirs').map(c => c.field));
  return Object.fromEntries(Object.entries(record.fields).filter(([field]) => !theirs.has(field)));
}

function resend(record: ConflictRecord): NewOp | null {
  const baseUpdatedAt = record.serverDoc?.updatedAt;
  const base = { target: record.target, docId: record.docId, ...(baseUpdatedAt && { baseUpdatedAt }) };
  if (record.action === 'delete') {
    return Object.values(record.choices).includes('mine') ? { ...base, action: 'delete' } : null;
  }
  const fields = keptFields(record);
  // A clashing put means the doc exists now: what is kept goes as a patch on the server's version.
  return Object.keys(fields).length ? { ...base, action: 'patch', fields } : null;
}

/**
 * The single, ordered queue of changes made on this device (docs/SPEC.md section 8). Every change is written to
 * IndexedDB before the screen shows it, gets a client `opId` (resending is always safe) and waits here until the
 * server answers it. Also keeps the ops the server answered `conflict` (until the person decides) or `refused`.
 *
 * Calls run one at a time, so a change typed while a chunk is in flight never lands inside an op already sent.
 * Sending itself is `Sync`'s job: it takes chunks with `take` and hands the answer back to `settle`.
 */
/** Refusals that are not about the change itself: keep the op and send it again on the next cycle. */
const RETRYABLE_REFUSALS: ReadonlySet<string> = new Set(['doc-busy']);
const isRetryableRefusal = (result: MutationResult): boolean =>
  result.status === 'refused' && RETRYABLE_REFUSALS.has(result.error?.code ?? '');

@Service()
export class MutationQueue {
  private readonly db = inject(LocalDb);
  private readonly entries = signal<readonly QueuedOp[]>([]);
  private readonly conflictState = signal<readonly ConflictRecord[]>([]);
  private readonly refusedState = signal<readonly RefusedOp[]>([]);
  private readonly listeners = new Set<() => void>();
  private chain: Promise<unknown> = Promise.resolve();
  /** Bumped by `reset`: work queued before it is dropped instead of writing into the next person's copy. */
  private epoch = 0;
  private ready = deferred();

  /** Waiting ops, in replay order. */
  readonly ops = this.entries.asReadonly();
  readonly pendingCount = computed(() => this.entries().length);
  readonly conflicts = this.conflictState.asReadonly();
  readonly refused = this.refusedState.asReadonly();

  /** Loads the queue and the open conflicts of the copy; changes made before this wait for it. */
  restore(snapshot: Pick<Snapshot, 'queue' | 'conflicts'>): void {
    this.entries.set([...snapshot.queue].sort((a, b) => a.seq - b.seq));
    this.conflictState.set(snapshot.conflicts);
    this.ready.resolve();
  }

  /** Forgets everything in memory (sign-out); the disk is cleared by `LocalDb.clear`. */
  reset(): void {
    this.epoch++;
    this.ready = deferred();
    this.entries.set([]);
    this.conflictState.set([]);
    this.refusedState.set([]);
  }

  /** Calls `listener` after every new change, so the sync can send it soon. Returns the unsubscribe. */
  onEnqueue(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Queues a change: persisted first, then visible to the screen. A patch to the same doc and fields as the last
   * waiting (never sent) op is merged into it, keeping its `baseUpdatedAt`.
   */
  async enqueue(op: NewOp, at = new Date().toISOString()): Promise<void> {
    await this.ready.promise;
    const done = await this.exclusive(async () => {
      const tail = this.entries().at(-1);
      if (canCoalesce(tail, op)) {
        const merged: QueuedOp = { ...tail, op: { ...tail.op, fields: { ...tail.op.fields, ...op.fields } }, at };
        await this.db.apply({ putOps: [merged] });
        this.entries.update(list => list.map(entry => (entry.seq === merged.seq ? merged : entry)));
        return true;
      }
      const entry = { op: { ...op, opId: crypto.randomUUID() }, at, sent: false };
      const seq = await this.db.addOp(entry);
      this.entries.update(list => [...list, { seq, ...entry }]);
      return true;
    });
    if (done) {
      this.listeners.forEach(listener => listener());
    }
  }

  /** The first `max` waiting ops, marked as sent (from now on they are never merged with a newer change). */
  async take(max: number): Promise<QueuedOp[]> {
    const chunk = await this.exclusive(async () => {
      const first = this.entries().slice(0, max);
      const marked = new Map(first.filter(e => !e.sent).map(e => [e.seq, { ...e, sent: true }]));
      if (marked.size) {
        await this.db.apply({ putOps: [...marked.values()] });
        this.entries.update(list => list.map(entry => marked.get(entry.seq) ?? entry));
      }
      return first.map(entry => marked.get(entry.seq) ?? entry);
    });
    return chunk ?? [];
  }

  /**
   * Applies the per-op answers: `applied` leaves the queue (its doc goes to the copy), `conflict` moves to the
   * conflicts with the server doc, `refused` is dropped and its reason kept for the sync bar. Ops without an answer
   * stay and go again next time.
   */
  async settle(results: readonly MutationResult[]): Promise<Settled> {
    const settled = await this.exclusive(() => this.applyResults(results));
    return settled ?? { docs: [], settled: 0 };
  }

  /**
   * Decides one clashing field. When every clashing field of the op has a decision, what is kept ("Manter a minha"
   * fields plus the fields that did not clash) is queued again on top of the server's version; "Usar a outra versão"
   * fields are simply dropped.
   */
  async resolve(opId: string, field: string, choice: ConflictChoice): Promise<void> {
    const next = await this.exclusive(async () => {
      const record = this.conflictState().find(r => r.opId === opId);
      if (!record?.conflicts.some(c => c.field === field)) {
        return null;
      }
      const decided: ConflictRecord = { ...record, choices: { ...record.choices, [field]: choice } };
      const complete = decided.conflicts.every(c => decided.choices[c.field] !== undefined);
      await this.db.apply(complete ? { removeConflicts: [opId] } : { putConflicts: [decided] });
      this.conflictState.update(list =>
        complete ? list.filter(r => r.opId !== opId) : list.map(r => (r.opId === opId ? decided : r))
      );
      return complete ? resend(decided) : null;
    });
    if (next) {
      await this.enqueue(next);
    }
  }

  /** Hides a refused op's message. */
  dismissRefused(opId: string): void {
    this.refusedState.update(list => list.filter(item => item.opId !== opId));
  }

  private async applyResults(results: readonly MutationResult[]): Promise<Settled> {
    const byOpId = new Map(this.entries().map(entry => [entry.op.opId, entry]));
    const done = new Set<number>();
    const docs: ServerDoc[] = [];
    const conflicts: ConflictRecord[] = [];
    const refused: RefusedOp[] = [];
    let rebased = new Map<number, QueuedOp>();
    for (const result of results) {
      const entry = byOpId.get(result.opId);
      // `doc-busy`: the server lost the write race a few times; the same op (same opId) is simply sent again later.
      if (!entry || done.has(entry.seq) || isRetryableRefusal(result)) {
        continue;
      }
      done.add(entry.seq);
      const { target, docId } = entry.op;
      if (result.doc) {
        docs.push({ target, doc: result.doc });
      }
      if (result.status === 'applied' && result.doc) {
        rebased = this.rebase(entry, result.doc.updatedAt, done, rebased);
      } else if (result.status === 'conflict') {
        conflicts.push(conflictOf(entry, result));
      } else if (result.status === 'refused') {
        refused.push({ opId: result.opId, target, docId, issue: result.error ?? FALLBACK_ISSUE });
      }
    }
    const removeOps = [...done];
    const putOps = [...rebased.values()].filter(entry => !done.has(entry.seq));
    await this.db.apply({ removeOps, putOps, putConflicts: conflicts });
    const changed = new Map(putOps.map(entry => [entry.seq, entry]));
    this.entries.update(list => list.filter(e => !done.has(e.seq)).map(e => changed.get(e.seq) ?? e));
    this.conflictState.update(list => [...list.filter(r => !conflicts.some(c => c.opId === r.opId)), ...conflicts]);
    this.refusedState.update(list => [...list, ...refused]);
    return { docs, settled: done.size };
  }

  /**
   * After an op is applied, the later waiting ops made on the same copy of that doc now stand on the server's new
   * version (which includes this device's change), so they would otherwise clash with it.
   */
  private rebase(
    applied: QueuedOp,
    updatedAt: string,
    done: ReadonlySet<number>,
    rebased: Map<number, QueuedOp>
  ): Map<number, QueuedOp> {
    for (const original of this.entries()) {
      const entry = rebased.get(original.seq) ?? original;
      const later = entry.seq > applied.seq && !entry.sent && !done.has(entry.seq);
      if (later && sameDoc(entry.op, applied.op) && entry.op.baseUpdatedAt === applied.op.baseUpdatedAt) {
        rebased.set(entry.seq, { ...entry, op: { ...entry.op, baseUpdatedAt: updatedAt } });
      }
    }
    return rebased;
  }

  /** Runs `task` after the previous one; skipped (undefined) when a reset happened in between. */
  private exclusive<T>(task: () => Promise<T>): Promise<T | undefined> {
    const epoch = this.epoch;
    const run = this.chain.then(() => (epoch === this.epoch ? task() : undefined));
    this.chain = run.catch(() => undefined);
    return run;
  }
}

function conflictOf(entry: QueuedOp, result: MutationResult): ConflictRecord {
  return {
    opId: entry.op.opId,
    target: entry.op.target,
    docId: entry.op.docId,
    action: entry.op.action,
    fields: entry.op.fields ?? {},
    conflicts: result.conflicts ?? [],
    serverDoc: result.doc ?? null,
    choices: {},
    at: entry.at,
  };
}
