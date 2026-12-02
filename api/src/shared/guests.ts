/**
 * Guest rules (docs/SPEC.md section 7.1): the effective RSVP of children through their parents, headcounts,
 * families, couples and the guest patch whitelist.
 *
 * It also holds the field readers every sanitizer uses (budgets, tasks, tables, import), because it is the base
 * module of the shared rules.
 *
 * This file imports only shared code: it is compiled by both the API and the app (`@shared/guests`).
 */
import type { Issue } from './errors.js';
import { AGE_GROUPS, isDocId, RSVPS } from './models.js';
import type { AgeGroup, Guest, HeadcountBasis, Id, IsoDate, IsoDateTime, Rsvp } from './models.js';

// ===============================================================================================================
// Field readers (shared by every sanitizer)
// ===============================================================================================================

export type Read<V> = { ok: true; value: V } | { ok: false; issues: Issue[] };
/** Takes the raw value (undefined when the key is missing) and the field path used in messages. */
export type FieldReader<V> = (value: unknown, field: string) => Read<V>;
/** One reader per field of T. Keys not named here are dropped (whitelist). */
export type FieldReaders<T> = { [K in keyof T]-?: FieldReader<T[K]> };

/** What a patch sanitizer answers: the clean patch (only fields sent) and the issues; apply it only when empty. */
export interface PatchResult<T> {
  patch: Partial<T>;
  issues: Issue[];
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
const MAX_ISO_DATE_TIME_LENGTH = 40;
const CENTS = 100;
const SIGNIFICANT_DIGITS = 15;

export const accepted = <V>(value: V): Read<V> => ({ ok: true, value });
export const rejected = (issues: Issue[]): Read<never> => ({ ok: false, issues });
export const invalidField = (field: string): Read<never> => rejected([{ code: 'field-invalid', params: { field } }]);

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Money to cents, without the float noise of `x * 100` (1.005 → 1.01). */
export function roundMoney(amount: number): number {
  return Math.round(Number((amount * CENTS).toPrecision(SIGNIFICANT_DIGITS))) / CENTS;
}

/** A real calendar day written yyyy-MM-dd. */
export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string' || !ISO_DATE_PATTERN.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

/** A non-empty string (trimmed) of at most `max` characters. */
export const requiredText =
  (max: number): FieldReader<string> =>
  (value, field) =>
    typeof value === 'string' && value.trim().length > 0 ? limitLength(value.trim(), field, max) : invalidField(field);

/** A string that may be empty (trimmed), at most `max` characters. */
export const freeText =
  (max: number): FieldReader<string> =>
  (value, field) =>
    typeof value === 'string' ? limitLength(value.trim(), field, max) : invalidField(field);

/** Like freeText, but missing, null or blank clears the field. */
export const optionalText =
  (max: number): FieldReader<string | undefined> =>
  (value, field) =>
    value === undefined || value === null || (typeof value === 'string' && value.trim() === '')
      ? accepted(undefined)
      : freeText(max)(value, field);

function limitLength(value: string, field: string, max: number): Read<string> {
  return value.length > max ? rejected([{ code: 'field-too-long', params: { field, max } }]) : accepted(value);
}

export const oneOf =
  <V extends string>(values: readonly V[]): FieldReader<V> =>
  (value, field) =>
    values.includes(value as V) ? accepted(value as V) : invalidField(field);

export const flag: FieldReader<boolean> = (value, field) =>
  typeof value === 'boolean' ? accepted(value) : invalidField(field);

export const numberIn =
  (min: number, max: number): FieldReader<number> =>
  (value, field) =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
      ? accepted(value)
      : invalidField(field);

export const integerIn =
  (min: number, max: number): FieldReader<number> =>
  (value, field) =>
    Number.isInteger(value) ? numberIn(min, max)(value, field) : invalidField(field);

/** A non-negative amount up to `max`, rounded to cents. */
export const money =
  (max: number): FieldReader<number> =>
  (value, field) => {
    const read = numberIn(0, max)(value, field);
    return read.ok ? accepted(roundMoney(read.value)) : read;
  };

export const docId: FieldReader<Id> = (value, field) => (isDocId(value) ? accepted(value) : invalidField(field));

export const isoDate: FieldReader<IsoDate> = (value, field) =>
  isIsoDate(value) ? accepted(value) : invalidField(field);

export const isoDateTime: FieldReader<IsoDateTime> = (value, field) =>
  typeof value === 'string' &&
  value.length <= MAX_ISO_DATE_TIME_LENGTH &&
  ISO_DATE_TIME_PATTERN.test(value) &&
  !Number.isNaN(Date.parse(value))
    ? accepted(value)
    : invalidField(field);

/** null stays null (an explicit "none"); anything else goes through `reader`. */
export const nullable =
  <V>(reader: FieldReader<V>): FieldReader<V | null> =>
  (value, field) =>
    value === null ? accepted(null) : reader(value, field);

/** Missing or null clears the field (undefined); anything else goes through `reader`. */
export const optional =
  <V>(reader: FieldReader<V>): FieldReader<V | undefined> =>
  (value, field) =>
    value === undefined || value === null ? accepted(undefined) : reader(value, field);

/** A missing key takes `fallback`; a present value (null included) goes through `reader`. */
export const withDefault =
  <V>(reader: FieldReader<V>, fallback: V): FieldReader<V> =>
  (value, field) =>
    value === undefined ? accepted(fallback) : reader(value, field);

/** An array of at most `max` items, each read by `reader` (`field[i]` in messages). */
export const listOf =
  <V>(reader: FieldReader<V>, max: number): FieldReader<V[]> =>
  (value, field) => {
    if (!Array.isArray(value)) {
      return invalidField(field);
    }
    if (value.length > max) {
      return rejected([{ code: 'field-too-many', params: { field, max } }]);
    }
    return collect(value.map((item: unknown, index) => reader(item, `${field}[${index}]`)));
  };

/** listOf of strings or numbers that may not repeat. */
export const distinctListOf =
  <V extends string | number>(reader: FieldReader<V>, max: number): FieldReader<V[]> =>
  (value, field) => {
    const read = listOf(reader, max)(value, field);
    return read.ok && new Set(read.value).size !== read.value.length
      ? rejected([{ code: 'field-repeated', params: { field } }])
      : read;
  };

/** The same readers, where a missing key takes the value in `defaults` (fields without one are unchanged). */
export function withDefaults<T>(readers: FieldReaders<T>, defaults: Partial<T>): FieldReaders<T> {
  const fallbacks: Partial<Record<string, unknown>> = defaults;
  return Object.fromEntries(
    Object.entries<FieldReader<unknown>>(readers).map(([key, reader]) => [
      key,
      Object.hasOwn(fallbacks, key) ? withDefault(reader, fallbacks[key]) : reader,
    ])
  ) as FieldReaders<T>;
}

/** A nested object read field by field (`field.key` in messages); unknown keys are dropped. */
export const recordOf =
  <T>(readers: FieldReaders<T>): FieldReader<T> =>
  (value, field) =>
    isPlainObject(value) ? readRecord(value, readers, `${field}.`) : invalidField(field);

function collect<V>(reads: Read<V>[]): Read<V[]> {
  const values: V[] = [];
  const issues: Issue[] = [];
  for (const read of reads) {
    if (read.ok) {
      values.push(read.value);
    } else {
      issues.push(...read.issues);
    }
  }
  return issues.length > 0 ? rejected(issues) : accepted(values);
}

/**
 * Reads every field of `readers` from `input` (a missing key reaches its reader as undefined); fields that read as
 * undefined are left out. `prefix` goes before each field name in messages.
 */
export function readRecord<T>(input: Record<string, unknown>, readers: FieldReaders<T>, prefix = ''): Read<T> {
  const issues: Issue[] = [];
  const entries: [string, unknown][] = [];
  for (const key of Object.keys(readers) as (keyof T & string)[]) {
    const read = readers[key](Object.hasOwn(input, key) ? input[key] : undefined, `${prefix}${key}`);
    if (!read.ok) {
      issues.push(...read.issues);
    } else if (read.value !== undefined) {
      entries.push([key, read.value]);
    }
  }
  return issues.length > 0 ? rejected(issues) : accepted(Object.fromEntries(entries) as T);
}

/**
 * Reads only the fields present in `input` (a patch). A field cleared with null comes back as undefined under its
 * key, so a merge `{ ...doc, ...patch }` removes it.
 */
export function sanitizePatch<T>(input: unknown, readers: FieldReaders<T>): PatchResult<T> {
  if (!isPlainObject(input)) {
    return { patch: {}, issues: [{ code: 'body-not-object' }] };
  }
  const issues: Issue[] = [];
  const entries: [string, unknown][] = [];
  for (const key of Object.keys(readers) as (keyof T & string)[]) {
    if (!Object.hasOwn(input, key)) {
      continue;
    }
    const read = readers[key](input[key], key);
    if (read.ok) {
      entries.push([key, read.value]);
    } else {
      issues.push(...read.issues);
    }
  }
  return { patch: Object.fromEntries(entries) as Partial<T>, issues };
}

/** Issues for the fields a new document needs and the patch does not carry. */
export function missingFieldIssues<T>(patch: Partial<T>, required: readonly (keyof T & string)[]): Issue[] {
  return required
    .filter(field => patch[field] === undefined)
    .map((field): Issue => ({ code: 'field-invalid', params: { field } }));
}

// ===============================================================================================================
// Guests
// ===============================================================================================================

export const MAX_GUEST_NAME = 80;
export const MAX_PHONE = 30;
export const MAX_DIETARY = 200;
export const MAX_GUEST_NOTES = 1000;
export const MAX_PARENTS = 2;
export const MAX_AFFINITY_LEVEL = 20;
export const MAX_ORDER = 1_000_000;

export type GuestsById = ReadonlyMap<Id, Guest>;

/** Ages that follow their parents in the RSVP and the levels (an adult child answers for herself). */
export const CHILD_AGE_GROUPS: readonly AgeGroup[] = ['child', 'infant'];

export const isActive = (doc: { deletedAt?: string }): boolean => doc.deletedAt === undefined;
export const isChildAge = (guest: Pick<Guest, 'ageGroup'>): boolean => CHILD_AGE_GROUPS.includes(guest.ageGroup);
export const isStaff = (guest: Pick<Guest, 'ageGroup'>): boolean => guest.ageGroup === 'staff';
/** Everyone takes a seat, except a baby without their own chair (`needsSeat`, babies over 6 months). */
export const takesSeat = (guest: Pick<Guest, 'ageGroup' | 'needsSeat'>): boolean =>
  guest.ageGroup !== 'infant' || guest.needsSeat === true;
/** Everyone but the crew may have parents on the list: children, and adults who sit with their parents' family. */
export const canHaveParents = (guest: Pick<Guest, 'ageGroup'>): boolean => !isStaff(guest);

/** Deterministic list order: `order`, then id. */
export const byOrder = (a: { order: number; id: Id }, b: { order: number; id: Id }): number =>
  a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Active guests by id (deleted ones are left out, so links to them are ignored). */
export function guestsById(guests: readonly Guest[]): GuestsById {
  return new Map(guests.filter(isActive).map(guest => [guest.id, guest]));
}

function parentsOf(guest: Guest, byId: GuestsById): Guest[] {
  return (guest.parentIds ?? []).flatMap(id => byId.get(id) ?? []);
}

/** Whether `parent` is listed as one of `child`'s parents. */
const isParentOf = (parent: Guest, child: Guest): boolean => (child.parentIds ?? []).includes(parent.id);

/**
 * The RSVP every count uses (spec 7.1). A child with linked parents follows them: all parents declined → declined;
 * child confirmed but no parent confirmed → pending; otherwise the child's own answer.
 */
export function effectiveRsvp(guest: Guest, byId: GuestsById): Rsvp {
  const parents = isChildAge(guest) ? parentsOf(guest, byId) : [];
  if (parents.length === 0) {
    return guest.rsvp;
  }
  if (parents.every(parent => parent.rsvp === 'declined')) {
    return 'declined';
  }
  if (guest.rsvp === 'confirmed' && !parents.some(parent => parent.rsvp === 'confirmed')) {
    return 'pending';
  }
  return guest.rsvp;
}

/** Whether an effective RSVP counts for the event's basis; declined never does. */
export function attends(rsvp: Rsvp, basis: HeadcountBasis): boolean {
  return rsvp === 'confirmed' || (rsvp === 'pending' && basis === 'confirmedAndPending');
}

/** Active guests (staff included) who count for `basis`, by list order. */
export function attendingGuests(guests: readonly Guest[], basis: HeadcountBasis): Guest[] {
  const byId = guestsById(guests);
  return [...byId.values()].filter(guest => attends(effectiveRsvp(guest, byId), basis)).sort(byOrder);
}

export interface Headcount {
  adults: number;
  /** `child` (kids menu). */
  payingChildren: number;
  infants: number;
  /** Vendor crew: priced apart, never in minimums, tiers or tables. */
  staff: number;
}

const HEADCOUNT_FIELD: Record<AgeGroup, keyof Headcount> = {
  adult: 'adults',
  child: 'payingChildren',
  infant: 'infants',
  staff: 'staff',
};

/** People who count for prices, by effective RSVP and basis. */
export function headcount(guests: readonly Guest[], basis: HeadcountBasis): Headcount {
  const count: Headcount = { adults: 0, payingChildren: 0, infants: 0, staff: 0 };
  for (const guest of attendingGuests(guests, basis)) {
    count[HEADCOUNT_FIELD[guest.ageGroup]] += 1;
  }
  return count;
}

/** Guests (staff left out) by effective RSVP, for the numbers on top of the list. */
export function countsByStatus(guests: readonly Guest[]): Record<Rsvp, number> {
  const byId = guestsById(guests);
  const counts: Record<Rsvp, number> = { pending: 0, confirmed: 0, declined: 0 };
  for (const guest of byId.values()) {
    if (!isStaff(guest)) {
      counts[effectiveRsvp(guest, byId)] += 1;
    }
  }
  return counts;
}

/** The affinity a guest really has (spec 17), as screens and filters use it. */
export interface Affinity {
  /** A host, or a child of a host: close to every level (never "Sem nível"). */
  everyone: boolean;
  /** Levels ascending, no repeats. */
  levels: number[];
}

/**
 * The affinity of a guest: a child or infant with parents on the list follows them (the union of their levels, or
 * everyone when a parent is a host); anyone else has their own levels, or everyone when a host.
 */
export function effectiveLevels(guest: Guest, byId: GuestsById): Affinity {
  const parents = isChildAge(guest) ? parentsOf(guest, byId) : [];
  const sources = parents.length > 0 ? parents : [guest];
  const levels = new Set(sources.flatMap(source => source.affinityLevels));
  return {
    everyone: sources.some(source => source.host === true),
    levels: [...levels].sort((a, b) => a - b),
  };
}

/** How many levels are offered before anyone uses them (levels are numbers only, spec 17). */
export const MIN_LEVEL_OPTIONS = 4;

/** Every level an active guest uses, ascending. */
export function levelsInUse(guests: readonly Guest[]): number[] {
  return [...new Set(guests.filter(isActive).flatMap(guest => guest.affinityLevels))].sort((a, b) => a - b);
}

/** The levels a guest can pick: 1..max(4, highest in use + 1), so a new level is created just by using it. */
export function levelOptions(guests: readonly Guest[]): number[] {
  const highest = Math.max(0, ...levelsInUse(guests));
  const count = Math.min(MAX_AFFINITY_LEVEL, Math.max(MIN_LEVEL_OPTIONS, highest + 1));
  return Array.from({ length: count }, (_level, index) => index + 1);
}

export interface Family {
  /** One adult, or a couple (the one first on the list first). */
  adults: Guest[];
  /**
   * Everyone who hangs under them, depth first by list order: children and infants, and adult children with their
   * partner and their own children.
   */
  children: Guest[];
}

/** Who moves into a family together: an adult with their partner, or one child. */
type Unit = readonly Guest[];

const firstOrder = (family: Family): number => Math.min(...[...family.adults, ...family.children].map(g => g.order));

/** The partner, when both sides point at each other and both are on the given list. */
function partnerIn(guest: Guest, present: GuestsById): Guest | undefined {
  const partner = guest.partnerId === undefined ? undefined : present.get(guest.partnerId);
  return partner?.partnerId === guest.id ? partner : undefined;
}

/** Each adult with their partner (both adults on the list), and each child alone, by list order. */
function unitsOf(members: readonly Guest[], present: GuestsById): Map<Id, Unit> {
  const unitOf = new Map<Id, Unit>();
  for (const guest of members) {
    if (unitOf.has(guest.id)) {
      continue;
    }
    const partner = guest.ageGroup === 'adult' ? partnerIn(guest, present) : undefined;
    const unit = partner?.ageGroup === 'adult' ? [guest, partner] : [guest];
    unit.forEach(member => unitOf.set(member.id, unit));
  }
  return unitOf;
}

/**
 * The unit each unit joins: the one of its first parent on the list (by order) outside the unit. A unit on a loop of
 * parents (bad data) joins nobody, so it stays a family of its own; units below the loop still join their parent.
 */
function attachments(units: readonly Unit[], unitOf: ReadonlyMap<Id, Unit>, present: GuestsById): Map<Unit, Unit> {
  const parentUnit = (unit: Unit): Unit | undefined => {
    const [parent] = unit
      .flatMap(member => parentsOf(member, present))
      .filter(candidate => !unit.includes(candidate))
      .sort(byOrder);
    return parent ? unitOf.get(parent.id) : undefined;
  };
  // Walks up until the chain ends, comes back to the unit (a loop), or repeats elsewhere (a loop above it).
  const loops = (unit: Unit): boolean => {
    const seen = new Set<Unit>();
    for (let next = parentUnit(unit); next && !seen.has(next); next = parentUnit(next)) {
      if (next === unit) {
        return true;
      }
      seen.add(next);
    }
    return false;
  };
  const attached = new Map<Unit, Unit>();
  for (const unit of units) {
    const parent = parentUnit(unit);
    if (parent && !loops(unit)) {
      attached.set(unit, parent);
    }
  }
  return attached;
}

/**
 * Households of the given guests (deleted and staff left out). Each adult, alone or with their partner, joins the
 * family of their first parent on the list (by order) with their own children, so chains work (grandparents, adult
 * child, grandchild); with no parent on the list they head a family. A child with no parent on the list is a family
 * alone. Families come by the list order of their first member.
 */
export function families(guests: readonly Guest[]): Family[] {
  const members = guests.filter(guest => isActive(guest) && !isStaff(guest)).sort(byOrder);
  const present: GuestsById = new Map(members.map(guest => [guest.id, guest]));
  const unitOf = unitsOf(members, present);
  const units = [...new Set(unitOf.values())];
  const attached = attachments(units, unitOf, present);
  const below = new Map<Unit, Unit[]>();
  for (const [unit, parent] of attached) {
    below.set(parent, [...(below.get(parent) ?? []), unit]);
  }
  const descendants = (unit: Unit): Guest[] =>
    (below.get(unit) ?? []).flatMap(child => [...child, ...descendants(child)]);
  return units
    .filter(unit => !attached.has(unit))
    .map((root): Family =>
      root[0]?.ageGroup === 'adult'
        ? { adults: [...root], children: descendants(root) }
        : { adults: [], children: [...root, ...descendants(root)] }
    )
    .sort((a, b) => firstOrder(a) - firstOrder(b));
}

// ---------------------------------------------------------------------------------------------------------------
// Couples and links
// ---------------------------------------------------------------------------------------------------------------

/** Docs to write, or why the change is refused. */
export interface GuestChange {
  docs: Guest[];
  issues: Issue[];
}

const withoutPartner = ({ partnerId: _partnerId, ...guest }: Guest): Guest => guest;

/**
 * Pairs two adults. Each one's previous partner is unpaired first, so `partnerId` stays symmetric. Answers every doc
 * that changes (the pair and up to two former partners).
 */
export function setPartner(guestId: Id, partnerId: Id, byId: GuestsById): GuestChange {
  const guest = byId.get(guestId);
  const partner = byId.get(partnerId);
  if (!guest || !partner || guest.id === partner.id || guest.ageGroup !== 'adult' || partner.ageGroup !== 'adult') {
    return { docs: [], issues: [{ code: 'guest-partner-invalid' }] };
  }
  if (isParentOf(guest, partner) || isParentOf(partner, guest)) {
    return { docs: [], issues: [{ code: 'guest-parent-partner' }] };
  }
  if (guest.partnerId === partner.id && partner.partnerId === guest.id) {
    return { docs: [], issues: [] };
  }
  const formerPartners = [guest.partnerId, partner.partnerId]
    .filter((id): id is Id => id !== undefined && id !== guest.id && id !== partner.id)
    .flatMap(id => byId.get(id) ?? [])
    .map(withoutPartner);
  return {
    docs: [{ ...guest, partnerId: partner.id }, { ...partner, partnerId: guest.id }, ...formerPartners],
    issues: [],
  };
}

/** Unpairs a guest: the guest and their partner, when there is one. */
export function clearPartner(guestId: Id, byId: GuestsById): Guest[] {
  const guest = byId.get(guestId);
  if (guest?.partnerId === undefined) {
    return [];
  }
  const partner = byId.get(guest.partnerId);
  const partnerSide = partner?.partnerId === guest.id ? [withoutPartner(partner)] : [];
  return [withoutPartner(guest), ...partnerSide];
}

/** Before deleting a guest: every other guest whose partner or parent link points at it, with the link cleared. */
export function unlinkGuest(guestId: Id, guests: readonly Guest[]): Guest[] {
  return guests
    .filter(guest => guest.id !== guestId && isActive(guest))
    .filter(guest => guest.partnerId === guestId || (guest.parentIds ?? []).includes(guestId))
    .map(guest => {
      const unlinked = guest.partnerId === guestId ? withoutPartner(guest) : { ...guest };
      return guest.parentIds?.includes(guestId)
        ? { ...unlinked, parentIds: guest.parentIds.filter(id => id !== guestId) }
        : unlinked;
    });
}

// ---------------------------------------------------------------------------------------------------------------
// Patch
// ---------------------------------------------------------------------------------------------------------------

/** Fields a client may write. `partnerId` is left out: couples change only through setPartner / clearPartner. */
export type GuestPatch = Pick<
  Guest,
  | 'order'
  | 'name'
  | 'ageGroup'
  | 'rsvp'
  | 'parentIds'
  | 'affinityLevels'
  | 'groupId'
  | 'host'
  | 'needsSeat'
  | 'tableId'
  | 'tableLocked'
  | 'phone'
  | 'dietary'
  | 'notes'
>;

const levelListReader = distinctListOf(integerIn(1, MAX_AFFINITY_LEVEL), MAX_AFFINITY_LEVEL);

/** Whole levels from 1, no repeats, sorted ascending. */
export const affinityLevelsReader: FieldReader<number[]> = (value, field) => {
  const read = levelListReader(value, field);
  return read.ok ? accepted([...read.value].sort((a, b) => a - b)) : read;
};

export const GUEST_PATCH_READERS: FieldReaders<GuestPatch> = {
  order: numberIn(0, MAX_ORDER),
  name: requiredText(MAX_GUEST_NAME),
  ageGroup: oneOf(AGE_GROUPS),
  rsvp: oneOf(RSVPS),
  parentIds: optional(distinctListOf(docId, MAX_PARENTS)),
  affinityLevels: affinityLevelsReader,
  groupId: optional(docId),
  host: optional(flag),
  needsSeat: optional(flag),
  tableId: optional(docId),
  tableLocked: optional(flag),
  phone: optionalText(MAX_PHONE),
  dietary: optionalText(MAX_DIETARY),
  notes: optionalText(MAX_GUEST_NOTES),
};

export const NEW_GUEST_REQUIRED: readonly (keyof GuestPatch & string)[] = ['name', 'ageGroup', 'rsvp'];

/** Whitelist, types and lengths of a guest patch (links are checked on the merged doc with guestLinkIssues). */
export function sanitizeGuestPatch(input: unknown): PatchResult<GuestPatch> {
  return sanitizePatch(input, GUEST_PATCH_READERS);
}

/** Why one parent link is refused: the parent must be another active adult, not the partner, not the guest's child. */
function parentIssues(guest: Guest, parentId: Id, byId: GuestsById): Issue[] {
  const parent = byId.get(parentId);
  const params = { parentId };
  if (!parent || parent.id === guest.id || parent.ageGroup !== 'adult') {
    return [{ code: 'guest-parent-invalid', params }];
  }
  if (guest.partnerId === parent.id || parent.partnerId === guest.id) {
    return [{ code: 'guest-parent-partner', params }];
  }
  return isParentOf(guest, parent) ? [{ code: 'guest-parent-cycle', params }] : [];
}

/**
 * Parent links of a guest as it will be saved: anyone but the crew may have up to 2 parents, each another active
 * adult who is neither their partner nor their child.
 */
export function guestLinkIssues(guest: Guest, byId: GuestsById): Issue[] {
  const parentIds = guest.parentIds ?? [];
  if (parentIds.length === 0) {
    return [];
  }
  if (!canHaveParents(guest)) {
    return [{ code: 'guest-parents-staff' }];
  }
  if (parentIds.length > MAX_PARENTS) {
    return [{ code: 'field-too-many', params: { field: 'parentIds', max: MAX_PARENTS } }];
  }
  return parentIds.flatMap(id => parentIssues(guest, id, byId));
}

/** The parent links of a guest that are still valid (a restore or an import repair drops the others). */
export function validParentIds(guest: Guest, byId: GuestsById): Id[] {
  if (!canHaveParents(guest)) {
    return [];
  }
  return (guest.parentIds ?? []).filter(id => parentIssues(guest, id, byId).length === 0).slice(0, MAX_PARENTS);
}
