/**
 * Affinity families (docs/SPEC.md section 17): the "Família" boxes of the Afinidade screen, who is in which box, the
 * lines between boxes (friends or acquaintances, always symmetric, like a couple) and how close two boxes are, which
 * is what the seating scores tables with (section 20).
 *
 * This file imports only shared code: it is compiled by both the API and the app (`@shared/groups`).
 */
import {
  accepted,
  byOrder,
  docId,
  families,
  invalidField,
  isActive,
  isPlainObject,
  isStaff,
  listOf,
  MAX_ORDER,
  numberIn,
  oneOf,
  optional,
  recordOf,
  rejected,
  requiredText,
  sanitizePatch,
} from './guests.js';
import { AFFINITY_KINDS } from './models.js';

import type { Issue } from './errors.js';
import type { FieldReader, FieldReaders, PatchResult } from './guests.js';
import type { AffinityGroup, AffinityKind, AffinityLink, BaseDoc, CanvasPosition, Guest, Id } from './models.js';

export const MAX_GROUP_NAME = 60;
/** Lines of one family: far more than a party has families. */
export const MAX_GROUP_LINKS = 300;
/** Canvas coordinates stay inside ±this (a box dragged far away is still found). */
export const MAX_CANVAS_COORDINATE = 100_000;

export type GroupsById = ReadonlyMap<Id, AffinityGroup>;

/** Active families by id (deleted ones are left out, so guests and lines pointing at them are ignored). */
export function groupsById(groups: readonly AffinityGroup[]): GroupsById {
  return new Map(groups.filter(isActive).map(group => [group.id, group]));
}

// ---------------------------------------------------------------------------------------------------------------
// Who is in which box
// ---------------------------------------------------------------------------------------------------------------

/** The family's box: the first member (adults first, by list order) pointing at an active box; null = none. */
export function unitGroupId(members: readonly Guest[], groups: GroupsById): Id | null {
  return members.find(member => member.groupId !== undefined && groups.has(member.groupId))?.groupId ?? null;
}

/**
 * Who shares a box: each family (`families()`: couple, children, adult children with their own family; adults first)
 * by list order, then each active crew member alone (the crew has no family links).
 */
export function familyUnits(guests: readonly Guest[]): Guest[][] {
  const crew = guests.filter(guest => isActive(guest) && isStaff(guest)).sort(byOrder);
  return [...families(guests).map(family => [...family.adults, ...family.children]), ...crew.map(member => [member])];
}

/**
 * The box of every active guest: the whole family unit shares the box of its first member that has one, so a child
 * added later is already inside. Guests without a box are left out.
 */
export function boxOfGuests(guests: readonly Guest[], groups: GroupsById): Map<Id, Id> {
  const boxOf = new Map<Id, Id>();
  for (const members of familyUnits(guests)) {
    const groupId = unitGroupId(members, groups);
    if (groupId !== null) {
      members.forEach(member => boxOf.set(member.id, groupId));
    }
  }
  return boxOf;
}

/** The family unit of a guest (everyone who shares their box), the guest alone for the crew. */
export function familyOf(guestId: Id, guests: readonly Guest[]): Guest[] {
  return familyUnits(guests).find(members => members.some(member => member.id === guestId)) ?? [];
}

/** Boxes with a host in them (`host: true`): close to every other box without any line. */
export function hostBoxIds(guests: readonly Guest[], boxOf: ReadonlyMap<Id, Id>): Set<Id> {
  return new Set(guests.filter(guest => isActive(guest) && guest.host === true).flatMap(g => boxOf.get(g.id) ?? []));
}

// ---------------------------------------------------------------------------------------------------------------
// How close two boxes are
// ---------------------------------------------------------------------------------------------------------------

/** From closest to none: the same box, a family line, a friends line, an acquaintances line, nothing. */
export type Closeness = 'same' | AffinityKind | 'none';

/** Higher = closer; the seating compares tables by these, strongest first. */
export const CLOSENESS_RANK: Record<Closeness, number> = { same: 4, family: 3, friends: 2, acquaintances: 1, none: 0 };

export interface AffinityGraph {
  /** How close two boxes are; a missing box (null) is close to nobody. */
  closeness(a: Id | null, b: Id | null): Closeness;
}

const pairKey = (a: Id, b: Id): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

const closer = (a: Closeness, b: Closeness): Closeness => (CLOSENESS_RANK[a] >= CLOSENESS_RANK[b] ? a : b);

/**
 * The lines between active boxes, read from both sides (the stronger kind wins on bad data), plus the hosts' boxes
 * as friends of everyone.
 */
export function affinityGraph(groups: GroupsById, hostBoxes: ReadonlySet<Id> = new Set()): AffinityGraph {
  const lines = new Map<string, Closeness>();
  for (const group of groups.values()) {
    for (const link of group.links) {
      if (link.groupId !== group.id && groups.has(link.groupId)) {
        const key = pairKey(group.id, link.groupId);
        lines.set(key, closer(lines.get(key) ?? 'none', link.kind));
      }
    }
  }
  return {
    closeness: (a, b) => {
      if (a === null || b === null || !groups.has(a) || !groups.has(b)) {
        return 'none';
      }
      if (a === b) {
        return 'same';
      }
      const drawn = lines.get(pairKey(a, b)) ?? 'none';
      return hostBoxes.has(a) || hostBoxes.has(b) ? closer(drawn, 'friends') : drawn;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Lines (symmetric)
// ---------------------------------------------------------------------------------------------------------------

/** Docs to write, or why the change is refused. */
export interface GroupChange {
  docs: AffinityGroup[];
  issues: Issue[];
}

/** A line to set (`kind`) or to remove (null). */
export interface LinkChange {
  groupId: Id;
  kind: AffinityKind | null;
}

const kindTo = (group: AffinityGroup, otherId: Id): AffinityKind | null =>
  group.links.find(link => link.groupId === otherId)?.kind ?? null;

/** The links of `group` with the line to `otherId` set to `kind` (or removed), in a stable order. */
function withLine(group: AffinityGroup, otherId: Id, kind: AffinityKind | null): AffinityGroup {
  const others = group.links.filter(link => link.groupId !== otherId);
  const links = kind === null ? others : [...others, { groupId: otherId, kind }];
  return { ...group, links };
}

/**
 * Draws, changes or removes the line between two boxes on both sides, with the same kind. Answers both docs, or
 * none when they already say so.
 */
export function linkGroups(groupId: Id, change: LinkChange, byId: GroupsById): GroupChange {
  const group = byId.get(groupId);
  const other = byId.get(change.groupId);
  if (!group || !other || group.id === other.id) {
    return { docs: [], issues: [{ code: 'group-link-invalid' }] };
  }
  if (kindTo(group, other.id) === change.kind && kindTo(other, group.id) === change.kind) {
    return { docs: [], issues: [] };
  }
  return { docs: [withLine(group, other.id, change.kind), withLine(other, group.id, change.kind)], issues: [] };
}

/** Before deleting a box: every other box with a line to it, with the line removed. */
export function unlinkGroup(groupId: Id, groups: readonly AffinityGroup[]): AffinityGroup[] {
  return groups
    .filter(group => group.id !== groupId && isActive(group) && kindTo(group, groupId) !== null)
    .map(group => withLine(group, groupId, null));
}

/**
 * A box coming back from the trash: it keeps the lines to boxes that still exist, and each of them gets the line
 * back with the same kind. Answers the box first, then the boxes that change.
 */
export function relinkGroup(revived: AffinityGroup, byId: GroupsById): AffinityGroup[] {
  const links = revived.links.filter(link => link.groupId !== revived.id && byId.has(link.groupId));
  const others = links.flatMap(link => {
    const other = byId.get(link.groupId);
    return other && kindTo(other, revived.id) !== link.kind ? [withLine(other, revived.id, link.kind)] : [];
  });
  return [{ ...revived, links }, ...others];
}

// ---------------------------------------------------------------------------------------------------------------
// Readers and patch
// ---------------------------------------------------------------------------------------------------------------

const coordinate = numberIn(-MAX_CANVAS_COORDINATE, MAX_CANVAS_COORDINATE);

export const positionReader: FieldReader<CanvasPosition> = recordOf<CanvasPosition>({ x: coordinate, y: coordinate });

const linkReader: FieldReader<AffinityLink> = recordOf<AffinityLink>({ groupId: docId, kind: oneOf(AFFINITY_KINDS) });

/** Lines of a box (import): at most one per other box. */
export const linksReader: FieldReader<AffinityLink[]> = (value, field) => {
  const read = listOf(linkReader, MAX_GROUP_LINKS)(value, field);
  if (!read.ok) {
    return read;
  }
  const ids = read.value.map(link => link.groupId);
  return new Set(ids).size === ids.length ? read : rejected([{ code: 'field-repeated', params: { field } }]);
};

/** The patch field that draws or removes one line (it is not stored as sent: both boxes change). */
export const LINK_FIELD = 'link';

/** The `link` field of a box patch: `{ groupId, kind }`, kind null removes the line. */
export const linkChangeReader: FieldReader<LinkChange> = (value, field) => {
  if (!isPlainObject(value) || !docId(value['groupId'], `${field}.groupId`).ok) {
    return invalidField(field);
  }
  const kind = value['kind'];
  if (kind !== null && !AFFINITY_KINDS.includes(kind as AffinityKind)) {
    return invalidField(`${field}.kind`);
  }
  return accepted({ groupId: value['groupId'] as Id, kind: kind as AffinityKind | null });
};

/** Fields a client may write. `links` is left out: lines change only through `linkGroups` (both sides at once). */
export type GroupPatch = Pick<AffinityGroup, 'name' | 'order' | 'position'>;

export const GROUP_PATCH_READERS: FieldReaders<GroupPatch> = {
  name: requiredText(MAX_GROUP_NAME),
  order: numberIn(0, MAX_ORDER),
  position: optional(positionReader),
};

/** Whitelist, types and lengths of a box patch. */
export function sanitizeGroupPatch(input: unknown): PatchResult<GroupPatch> {
  return sanitizePatch(input, GROUP_PATCH_READERS);
}

export type GroupFields = Omit<AffinityGroup, keyof BaseDoc>;

/** Boxes in their list order (active only). */
export const activeGroups = (groups: readonly AffinityGroup[]): AffinityGroup[] =>
  groups.filter(isActive).sort(byOrder);
