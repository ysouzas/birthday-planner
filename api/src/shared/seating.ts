/**
 * Automatic table seating (docs/SPEC.md sections 7.4, 17 and 20): derived, never stored, recomputed whenever RSVPs,
 * family links, levels, capacities, the layout, the wildcard mode or the basis change. Only manual pins are stored
 * (`tableId` + `tableLocked: true`). Layout `rows` (one long table) has no seating at all: people sit where they like.
 * Also the table patch whitelist.
 *
 * Pure and deterministic: same input, same output (ties by guest `order`, then id; then the previous assignment).
 *
 * This file imports only shared code: it is compiled by both the API and the app (`@shared/seating`).
 */
import {
  attendingGuests,
  byOrder,
  families,
  integerIn,
  flag,
  isActive,
  isStaff,
  MAX_AFFINITY_LEVEL,
  MAX_ORDER,
  numberIn,
  optional,
  requiredText,
  sanitizePatch,
} from './guests.js';
import type { FieldReaders, PatchResult } from './guests.js';
import type { BaseDoc, EventDoc, Guest, Id, PartyTable, WildcardMode } from './models.js';

/** The event settings seating depends on. */
export type SeatingSettings = Pick<
  EventDoc,
  'headcountBasis' | 'tableLayout' | 'wildcardMode' | 'defaultTableCapacity' | 'infantTakesSeat' | 'maxTables'
>;

/** Tables previously given to each guest (`SeatingResult.tableOf` of the last run), for stability and moves. */
export type SeatAssignment = ReadonlyMap<Id, Id>;

export interface SeatedTable {
  tableId: Id;
  /** false = a stored table; true = opened by the algorithm (not stored: the UI names it, e.g. "Table 4"). */
  opened: boolean;
  /** The affinity level the table serves; null = no level ("Sem nível"). */
  level: number | null;
  /** The hosts table: only the hosts' families sit here automatically (others only by a pin). */
  forHosts: boolean;
  /** The staff table: only the vendor crew sits here automatically, together. */
  forStaff: boolean;
  /** Seats: the table's own capacity, else the event default. */
  capacity: number;
  /** In seat order (pinned first, then families: adults then children). */
  guestIds: Id[];
  /** Seats taken; an infant takes one only with `infantTakesSeat`. */
  seatsTaken: number;
}

export type SeatingWarning =
  /** Only manual pins can push a table over its capacity. */
  | { code: 'overCapacity'; tableId: Id; seatsTaken: number; capacity: number }
  /** The family does not fit in any table, not even a new one: it stays unseated. */
  | { code: 'groupLargerThanTable'; guestIds: Id[]; seats: number; capacity: number }
  /** The venue's table limit is reached: these guests stay unseated. */
  | { code: 'maxTablesReached'; guestIds: Id[]; maxTables: number }
  /** `fill-only`: no open table had room for this no-level family. */
  | { code: 'noRoomForWildcard'; guestIds: Id[] }
  /** Pinned to a table that no longer exists: seated automatically instead. */
  | { code: 'pinnedTableMissing'; guestId: Id; tableId: Id };

/** A guest whose table changed since the previous assignment (null = no table: newly in or out). */
export interface SeatMove {
  guestId: Id;
  from: Id | null;
  to: Id | null;
}

/**
 * The seating. `tables` lists stored tables by `order` (empty ones included), then the tables the algorithm opened,
 * in opening order. Guests who do not count for the basis never appear anywhere; staff sit only at staff tables.
 */
export interface SeatingResult {
  tables: SeatedTable[];
  /** Guest id → table id, for every seated guest (pinned included). */
  tableOf: ReadonlyMap<Id, Id>;
  /** Attending guests without a seat ("Sem mesa"), by list order; the reason is in `warnings`. */
  unseated: Id[];
  warnings: SeatingWarning[];
  /** Empty without a previous assignment. */
  moves: SeatMove[];
}

/** A family seated together: its attending, unpinned members. */
interface SeatingGroup {
  /** Adults then children, by list order. */
  members: Guest[];
  /** Union of the members' levels, ascending; [] = wildcard. */
  levels: number[];
  seats: number;
  /** Tables where a pinned member of the same family sits: tried first, to keep the family together. */
  pinnedTableIds: Id[];
  /** A host is in the family: it sits at the hosts table, whatever the levels. */
  hosts: boolean;
}

type TablePredicate = (table: SeatedTable) => boolean;

const OPENED_TABLE_PREFIX = 'auto';
const NO_LEVEL_KEY = 'none';
const HOSTS_KEY = 'hosts';
const STAFF_KEY = 'staff';

/** Who a table is for: everyone (by levels), the hosts' families, or the vendor crew. */
type TableKind = 'guests' | 'hosts' | 'staff';
const OPENED_KEY: Record<Exclude<TableKind, 'guests'>, string> = { hosts: HOSTS_KEY, staff: STAFF_KEY };
const MULTI_LEVEL = 2;

/** The working state of one run. */
class SeatingPlan {
  readonly tables: SeatedTable[];
  readonly tableOf = new Map<Id, Id>();
  readonly warnings: SeatingWarning[] = [];
  private readonly unseatedGuests: Guest[] = [];
  private readonly settings: SeatingSettings;
  private openedCount = 0;

  constructor(stored: readonly PartyTable[], settings: SeatingSettings) {
    this.settings = settings;
    this.tables = stored.map(table => ({
      tableId: table.id,
      opened: false,
      level: table.affinityLevel ?? null,
      forHosts: table.forHosts === true,
      forStaff: table.forStaff === true,
      capacity: table.capacity > 0 ? table.capacity : settings.defaultTableCapacity,
      guestIds: [],
      seatsTaken: 0,
    }));
  }

  seatsOf(guest: Guest): number {
    return guest.ageGroup === 'infant' && !this.settings.infantTakesSeat ? 0 : 1;
  }

  seatsOfAll(guests: readonly Guest[]): number {
    return guests.reduce((sum, guest) => sum + this.seatsOf(guest), 0);
  }

  freeSeats(table: SeatedTable): number {
    return Math.max(0, table.capacity - table.seatsTaken);
  }

  fits(table: SeatedTable, seats: number): boolean {
    return this.freeSeats(table) >= seats;
  }

  tableById(id: Id): SeatedTable | undefined {
    return this.tables.find(table => table.tableId === id);
  }

  seat(table: SeatedTable, guests: readonly Guest[]): void {
    for (const guest of guests) {
      table.guestIds.push(guest.id);
      table.seatsTaken += this.seatsOf(guest);
      this.tableOf.set(guest.id, table.tableId);
    }
  }

  /** A new table at `level` with the default capacity, or undefined (and the guests unseated) when it cannot be. */
  openFor(guests: readonly Guest[], level: number | null, kind: TableKind = 'guests'): SeatedTable | undefined {
    const seats = this.seatsOfAll(guests);
    const capacity = this.settings.defaultTableCapacity;
    const { maxTables } = this;
    if (seats > capacity) {
      return this.leaveUnseated(guests, { code: 'groupLargerThanTable', guestIds: ids(guests), seats, capacity });
    }
    if (maxTables !== undefined && !this.canOpen()) {
      return this.leaveUnseated(guests, { code: 'maxTablesReached', guestIds: ids(guests), maxTables });
    }
    return this.openTable(level, kind);
  }

  get maxTables(): number | undefined {
    return this.settings.maxTables;
  }

  /** false once the venue's table limit is reached (stored tables count, empty or not). */
  canOpen(): boolean {
    return this.maxTables === undefined || this.tables.length < this.maxTables;
  }

  openTable(level: number | null, kind: TableKind = 'guests'): SeatedTable {
    const table: SeatedTable = {
      tableId: this.nextOpenedId(kind === 'guests' ? (level ?? NO_LEVEL_KEY) : OPENED_KEY[kind]),
      opened: true,
      level,
      forHosts: kind === 'hosts',
      forStaff: kind === 'staff',
      capacity: this.settings.defaultTableCapacity,
      guestIds: [],
      seatsTaken: 0,
    };
    this.tables.push(table);
    return table;
  }

  leaveUnseated(guests: readonly Guest[], warning: SeatingWarning): undefined {
    this.unseatedGuests.push(...guests);
    this.warnings.push(warning);
    return undefined;
  }

  result(guests: readonly Guest[], previous: SeatAssignment | undefined): SeatingResult {
    const overCapacity = this.tables
      .filter(table => table.seatsTaken > table.capacity)
      .map((table): SeatingWarning => ({
        code: 'overCapacity',
        tableId: table.tableId,
        seatsTaken: table.seatsTaken,
        capacity: table.capacity,
      }));
    return {
      tables: this.tables,
      tableOf: this.tableOf,
      unseated: ids([...this.unseatedGuests].sort(byOrder)),
      warnings: [...overCapacity, ...this.warnings],
      moves: previous ? movesSince(previous, this.tableOf, guests) : [],
    };
  }

  /** `auto-<level|none|hosts|staff>-<n>`, skipping ids of stored tables. */
  private nextOpenedId(key: number | string): Id {
    let id: Id;
    do {
      this.openedCount += 1;
      id = `${OPENED_TABLE_PREFIX}-${key}-${this.openedCount}`;
    } while (this.tableById(id));
    return id;
  }
}

const ids = (guests: readonly Guest[]): Id[] => guests.map(guest => guest.id);

/** Layout `rows`: no table, nobody unseated, nothing moves. */
const FREE_SEATING: SeatingResult = { tables: [], tableOf: new Map(), unseated: [], warnings: [], moves: [] };
const isHost = (guest: Guest): boolean => guest.host === true;

// ---------------------------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------------------------

/**
 * Seats every guest who counts for the basis (effective `declined` left out, including children whose parents do
 * not go). Pinned guests stay at their table; families sit together; spec 20 (hosts first, least flexible first,
 * levels ascending, wildcards, the vendor crew together at the staff table last). Layout `rows` (spec 20.1) seats
 * nobody: people sit where they like.
 */
export function autoSeat(
  guests: readonly Guest[],
  tables: readonly PartyTable[],
  settings: SeatingSettings,
  previous?: SeatAssignment
): SeatingResult {
  if (settings.tableLayout === 'rows') {
    return FREE_SEATING;
  }
  const plan = new SeatingPlan(tables.filter(isActive).sort(byOrder), settings);
  const coming = attendingGuests(guests, settings.headcountBasis);
  const pinned = seatPinnedGuests(plan, coming);
  const groups = seatingGroups(
    plan,
    coming.filter(guest => !isStaff(guest)),
    pinned
  );
  seatAtSeparateTables(plan, groups, settings.wildcardMode, previous ?? new Map());
  seatStaff(
    plan,
    coming.filter(guest => isStaff(guest) && !pinned.has(guest.id))
  );
  return plan.result(guests, previous);
}

function seatPinnedGuests(plan: SeatingPlan, attending: readonly Guest[]): Set<Id> {
  const pinned = new Set<Id>();
  for (const guest of attending) {
    if (guest.tableLocked !== true || guest.tableId === undefined) {
      continue;
    }
    const table = plan.tableById(guest.tableId);
    if (table) {
      plan.seat(table, [guest]);
      pinned.add(guest.id);
    } else {
      plan.warnings.push({ code: 'pinnedTableMissing', guestId: guest.id, tableId: guest.tableId });
    }
  }
  return pinned;
}

/** Families (couple + attending children) without their pinned members. */
function seatingGroups(plan: SeatingPlan, attending: readonly Guest[], pinned: ReadonlySet<Id>): SeatingGroup[] {
  return families(attending).flatMap(family => {
    const everyone = [...family.adults, ...family.children];
    const members = everyone.filter(guest => !pinned.has(guest.id));
    if (members.length === 0) {
      return [];
    }
    return [
      {
        members,
        levels: [...new Set(members.flatMap(member => member.affinityLevels))].sort((a, b) => a - b),
        seats: plan.seatsOfAll(members),
        pinnedTableIds: everyone.flatMap(guest => (pinned.has(guest.id) ? (plan.tableOf.get(guest.id) ?? []) : [])),
        hosts: everyone.some(isHost),
      },
    ];
  });
}

/** Deterministic tie-break between families: their first member's list order, then id. */
const byFirstMember = (a: SeatingGroup, b: SeatingGroup): number => byOrder(a.members[0], b.members[0]);

// ---------------------------------------------------------------------------------------------------------------
// Layout `separate`
// ---------------------------------------------------------------------------------------------------------------

const isHostsTable: TablePredicate = table => table.forHosts;
const isStaffTable: TablePredicate = table => table.forStaff;
/** Any table but the hosts and staff tables: where the automatic seating may put a family without a host. */
const isGuestTable: TablePredicate = table => !table.forHosts && !table.forStaff;

/** A hosts table with room (a stored one first), else a new one: the hosts never sit elsewhere automatically. */
function seatHostGroup(plan: SeatingPlan, group: SeatingGroup, previous: SeatAssignment): void {
  const table =
    keptTable(plan, group, previous, isHostsTable) ??
    plan.tables.find(candidate => isHostsTable(candidate) && plan.fits(candidate, group.seats)) ??
    plan.openFor(group.members, null, 'hosts');
  if (table) {
    plan.seat(table, group.members);
  }
}

/**
 * The vendor crew sits together, last (guests come first when tables are limited): one by one into the staff
 * tables, a stored one first, opening another only when the open ones are full.
 */
function seatStaff(plan: SeatingPlan, crew: readonly Guest[]): void {
  for (const member of [...crew].sort(byOrder)) {
    const table =
      plan.tables.find(candidate => isStaffTable(candidate) && plan.fits(candidate, plan.seatsOf(member))) ??
      plan.openFor([member], null, 'staff');
    if (table) {
      plan.seat(table, [member]);
    }
  }
}

/** One level first, then several levels; bigger families first inside each band. */
const leastFlexibleFirst = (a: SeatingGroup, b: SeatingGroup): number =>
  Math.min(a.levels.length, MULTI_LEVEL) - Math.min(b.levels.length, MULTI_LEVEL) ||
  b.seats - a.seats ||
  byFirstMember(a, b);

const biggerFirst = (a: SeatingGroup, b: SeatingGroup): number => b.seats - a.seats || byFirstMember(a, b);

function seatAtSeparateTables(
  plan: SeatingPlan,
  groups: readonly SeatingGroup[],
  mode: WildcardMode,
  previous: SeatAssignment
): void {
  // The hosts first: their table is fixed, whoever else comes.
  groups.filter(group => group.hosts).forEach(group => seatHostGroup(plan, group, previous));
  const others = groups.filter(group => !group.hosts);
  const leveled = others.filter(group => group.levels.length > 0).sort(leastFlexibleFirst);
  leveled.forEach((group, index) => seatLeveledGroup(plan, group, leveled.slice(index + 1), previous));
  const wildcards = others.filter(group => group.levels.length === 0).sort(biggerFirst);
  wildcards.forEach(group => seatWildcardGroup(plan, group, mode, previous));
}

/**
 * The table a family keeps: where a pinned relative sits, else the previous table of its first member when `allowed`
 * still holds; only with room for the whole family.
 */
function keptTable(
  plan: SeatingPlan,
  group: SeatingGroup,
  previous: SeatAssignment,
  allowed: TablePredicate
): SeatedTable | undefined {
  const besideRelatives = group.pinnedTableIds.flatMap(id => plan.tableById(id) ?? []);
  const previousId = group.members.map(member => previous.get(member.id)).find(id => id !== undefined);
  const previousTable = previousId === undefined ? undefined : plan.tableById(previousId);
  const stillValid = previousTable && allowed(previousTable) ? [previousTable] : [];
  return [...besideRelatives, ...stillValid].find(table => plan.fits(table, group.seats));
}

/** The first table of the group's levels, lowest level first, with room for the whole group. */
function firstTableOfLevels(plan: SeatingPlan, group: SeatingGroup): SeatedTable | undefined {
  for (const level of group.levels) {
    const table = plan.tables.find(
      candidate => isGuestTable(candidate) && candidate.level === level && plan.fits(candidate, group.seats)
    );
    if (table) {
      return table;
    }
  }
  return undefined;
}

/** Where to open a table: the group's first level that families still waiting share, else its lowest level. */
function levelToOpen(group: SeatingGroup, waiting: readonly SeatingGroup[]): number {
  return group.levels.find(level => waiting.some(other => other.levels.includes(level))) ?? group.levels[0];
}

function seatLeveledGroup(
  plan: SeatingPlan,
  group: SeatingGroup,
  waiting: readonly SeatingGroup[],
  previous: SeatAssignment
): void {
  const servesGroup: TablePredicate = table =>
    isGuestTable(table) && table.level !== null && group.levels.includes(table.level);
  const table =
    keptTable(plan, group, previous, servesGroup) ??
    firstTableOfLevels(plan, group) ??
    plan.openFor(group.members, levelToOpen(group, waiting));
  if (table) {
    plan.seat(table, group.members);
  }
}

// Wildcards (no level) -----------------------------------------------------------------------------------------

/** A guest table someone already sits at (the hosts table is never "completed"). */
const isOpenTable: TablePredicate = table => isGuestTable(table) && table.seatsTaken > 0;
const isNoLevelTable: TablePredicate = table => isGuestTable(table) && table.level === null;

/** "Close" tables: the open table with the fewest free seats that still takes the whole family. */
function tableToComplete(plan: SeatingPlan, group: SeatingGroup): SeatedTable | undefined {
  return plan.tables
    .filter(table => isOpenTable(table) && plan.fits(table, group.seats))
    .sort((a, b) => plan.freeSeats(a) - plan.freeSeats(b))[0];
}

/** A no-level table with room, else a new one. */
function noLevelTable(plan: SeatingPlan, group: SeatingGroup): SeatedTable | undefined {
  return (
    plan.tables.find(table => isNoLevelTable(table) && plan.fits(table, group.seats)) ??
    plan.openFor(group.members, null)
  );
}

interface WildcardStrategy {
  /** Tables a family may keep from the previous run. */
  allowed: TablePredicate;
  find: (plan: SeatingPlan, group: SeatingGroup) => SeatedTable | undefined;
}

const WILDCARD_STRATEGIES: Record<WildcardMode, WildcardStrategy> = {
  'fill-then-group': {
    allowed: table => isOpenTable(table) || isNoLevelTable(table),
    find: (plan, group) => tableToComplete(plan, group) ?? noLevelTable(plan, group),
  },
  'group-only': {
    allowed: isNoLevelTable,
    find: noLevelTable,
  },
  'fill-only': {
    allowed: isOpenTable,
    find: (plan, group) =>
      tableToComplete(plan, group) ??
      plan.leaveUnseated(group.members, { code: 'noRoomForWildcard', guestIds: ids(group.members) }),
  },
};

function seatWildcardGroup(plan: SeatingPlan, group: SeatingGroup, mode: WildcardMode, previous: SeatAssignment) {
  const strategy = WILDCARD_STRATEGIES[mode];
  const table = keptTable(plan, group, previous, strategy.allowed) ?? strategy.find(plan, group);
  if (table) {
    plan.seat(table, group.members);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------------------------------------------

function movesSince(previous: SeatAssignment, current: SeatAssignment, guests: readonly Guest[]): SeatMove[] {
  return guests
    .filter(isActive)
    .sort(byOrder)
    .map(guest => ({ guestId: guest.id, from: previous.get(guest.id) ?? null, to: current.get(guest.id) ?? null }))
    .filter(move => move.from !== move.to);
}

// ---------------------------------------------------------------------------------------------------------------
// Table patch
// ---------------------------------------------------------------------------------------------------------------

export const MAX_TABLE_NAME = 40;
export const MAX_TABLE_CAPACITY = 200;

export type TableFields = Omit<PartyTable, keyof BaseDoc>;

export const TABLE_FIELD_READERS: FieldReaders<TableFields> = {
  name: requiredText(MAX_TABLE_NAME),
  capacity: integerIn(1, MAX_TABLE_CAPACITY),
  affinityLevel: optional(integerIn(1, MAX_AFFINITY_LEVEL)),
  forHosts: optional(flag),
  forStaff: optional(flag),
  order: numberIn(0, MAX_ORDER),
};

/** Whitelist, types and lengths of a table patch. */
export function sanitizeTablePatch(input: unknown): PatchResult<TableFields> {
  return sanitizePatch(input, TABLE_FIELD_READERS);
}
