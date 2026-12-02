/**
 * Changes that reach other docs: couples (`setPartner` / `clearPartner`, both sides written together), the one
 * chosen budget per category (`chooseBudget` demotes the previous), the lines between family boxes (`linkGroups`,
 * both sides written together), and the links of the merged guest (parents, its family box).
 */
import { budgetConsistencyIssues, chooseBudget } from '../../shared/budgets.js';
import { groupsById, LINK_FIELD, linkChangeReader, linkGroups } from '../../shared/groups.js';
import { clearPartner, guestLinkIssues, isActive, setPartner } from '../../shared/guests.js';
import { isDocId } from '../../shared/models.js';
import { refuse } from '../errors.js';

import type { Issue } from '../../shared/errors.js';
import type { LinkChange } from '../../shared/groups.js';
import type { AffinityGroup, Budget, Guest, Id } from '../../shared/models.js';
import type { MutationTarget } from '../../shared/sync.js';
import type { Fields } from './fields.js';
import type { Doc, DocRepo, DocsDeps, StoredDoc } from './ports.js';
import type { Change } from './rows.js';

/** Fields that do not merge like the others: they go through the shared couple, choose and line rules. */
export interface Specials {
  /** A guest's couple: pair with `id`, or unpair (null). */
  partner?: { id: Id | null };
  /** Make this budget the chosen one of its category. */
  choose: boolean;
  /** A family box's line to another box: draw it with a kind, or remove it (null). */
  link?: LinkChange;
}

const NO_SPECIALS: Specials = { choose: false };

/** Guest fields that can break a parent link, a couple or the family box when they change. */
const GUEST_LINK_FIELDS = ['ageGroup', 'parentIds', 'groupId'];

const stop = (issues: readonly Issue[]): void => {
  const [first] = issues;
  if (first) {
    refuse('invalid', first.code, first.params);
  }
};

/** Takes `partnerId` (guests), `status: 'chosen'` (budgets) and `link` (family boxes) out of a raw patch. */
export function splitSpecials(target: MutationTarget, fields: Fields): { fields: Fields; specials: Specials } {
  if (target === 'group' && Object.hasOwn(fields, LINK_FIELD)) {
    const { [LINK_FIELD]: link, ...rest } = fields;
    const read = linkChangeReader(link, LINK_FIELD);
    if (!read.ok) {
      stop(read.issues);
      return { fields: rest, specials: NO_SPECIALS };
    }
    return { fields: rest, specials: { choose: false, link: read.value } };
  }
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

/**
 * The patch as the conflict check sees it: the couple and the choice count like any other field. A line never
 * conflicts: drawing or removing it is the same whoever does it last, and the box's other fields still merge.
 */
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

/** A family box the guest is put in must exist (a deleted one counts as gone). */
async function groupIssues(deps: DocsDeps, guest: Guest, changedFields: readonly string[]): Promise<Issue[]> {
  if (guest.groupId === undefined || !changedFields.includes('groupId')) {
    return [];
  }
  const row = await deps.docs.group.get(guest.groupId);
  return row && isActive(row.doc) ? [] : [{ code: 'guest-group-invalid', params: { groupId: guest.groupId } }];
}

/** The guest (first) and every other guest its couple change touches; links checked on the result. */
async function planGuest(
  deps: DocsDeps,
  row: StoredDoc | null,
  merged: Guest,
  specials: Specials,
  changedFields: readonly string[]
): Promise<Change[]> {
  if (!specials.partner && !changedFields.some(field => GUEST_LINK_FIELDS.includes(field))) {
    return [{ old: row, next: merged }];
  }
  stop(await groupIssues(deps, merged, changedFields));
  const all = await deps.docs.guest.listAll();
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

/** The box (first) and, when a line is drawn or removed, the other box with the same line. */
async function planGroup(
  repo: DocRepo<AffinityGroup>,
  row: StoredDoc | null,
  merged: AffinityGroup,
  specials: Specials
): Promise<Change[]> {
  if (!specials.link) {
    return [{ old: row, next: merged }];
  }
  const all = await repo.listAll();
  const rows = rowsById(all);
  const byId = new Map(groupsById(all.map(stored => stored.doc)));
  byId.set(merged.id, merged);
  const change = linkGroups(merged.id, specials.link, byId);
  stop(change.issues);
  const docs = change.docs.length > 0 ? change.docs : [merged];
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
    return planGuest(deps, row, merged as Guest, specials, changedFields);
  }
  if (target === 'budget') {
    return planBudget(deps.docs.budget, row, merged as Budget, specials, changedFields);
  }
  if (target === 'group') {
    return planGroup(deps.docs.group, row, merged as AffinityGroup, specials);
  }
  return [{ old: row, next: merged }];
}
