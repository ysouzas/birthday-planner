/**
 * Changes that reach other docs: couples (`setPartner` / `clearPartner`, both sides written together), the one
 * chosen budget per category (`chooseBudget` demotes the previous), and the parent links checked on the merged guest.
 */
import { budgetConsistencyIssues, chooseBudget } from '../../shared/budgets.js';
import { clearPartner, guestLinkIssues, isActive, setPartner } from '../../shared/guests.js';
import { isDocId } from '../../shared/models.js';
import { refuse } from '../errors.js';

import type { Issue } from '../../shared/errors.js';
import type { Budget, Guest, Id } from '../../shared/models.js';
import type { MutationTarget } from '../../shared/sync.js';
import type { Fields } from './fields.js';
import type { Doc, DocRepo, DocsDeps, StoredDoc } from './ports.js';
import type { Change } from './rows.js';

/** Fields that do not merge like the others: they go through the shared couple and choose rules. */
export interface Specials {
  /** A guest's couple: pair with `id`, or unpair (null). */
  partner?: { id: Id | null };
  /** Make this budget the chosen one of its category. */
  choose: boolean;
}

const NO_SPECIALS: Specials = { choose: false };

/** Guest fields that can break a parent link or a couple when they change. */
const GUEST_LINK_FIELDS = ['ageGroup', 'parentIds'];

const stop = (issues: readonly Issue[]): void => {
  const [first] = issues;
  if (first) {
    refuse('invalid', first.code, first.params);
  }
};

/** Takes `partnerId` (guests) and `status: 'chosen'` (budgets) out of a raw patch. */
export function splitSpecials(target: MutationTarget, fields: Fields): { fields: Fields; specials: Specials } {
  if (target === 'guest' && Object.hasOwn(fields, 'partnerId')) {
    const { partnerId, ...rest } = fields;
    if (partnerId !== null && partnerId !== undefined && !isDocId(partnerId)) {
      refuse('invalid', 'field-invalid', { field: 'partnerId' });
    }
    return { fields: rest, specials: { choose: false, partner: { id: isDocId(partnerId) ? partnerId : null } } };
  }
  if (target === 'budget' && fields['status'] === 'chosen') {
    const { status: _status, ...rest } = fields;
    return { fields: rest, specials: { choose: true } };
  }
  return { fields, specials: NO_SPECIALS };
}

/** The patch as the conflict check sees it: the special fields count like any other. */
export function checkedFields(patch: Fields, specials: Specials): Fields {
  return {
    ...patch,
    ...(specials.partner && { partnerId: specials.partner.id ?? undefined }),
    ...(specials.choose && { status: 'chosen' }),
  };
}

/** Rows by id, as a Map so any id is just a key. */
const rowsById = <T extends Doc>(rows: readonly StoredDoc<T>[]) => new Map(rows.map(row => [row.doc.id, row]));

const activeById = <T extends Doc>(rows: readonly StoredDoc<T>[]) =>
  new Map(rows.filter(row => isActive(row.doc)).map(row => [row.doc.id, row.doc]));

/** Links of a guest as it will be saved: parents (shared rule), and no couple or children unless an adult. */
function linkIssues(guest: Guest, byId: ReadonlyMap<Id, Guest>): Issue[] {
  if (guest.ageGroup === 'adult') {
    return guestLinkIssues(guest, byId);
  }
  const issues = guestLinkIssues(guest, byId);
  if (guest.partnerId !== undefined) {
    issues.push({ code: 'guest-partner-invalid' });
  }
  if ([...byId.values()].some(other => other.parentIds?.includes(guest.id))) {
    issues.push({ code: 'guest-parent-invalid', params: { parentId: guest.id } });
  }
  return issues;
}

/** The guest (first) and every other guest its couple change touches; links checked on the result. */
async function planGuest(
  repo: DocRepo<Guest>,
  row: StoredDoc | null,
  merged: Guest,
  specials: Specials,
  changedFields: readonly string[]
): Promise<Change[]> {
  if (!specials.partner && !changedFields.some(field => GUEST_LINK_FIELDS.includes(field))) {
    return [{ old: row, next: merged }];
  }
  const all = await repo.listAll();
  const rows = rowsById(all);
  const byId = activeById(all);
  byId.set(merged.id, merged);
  let docs: Guest[] = [merged];
  if (specials.partner) {
    const partnerId = specials.partner.id;
    const change =
      partnerId === null ? { docs: clearPartner(merged.id, byId), issues: [] } : setPartner(merged.id, partnerId, byId);
    stop(change.issues);
    docs = change.docs.length > 0 ? change.docs : docs;
    docs.forEach(doc => byId.set(doc.id, doc));
  }
  stop(linkIssues(byId.get(merged.id) ?? merged, byId));
  return docs.map(next => ({ old: next.id === merged.id ? row : (rows.get(next.id) ?? null), next }));
}

/** The budget (first) and, when it becomes or stays chosen in a new category, the demoted previous choice. */
async function planBudget(
  repo: DocRepo<Budget>,
  row: StoredDoc | null,
  merged: Budget,
  specials: Specials,
  changedFields: readonly string[]
): Promise<Change[]> {
  const movesChoice = merged.status === 'chosen' && (row === null || changedFields.includes('category'));
  if (!specials.choose && !movesChoice) {
    stop(budgetConsistencyIssues(merged));
    return [{ old: row, next: merged }];
  }
  const all = await repo.listAll();
  const rows = rowsById(all);
  // As if not chosen yet, so chooseBudget always answers the choice and the budgets it demotes.
  const candidates = [
    ...all.filter(other => other.doc.id !== merged.id).map(other => other.doc),
    { ...merged, status: 'received' as const },
  ];
  const docs = chooseBudget(candidates, merged.id);
  stop(budgetConsistencyIssues(docs[0] ?? merged));
  return docs.map(next => ({ old: next.id === merged.id ? row : (rows.get(next.id) ?? null), next }));
}

/**
 * Every doc a change writes, the target's own doc first. `row` is null for a new doc; `changedFields` are the
 * fields the client sent.
 */
export async function planChanges(
  deps: DocsDeps,
  target: MutationTarget,
  row: StoredDoc | null,
  merged: Doc,
  specials: Specials,
  changedFields: readonly string[]
): Promise<Change[]> {
  if (target === 'guest') {
    return planGuest(deps.docs.guest, row, merged as Guest, specials, changedFields);
  }
  if (target === 'budget') {
    return planBudget(deps.docs.budget, row, merged as Budget, specials, changedFields);
  }
  return [{ old: row, next: merged }];
}
