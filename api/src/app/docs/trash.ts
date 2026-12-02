/**
 * Soft delete, the trash and undo (docs/SPEC.md section 7.5). A delete keeps the doc as a tombstone (`deletedAt`, so
 * every device's sync drops it) and adds a `trash:<undoId>` entry kept TRASH_DAYS days. Table Storage has no TTL:
 * reading the trash deletes the expired entries and hard-deletes their tombstones.
 */
import { groupsById, relinkGroup, unlinkGroup } from '../../shared/groups.js';
import { isActive, MAX_PARENTS, unlinkGuest, validParentIds } from '../../shared/guests.js';
import { TRASH_DAYS } from '../../shared/sync.js';
import { refuse } from '../errors.js';
import { fieldsOf } from './fields.js';
import { isDeleted, storeOf, TARGETS } from './kinds.js';
import { writtenRow } from './rows.js';
import { isoAt } from './time.js';

import type { AffinityGroup, Budget, Guest, Id } from '../../shared/models.js';
import type { AnyDoc, MutationOp, MutationResult, MutationTarget, TrashItem } from '../../shared/sync.js';
import type { Caller } from '../access/ports.js';
import type { Doc, DocRepo, DocsDeps, StoredDoc, StoredTrash } from './ports.js';
import type { Change, WriteContext } from './rows.js';

const DAY_MS = 24 * 60 * 60_000;
/** Lost compare-and-swap writes are retried this many times before giving up. */
export const MAX_ATTEMPTS = 3;
/** Expired entries cleaned per read at most, so one read never turns into a long burst of deletes. */
const MAX_CLEANUP_PER_READ = 100;

const isPast = (iso: string, now: number): boolean => Date.parse(iso) <= now;

export const writeContext = (deps: DocsDeps, caller: Caller): WriteContext => ({ caller, at: isoAt(deps.now()) });

/** The repo of a trashable target (the event is never deleted). */
function repoOf(deps: DocsDeps, target: MutationTarget): DocRepo<Doc> {
  return target === 'event' ? refuse('invalid', 'event-not-deletable') : deps.docs[target];
}

/** The trash entry of a doc just deleted. */
export function trashEntry(
  deps: DocsDeps,
  target: MutationTarget,
  tombstone: AnyDoc,
  context: WriteContext,
  unlinkedIds: Id[] = []
): StoredTrash {
  return {
    undoId: deps.newId(),
    target,
    docId: tombstone.id,
    label: TARGETS[target].label(fieldsOf(tombstone)),
    deletedAt: context.at,
    deletedBy: context.caller.name,
    expiresAt: isoAt(Date.parse(context.at) + TRASH_DAYS * DAY_MS),
    doc: tombstone,
    unlinkedIds,
  };
}

const rowsById = <T extends Doc>(rows: readonly StoredDoc<T>[]) => new Map(rows.map(row => [row.doc.id, row]));

/** Deleting a guest clears every partner or parent link pointing at it, in the same write. */
async function unlinkChanges(deps: DocsDeps, guestId: Id): Promise<{ changes: Change[]; unlinkedIds: Id[] }> {
  const all = await deps.docs.guest.listAll();
  const rows = rowsById(all);
  const unlinked = unlinkGuest(
    guestId,
    all.map(row => row.doc)
  );
  return {
    changes: unlinked.map(next => ({ old: rows.get(next.id) ?? null, next })),
    unlinkedIds: unlinked.filter(guest => rows.get(guest.id)?.doc.parentIds?.includes(guestId)).map(g => g.id),
  };
}

/**
 * Deleting a family box removes its lines from the other boxes, in the same write. The tombstone keeps its own lines
 * (a restore draws them again); guests keep pointing at it, and a box that is gone counts as none.
 */
async function ungroupChanges(deps: DocsDeps, groupId: Id): Promise<{ changes: Change[]; unlinkedIds: Id[] }> {
  const all = await deps.docs.group.listAll();
  const rows = rowsById(all);
  const unlinked = unlinkGroup(
    groupId,
    all.map(row => row.doc)
  );
  return { changes: unlinked.map(next => ({ old: rows.get(next.id) ?? null, next })), unlinkedIds: [] };
}

const NO_LINKS = { changes: [], unlinkedIds: [] };

/** What else a delete writes: the links to a guest or the lines to a family box. */
function linkChanges(deps: DocsDeps, target: MutationTarget, docId: Id) {
  if (target === 'guest') {
    return unlinkChanges(deps, docId);
  }
  return target === 'group' ? ungroupChanges(deps, docId) : Promise.resolve(NO_LINKS);
}

/** The `delete` op: tombstone + trash entry; for a guest or a family box, the links to it are cleared too. */
export async function deleteDoc(deps: DocsDeps, op: MutationOp, caller: Caller): Promise<MutationResult> {
  const repo = repoOf(deps, op.target);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const row = (await repo.get(op.docId)) ?? refuse('not-found', 'doc-not-found');
    if (row.appliedOps.includes(op.opId) || isDeleted(row.doc)) {
      return { opId: op.opId, status: 'applied', doc: row.doc };
    }
    const context = writeContext(deps, caller);
    const tombstone = { ...row.doc, deletedAt: context.at } as AnyDoc;
    const links = await linkChanges(deps, op.target, op.docId);
    const written = [{ old: row, next: tombstone }, ...links.changes].map((change, index) =>
      writtenRow(op.target, change, context, index === 0 ? op.opId : undefined)
    );
    if (await repo.write(written)) {
      const stored = (written[0]?.doc ?? tombstone) as AnyDoc;
      const entry = trashEntry(deps, op.target, stored, context, links.unlinkedIds);
      await deps.trash.create([entry]);
      return { opId: op.opId, status: 'applied', doc: stored, undoId: entry.undoId };
    }
  }
  return refuse('conflict', 'doc-busy');
}

// ---------------------------------------------------------------------------------------------------------------
// Listing and cleanup
// ---------------------------------------------------------------------------------------------------------------

const itemOf = ({ undoId, target, docId, label, deletedAt, deletedBy, expiresAt }: StoredTrash): TrashItem => ({
  undoId,
  target,
  docId,
  label,
  deletedAt,
  deletedBy,
  expiresAt,
});

/** Removes an entry and its tombstone, unless the doc was restored (or deleted again) since. */
async function purge(deps: DocsDeps, entry: StoredTrash): Promise<void> {
  const repo = repoOf(deps, entry.target);
  const row = await repo.get(entry.docId);
  if (row && row.doc.deletedAt === entry.deletedAt) {
    await repo.delete(entry.docId);
  }
  await deps.trash.delete(entry.undoId);
}

/** What can still be restored, newest first; expired entries and their tombstones are deleted now. */
export async function listTrash(deps: DocsDeps): Promise<TrashItem[]> {
  const now = deps.now();
  const entries = await deps.trash.list();
  const expired = entries.filter(entry => isPast(entry.expiresAt, now)).slice(0, MAX_CLEANUP_PER_READ);
  for (const entry of expired) {
    await purge(deps, entry);
  }
  return entries
    .filter(entry => !isPast(entry.expiresAt, now))
    .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt) || a.undoId.localeCompare(b.undoId))
    .map(itemOf);
}

/**
 * Nothing in the trash can be restored any more. Tombstones younger than the trash window stay, so devices that
 * have not synced yet still learn of the delete; older ones (of any doc) are hard-deleted now.
 */
export async function emptyTrash(deps: DocsDeps): Promise<{ deleted: number }> {
  const now = deps.now();
  const entries = await deps.trash.list();
  for (const entry of entries) {
    await deps.trash.delete(entry.undoId);
  }
  for (const target of ['guest', 'budget', 'task', 'table', 'group'] as const) {
    const repo: DocRepo<Doc> = deps.docs[target];
    const old = (await repo.listAll()).filter(
      row => row.doc.deletedAt !== undefined && isPast(row.doc.deletedAt, now - TRASH_DAYS * DAY_MS)
    );
    for (const row of old) {
      await repo.delete(row.doc.id);
    }
  }
  return { deleted: entries.length };
}

// ---------------------------------------------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------------------------------------------

const withoutKey = <T extends Doc>(doc: T, key: string): T => {
  const copy = { ...fieldsOf(doc) };
  delete copy[key];
  return copy as unknown as T;
};

/** A restored guest keeps only links that are still valid; children it was a parent of get it back if they can. */
async function restoreGuest(deps: DocsDeps, row: StoredDoc | null, revived: Guest, unlinkedIds: Id[]) {
  const all = await deps.docs.guest.listAll();
  const rows = rowsById(all);
  const byId = new Map(
    all.filter(other => isActive(other.doc) && other.doc.id !== revived.id).map(r => [r.doc.id, r.doc])
  );
  let guest = revived;
  const others: Guest[] = [];
  const partner = guest.partnerId === undefined ? undefined : byId.get(guest.partnerId);
  const freePartner =
    partner && guest.ageGroup === 'adult' && partner.ageGroup === 'adult' && partner.partnerId === undefined;
  if (partner && freePartner) {
    others.push({ ...partner, partnerId: guest.id });
  } else if (guest.partnerId !== undefined && partner?.partnerId !== guest.id) {
    guest = withoutKey(guest, 'partnerId');
  }
  const parents = validParentIds(guest, byId);
  guest = parents.length > 0 ? { ...guest, parentIds: parents } : withoutKey(guest, 'parentIds');
  if (guest.ageGroup === 'adult') {
    const withGuest = new Map([...byId, [guest.id, guest]]);
    for (const childId of unlinkedIds) {
      const child = byId.get(childId);
      const parentIds = child?.parentIds ?? [];
      if (!child || parentIds.includes(guest.id) || parentIds.length >= MAX_PARENTS) {
        continue;
      }
      const relinked = { ...child, parentIds: [...parentIds, guest.id] };
      if (validParentIds(relinked, withGuest).includes(guest.id)) {
        others.push(relinked);
      }
    }
  }
  return [{ old: row, next: guest }, ...others.map(next => ({ old: rows.get(next.id) ?? null, next }))];
}

/** A restored chosen budget gives way to a choice made while it was in the trash. */
async function restoreBudget(deps: DocsDeps, row: StoredDoc | null, revived: Budget): Promise<Change[]> {
  const all = await deps.docs.budget.listAll();
  const taken = all.some(
    other =>
      other.doc.id !== revived.id &&
      isActive(other.doc) &&
      other.doc.status === 'chosen' &&
      other.doc.category === revived.category
  );
  return [{ old: row, next: revived.status === 'chosen' && taken ? { ...revived, status: 'received' } : revived }];
}

/** A restored family box draws its lines again to the boxes that still exist. */
async function restoreGroup(deps: DocsDeps, row: StoredDoc | null, revived: AffinityGroup): Promise<Change[]> {
  const all = await deps.docs.group.listAll();
  const rows = rowsById(all);
  const byId = groupsById(all.map(other => other.doc).filter(other => other.id !== revived.id));
  return relinkGroup(revived, byId).map(next => ({
    old: next.id === revived.id ? row : (rows.get(next.id) ?? null),
    next,
  }));
}

async function restoreChanges(deps: DocsDeps, entry: StoredTrash, row: StoredDoc | null): Promise<Change[]> {
  const revived = withoutKey(row?.doc ?? entry.doc, 'deletedAt');
  if (entry.target === 'guest') {
    return restoreGuest(deps, row, revived as Guest, entry.unlinkedIds);
  }
  if (entry.target === 'budget') {
    return restoreBudget(deps, row, revived as Budget);
  }
  if (entry.target === 'group') {
    return restoreGroup(deps, row, revived as AffinityGroup);
  }
  return [{ old: row, next: revived }];
}

export interface Restored {
  target: MutationTarget;
  doc: Doc;
}

/** Undo: the doc comes back with a new `updatedAt` (so every device syncs it) and the entry leaves the trash. */
export async function restoreFromTrash(deps: DocsDeps, undoId: string, caller: Caller): Promise<Restored> {
  const entry = await deps.trash.get(undoId);
  if (!entry || isPast(entry.expiresAt, deps.now())) {
    return refuse('not-found', 'trash-not-found');
  }
  const store = storeOf(deps, entry.target);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const row = await store.get(entry.docId);
    if (row && !isDeleted(row.doc)) {
      await deps.trash.delete(undoId);
      return { target: entry.target, doc: row.doc };
    }
    const context = writeContext(deps, caller);
    const written = (await restoreChanges(deps, entry, row)).map(change => writtenRow(entry.target, change, context));
    if (await store.write(written)) {
      await deps.trash.delete(undoId);
      return { target: entry.target, doc: written[0]?.doc ?? entry.doc };
    }
  }
  return refuse('conflict', 'doc-busy');
}
