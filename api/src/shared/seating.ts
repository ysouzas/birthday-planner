/**
 * Automatic table seating (docs/SPEC.md sections 7.4, 17 and 20): derived, never stored, recomputed whenever RSVPs,
 * family links, family boxes and their lines, capacities, the layout, the wildcard mode or the basis change. Only
 * manual pins are stored (`tableId` + `tableLocked: true`). Layout `rows` (free seating) has no seating at all: people
 * sit where they like. Also the table patch whitelist.
 *
 * Affinity is a soft score, not a strict clique: each family unit goes to the table where its box has the most direct
 * lines to the boxes already seated there (same box > friends > acquaintances), as long as it fits. A unit with no
 * line to anyone only fills leftover seats (`wildcardMode`) or opens its own table.
 *
 * Pure and deterministic: same input, same output (ties by guest `order`, then id; then the previous assignment).
 *
 * This file imports only shared code: it is compiled by both the API and the app (`@shared/seating`).
 */
import type { AffinityGraph, Closeness } from './groups.js';
import { affinityGraph, boxOfGuests, familyUnits, groupsById, hostBoxIds } from './groups.js';
import type { FieldReaders, PatchResult } from './guests.js';
import {
  attendingGuests,
  byOrder,
  flag,
  integerIn,
  isActive,
  isStaff,
  MAX_AFFINITY_LEVEL,
  MAX_ORDER,
  numberIn,
  optional,
  requiredText,
  sanitizePatch,
  takesSeat,
} from './guests.js';
import type { AffinityGroup, BaseDoc, EventDoc, Guest, Id, PartyTable, WildcardMode } from './models.js';

/** The event settings seating depends on. */
export type SeatingSettings = Pick<
  EventDoc,
  'headcountBasis' | 'tableLayout' | 'wildcardMode' | 'defaultTableCapacity' | 'maxTables'
>;

/** Tables previously given to each guest (`SeatingResult.tableOf` of the last run), for stability and moves. */
export type SeatAssignment = ReadonlyMap<Id, Id>;

export interface SeatedTable {
  tableId: Id;
  /** false = a stored table; true = opened by the algorithm (not stored: the UI names it, e.g. "Table 4"). */
  opened: boolean;
  /** The hosts table: only the hosts' families sit here automatically (others only by a pin). */
  forHosts: boolean;
  /** The staff table: only the vendor crew without a family box sits here automatically, together. */
  forStaff: boolean;
  /** Seats: the table's own capacity, else the event default. */
  capacity: number;
  /** In seat order (pinned first, then families: adults then children). */
  guestIds: Id[];
  /** Seats taken; a baby takes one only with their own chair (`needsSeat`). */
  seatsTaken: number;
  /** The family boxes of the people seated here, distinct, in seat order ([] = nobody with a box). */
  boxIds: Id[];
  /** At a guest table: people whose family has no box or line in common with any other family there. */
  unlinkedIds: Id[];
}

export type SeatingWarning =
  /** Only manual pins can push a table over its capacity. */
  | { code: 'overCapacity'; tableId: Id; seatsTaken: number; capacity: number }
  /** The family does not fit in any table, not even a new one: it stays unseated. */
  | { code: 'groupLargerThanTable'; guestIds: Id[]; seats: number; capacity: number }
  /** The venue's table limit is reached: these guests stay unseated. */
  | { code: 'maxTablesReached'; guestIds: Id[]; maxTables: number }
  /** `fill-only`: no open table had room for this family without a line to anyone. */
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
 * in opening order. Guests who do not count for the basis never appear anywhere.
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

/** A family unit seated together: its attending, unpinned members. */
interface SeatingUnit {
  /** Adults then children, by list order (a crew member alone). */
  members: Guest[];
  seats: number;
  /** The unit's family box; null = none ("sem família"). */
  box: Id | null;
  /** Tables where a pinned member of the same family sits: tried first, to keep the family together. */
  pinnedTableIds: Id[];
  /** A host is in the family: it sits at the hosts table, whatever the boxes. */
  hosts: boolean;
  /** A crew member without a box: together with the crew at the staff table, last. */
  crew: boolean;
  /** How many other families at guest tables (pinned ones included) share its box or a line with it. */
  ties: number;
}

type TablePredicate = (table: SeatedTable) => boolean;

const OPENED_TABLE_PREFIX = 'auto';

/** Who a table is opened for: families with lines, families without, the hosts' families or the vendor crew. */
type TableKind = 'guests' | 'none' | 'hosts' | 'staff';

/**
 * After the first placement each unit may move to a table where it has strictly more lines, until nothing moves:
 * this many rounds at most (a handful always settles a party).
 */
const MAX_IMPROVEMENT_ROUNDS = 5;

/** The working state of one run. */
class SeatingPlan {
  readonly tables: SeatedTable[];
  readonly tableOf = new Map<Id, Id>();
  readonly warnings: SeatingWarning[] = [];
  /** Tables of the families without lines (`wildcardMode` builds and fills these). */
  readonly wildcardTables = new Set<Id>();
  private readonly unseatedGuests: Guest[] = [];
  private readonly settings: SeatingSettings;
  private openedCount = 0;

  constructor(stored: readonly PartyTable[], settings: SeatingSettings) {
    this.settings = settings;
    this.tables = stored.map(table => ({
      tableId: table.id,
      opened: false,
      forHosts: table.forHosts === true,
      forStaff: table.forStaff === true,
      capacity: table.capacity > 0 ? table.capacity : settings.defaultTableCapacity,
      guestIds: [],
      seatsTaken: 0,
      boxIds: [],
      unlinkedIds: [],
    }));
  }

  seatsOf(guest: Guest): number {
    return takesSeat(guest) ? 1 : 0;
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

  /** Takes the guests off their table again (a unit moving to a closer table). */
  unseat(table: SeatedTable, guests: readonly Guest[]): void {
    const leaving = new Set(ids(guests));
    table.guestIds = table.guestIds.filter(id => !leaving.has(id));
    table.seatsTaken -= this.seatsOfAll(guests);
    guests.forEach(guest => this.tableOf.delete(guest.id));
  }

  /** A new table of `kind` with the default capacity, or undefined (and the guests unseated) when it cannot be. */
  openFor(guests: readonly Guest[], kind: TableKind): SeatedTable | undefined {
    const seats = this.seatsOfAll(guests);
    const capacity = this.settings.defaultTableCapacity;
    const { maxTables } = this.settings;
    if (seats > capacity) {
      return this.leaveUnseated(guests, { code: 'groupLargerThanTable', guestIds: ids(guests), seats, capacity });
    }
    if (maxTables !== undefined && !this.canOpen()) {
      return this.leaveUnseated(guests, { code: 'maxTablesReached', guestIds: ids(guests), maxTables });
    }
    return this.openTable(kind);
  }

  /** false once the venue's table limit is reached (stored tables count, empty or not). */
  canOpen(): boolean {
    return this.settings.maxTables === undefined || this.tables.length < this.settings.maxTables;
  }

  openTable(kind: TableKind): SeatedTable {
    const table: SeatedTable = {
      tableId: this.nextOpenedId(kind),
      opened: true,
      forHosts: kind === 'hosts',
      forStaff: kind === 'staff',
      capacity: this.settings.defaultTableCapacity,
      guestIds: [],
      seatsTaken: 0,
      boxIds: [],
      unlinkedIds: [],
    };
    this.tables.push(table);
    if (kind === 'none') {
      this.wildcardTables.add(table.tableId);
    }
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

  /** `auto-<guests|none|hosts|staff>-<n>`, skipping ids of stored tables. */
  private nextOpenedId(kind: TableKind): Id {
    let id: Id;
    do {
      this.openedCount += 1;
      id = `${OPENED_TABLE_PREFIX}-${kind}-${this.openedCount}`;
    } while (this.tableById(id));
    return id;
  }
}

const ids = (guests: readonly Guest[]): Id[] => guests.map(guest => guest.id);

/** Layout `rows`: no table, nobody unseated, nothing moves. */
const FREE_SEATING: SeatingResult = { tables: [], tableOf: new Map(), unseated: [], warnings: [], moves: [] };
const isHost = (guest: Guest): boolean => guest.host === true;

/** Who sits where by affinity: each attending guest's box, their family, and how close two boxes are. */
interface Affinity {
  boxOf: ReadonlyMap<Id, Id>;
  /** Guest id → index of their family unit (pinned members included). */
  familyOf: ReadonlyMap<Id, number>;
  graph: AffinityGraph;
  /** The boxes a host is in: their people sit at the hosts table first. */
  hostBoxes: ReadonlySet<Id>;
}

// ---------------------------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------------------------

/**
 * Seats every guest who counts for the basis (effective `declined` left out, including children whose parents do
 * not go). Pinned guests stay at their table; families sit together; spec 20: the hosts first, never alone (their box,
 * then whole boxes, then families without lines fill their table), then the families by their boxes and lines, then
 * the families without a line to anyone (`wildcardMode`), the crew without a box together at the staff table last. A
 * new table opens only when the people still to seat no longer fit in the open ones. Layout `rows` (spec 20.1) seats
 * nobody: people sit where they like.
 */
export function autoSeat(
  guests: readonly Guest[],
  groups: readonly AffinityGroup[],
  tables: readonly PartyTable[],
  settings: SeatingSettings,
  previous?: SeatAssignment
): SeatingResult {
  if (settings.tableLayout === 'rows') {
    return FREE_SEATING;
  }
  const plan = new SeatingPlan(tables.filter(isActive).sort(byOrder), settings);
  const coming = attendingGuests(guests, settings.headcountBasis);
  const affinity = affinityOf(guests, coming, groups);
  const pinned = seatPinnedGuests(plan, coming);
  const units = seatingUnits(plan, coming, pinned, affinity);
  const kept = previous ?? new Map<Id, Id>();
  units.filter(unit => unit.hosts).forEach(unit => seatHostUnit(plan, unit, kept));
  const withHosts = fillHostsTables(
    plan,
    units.filter(unit => !unit.hosts && !unit.crew),
    affinity
  );
  const others = units.filter(unit => !unit.hosts && !unit.crew && !withHosts.has(unit));
  const wildcards = others.filter(unit => unit.ties === 0);
  // Families without lines fill the holes left at the guest tables, unless they keep to tables of their own.
  const fillers = settings.wildcardMode === 'group-only' ? 0 : wildcards.reduce((sum, unit) => sum + unit.seats, 0);
  seatByAffinity(
    plan,
    others.filter(unit => unit.ties > 0),
    affinity,
    kept,
    fillers
  );
  wildcards.sort(biggerFirst).forEach(unit => seatWildcardUnit(plan, unit, settings.wildcardMode, kept));
  seatStaff(
    plan,
    units.filter(unit => unit.crew).flatMap(unit => unit.members)
  );
  markLinks(plan, affinity);
  return plan.result(guests, previous);
}

/** Boxes of the attending families; the hosts' box (a host inside) is close to every box. */
function affinityOf(guests: readonly Guest[], coming: readonly Guest[], groups: readonly AffinityGroup[]): Affinity {
  const byId = groupsById(groups);
  const familyOf = new Map<Id, number>();
  familyUnits(coming).forEach((members, index) => members.forEach(member => familyOf.set(member.id, index)));
  const hostBoxes = hostBoxIds(guests, boxOfGuests(guests, byId));
  return { boxOf: boxOfGuests(coming, byId), familyOf, graph: affinityGraph(byId, hostBoxes), hostBoxes };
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

/** Family units (couple + attending children, or a crew member alone) without their pinned members. */
function seatingUnits(
  plan: SeatingPlan,
  attending: readonly Guest[],
  pinned: ReadonlySet<Id>,
  affinity: Affinity
): SeatingUnit[] {
  const units = familyUnits(attending).flatMap((everyone): SeatingUnit[] => {
    const members = everyone.filter(guest => !pinned.has(guest.id));
    const [first] = everyone;
    if (members.length === 0 || !first) {
      return [];
    }
    const box = affinity.boxOf.get(first.id) ?? null;
    return [
      {
        members,
        seats: plan.seatsOfAll(members),
        box,
        pinnedTableIds: everyone.flatMap(guest => (pinned.has(guest.id) ? (plan.tableOf.get(guest.id) ?? []) : [])),
        hosts: everyone.some(isHost),
        crew: box === null && everyone.every(isStaff),
        ties: 0,
      },
    ];
  });
  // The hosts' families sit at the hosts table: a line to them never brings anyone to a guest table.
  const guestFamilies = familyUnits(attending)
    .filter(family => !family.some(isHost))
    .map(family => ({ ids: new Set(ids(family)), box: affinity.boxOf.get(family[0]?.id ?? '') ?? null }));
  for (const unit of units) {
    const [first] = unit.members;
    unit.ties = guestFamilies.filter(
      family => !(first && family.ids.has(first.id)) && affinity.graph.closeness(unit.box, family.box) !== 'none'
    ).length;
  }
  return units;
}

/** Deterministic tie-break between units: their first member's list order, then id. */
const byFirstMember = (a: SeatingUnit, b: SeatingUnit): number => byOrder(a.members[0], b.members[0]);

const biggerFirst = (a: SeatingUnit, b: SeatingUnit): number => b.seats - a.seats || byFirstMember(a, b);

/**
 * Who opens a table: the biggest box first (it fills a table of its own), then the least connected (the well
 * connected can still join any table later), then the bigger unit, then list order. Also breaks ties between
 * placements that score the same.
 */
function seedOrder(units: readonly SeatingUnit[]): (a: SeatingUnit, b: SeatingUnit) => number {
  const boxSeats = new Map<Id | null, number>();
  units.forEach(unit => boxSeats.set(unit.box, (boxSeats.get(unit.box) ?? 0) + unit.seats));
  const seatsOfBox = (unit: SeatingUnit): number => boxSeats.get(unit.box) ?? 0;
  return (a, b) => seatsOfBox(b) - seatsOfBox(a) || a.ties - b.ties || biggerFirst(a, b);
}

// ---------------------------------------------------------------------------------------------------------------
// Hosts and staff
// ---------------------------------------------------------------------------------------------------------------

const isHostsTable: TablePredicate = table => table.forHosts;
const isStaffTable: TablePredicate = table => table.forStaff;
/** Any table but the hosts and staff tables: where the automatic seating may put a family without a host. */
const isGuestTable: TablePredicate = table => !table.forHosts && !table.forStaff;

function previousTableOf(plan: SeatingPlan, unit: SeatingUnit, previous: SeatAssignment): SeatedTable | undefined {
  const previousId = unit.members.map(member => previous.get(member.id)).find(id => id !== undefined);
  return previousId === undefined ? undefined : plan.tableById(previousId);
}

/** Where a pinned relative sits, when the whole unit fits there. */
function besidePinnedRelatives(plan: SeatingPlan, unit: SeatingUnit): SeatedTable | undefined {
  return unit.pinnedTableIds.flatMap(id => plan.tableById(id) ?? []).find(table => plan.fits(table, unit.seats));
}

/**
 * The table a unit keeps: beside a pinned relative, else the previous table of its first member when `allowed`
 * still holds; only with room for the whole unit.
 */
function keptTable(
  plan: SeatingPlan,
  unit: SeatingUnit,
  previous: SeatAssignment,
  allowed: TablePredicate
): SeatedTable | undefined {
  const previousTable = previousTableOf(plan, unit, previous);
  const stillValid = previousTable && allowed(previousTable) && plan.fits(previousTable, unit.seats);
  return besidePinnedRelatives(plan, unit) ?? (stillValid ? previousTable : undefined);
}

/** A hosts table with room (a stored one first), else a new one: the hosts never sit elsewhere automatically. */
function seatHostUnit(plan: SeatingPlan, unit: SeatingUnit, previous: SeatAssignment): void {
  const table =
    keptTable(plan, unit, previous, isHostsTable) ??
    plan.tables.find(candidate => isHostsTable(candidate) && plan.fits(candidate, unit.seats)) ??
    plan.openFor(unit.members, 'hosts');
  if (table) {
    plan.seat(table, unit.members);
  }
}

/**
 * The hosts never sit alone (spec 20). The seats left at their table go, in turn, to whoever is in their box, to
 * whole boxes (every unit of a box at once, never split; the most linked box first, then the bigger), and to families
 * without a line to anyone (the bigger first). Returns the units seated here.
 */
function fillHostsTables(plan: SeatingPlan, units: readonly SeatingUnit[], affinity: Affinity): Set<SeatingUnit> {
  const tables = plan.tables.filter(table => isHostsTable(table) && table.seatsTaken > 0);
  const seated = new Set<SeatingUnit>();
  const place = (group: readonly SeatingUnit[]): void => {
    const seats = group.reduce((sum, unit) => sum + unit.seats, 0);
    const table = tables.find(candidate => plan.fits(candidate, seats));
    if (table && group.length > 0) {
      group.forEach(unit => {
        plan.seat(table, unit.members);
        seated.add(unit);
      });
    }
  };
  if (tables.length === 0) {
    return seated;
  }
  const free = units.filter(unit => unit.pinnedTableIds.length === 0);
  free.filter(unit => unit.box !== null && affinity.hostBoxes.has(unit.box)).forEach(unit => place([unit]));
  for (const box of wholeBoxes(free, affinity)) {
    place(box);
  }
  free
    .filter(unit => !seated.has(unit) && unit.ties === 0)
    .sort(biggerFirst)
    .forEach(unit => place([unit]));
  return seated;
}

/** The boxes of the units (not the hosts' box), each with all its units: the most linked first, then the bigger. */
function wholeBoxes(units: readonly SeatingUnit[], affinity: Affinity): SeatingUnit[][] {
  const byBox = new Map<Id, SeatingUnit[]>();
  for (const unit of units) {
    if (unit.box !== null && !affinity.hostBoxes.has(unit.box)) {
      byBox.set(unit.box, [...(byBox.get(unit.box) ?? []), unit]);
    }
  }
  const boxes = [...byBox.keys()];
  const lines = (box: Id): number =>
    boxes.filter(other => other !== box && affinity.graph.closeness(box, other) !== 'none').length;
  const seats = (box: Id): number => (byBox.get(box) ?? []).reduce((sum, unit) => sum + unit.seats, 0);
  const byFirst = (a: Id, b: Id): number => {
    const [unitA] = byBox.get(a) ?? [];
    const [unitB] = byBox.get(b) ?? [];
    return unitA && unitB ? byFirstMember(unitA, unitB) : 0;
  };
  return boxes
    .sort((a, b) => lines(b) - lines(a) || seats(b) - seats(a) || byFirst(a, b))
    .map(box => byBox.get(box) ?? []);
}

/**
 * The vendor crew without a family box sits together, last (guests come first when tables are limited): one by one
 * into the staff tables, a stored one first, opening another only when the open ones are full.
 */
function seatStaff(plan: SeatingPlan, crew: readonly Guest[]): void {
  for (const member of [...crew].sort(byOrder)) {
    const table =
      plan.tables.find(candidate => isStaffTable(candidate) && plan.fits(candidate, plan.seatsOf(member))) ??
      plan.openFor([member], 'staff');
    if (table) {
      plan.seat(table, [member]);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// By affinity
// ---------------------------------------------------------------------------------------------------------------

/** How close a unit is to a table: how many boxes there are its own, friends, acquaintances (compared in order). */
type Score = readonly [same: number, friends: number, acquaintances: number];

const SCORED: readonly Closeness[] = ['same', 'friends', 'acquaintances'];

/** Lexicographic: the same box beats any number of friends lines, a friends line any number of acquaintances. */
const compareScores = (a: Score, b: Score): number => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

const isPositive = (score: Score): boolean => score.some(count => count > 0);

/** The distinct boxes of the people at a table, leaving `except` out (a unit scoring its own table). */
function boxesAt(table: SeatedTable, affinity: Affinity, except: ReadonlySet<Id> = new Set()): Set<Id> {
  return new Set(table.guestIds.flatMap(id => (except.has(id) ? [] : (affinity.boxOf.get(id) ?? []))));
}

function scoreAt(unit: SeatingUnit, boxes: ReadonlySet<Id>, graph: AffinityGraph): Score {
  const counts: [number, number, number] = [0, 0, 0];
  for (const box of boxes) {
    const index = SCORED.indexOf(graph.closeness(unit.box, box));
    if (index >= 0) {
      counts[index as 0 | 1 | 2] += 1;
    }
  }
  return counts;
}

interface Placement {
  unit: SeatingUnit;
  table: SeatedTable;
  score: Score;
  /** The unit's previous table (stability wins a tie). */
  kept: boolean;
}

/** Higher score first; on a tie the previous table, then the unit's seed order (then the table order: first found). */
function isBetter(a: Placement, b: Placement | null, rank: ReadonlyMap<SeatingUnit, number>): boolean {
  if (!b) {
    return true;
  }
  const byScore = compareScores(a.score, b.score);
  if (byScore !== 0) {
    return byScore > 0;
  }
  if (a.kept !== b.kept) {
    return a.kept;
  }
  return (rank.get(a.unit) ?? 0) < (rank.get(b.unit) ?? 0);
}

/**
 * Units with a box and someone close to them. Units beside a pinned relative sit there first. Then, repeatedly, the
 * closest unit-table pair that fits is seated; when no waiting unit has a line to any table, the next unit by
 * `seedOrder` opens one. Last, units move to a table where they have strictly more lines (or as many, back at their
 * previous table), so someone linked to just one person at a table sits there only when no other table is closer.
 */
function seatByAffinity(
  plan: SeatingPlan,
  units: readonly SeatingUnit[],
  affinity: Affinity,
  previous: SeatAssignment,
  fillers: number
): void {
  const order = seedOrder(units);
  const pending = [...units].sort(order);
  const rank = new Map(pending.map((unit, index) => [unit, index]));
  for (const unit of [...pending]) {
    const table = besidePinnedRelatives(plan, unit);
    if (table) {
      plan.seat(table, unit.members);
      pending.splice(pending.indexOf(unit), 1);
    }
  }
  while (pending.length > 0) {
    const best = closestPlacement(plan, pending, affinity, previous, rank);
    const unit = best?.unit ?? pending[0];
    if (!unit) {
      return;
    }
    pending.splice(pending.indexOf(unit), 1);
    const toSeat = unit.seats + pending.reduce((sum, other) => sum + other.seats, 0) + fillers;
    const table = best?.table ?? seedTable(plan, unit, previous, toSeat);
    if (table) {
      plan.seat(table, unit.members);
    }
  }
  improve(plan, units.filter(unit => unit.pinnedTableIds.length === 0).sort(order), affinity, previous);
}

function closestPlacement(
  plan: SeatingPlan,
  pending: readonly SeatingUnit[],
  affinity: Affinity,
  previous: SeatAssignment,
  rank: ReadonlyMap<SeatingUnit, number>
): Placement | null {
  const tables = plan.tables.filter(isGuestTable).map(table => ({ table, boxes: boxesAt(table, affinity) }));
  let best: Placement | null = null;
  for (const unit of pending) {
    const previousTable = previousTableOf(plan, unit, previous);
    for (const { table, boxes } of tables) {
      if (!plan.fits(table, unit.seats)) {
        continue;
      }
      const placement = { unit, table, score: scoreAt(unit, boxes, affinity.graph), kept: table === previousTable };
      if (isPositive(placement.score) && isBetter(placement, best, rank)) {
        best = placement;
      }
    }
  }
  return best;
}

/**
 * Where a unit with nobody close seated yet goes. While everyone still to seat (`toSeat`, this unit included) fits in
 * the free seats of the open guest tables, it completes one of them: no table for two. Otherwise it starts a table:
 * its previous one when still empty, an empty stored table, else a new one; at the venue's table limit it fills
 * leftover seats before staying unseated.
 */
function seedTable(
  plan: SeatingPlan,
  unit: SeatingUnit,
  previous: SeatAssignment,
  toSeat: number
): SeatedTable | undefined {
  const free = plan.tables.filter(isOpenTable).reduce((sum, table) => sum + plan.freeSeats(table), 0);
  const hole = toSeat <= free ? tableToComplete(plan, unit) : undefined;
  if (hole) {
    return hole;
  }
  const isEmptyGuestTable: TablePredicate = table =>
    isGuestTable(table) && table.guestIds.length === 0 && plan.fits(table, unit.seats);
  const previousTable = previousTableOf(plan, unit, previous);
  if (previousTable && isEmptyGuestTable(previousTable)) {
    return previousTable;
  }
  const empty = plan.tables.find(isEmptyGuestTable);
  if (empty) {
    return empty;
  }
  return (plan.canOpen() ? undefined : tableToComplete(plan, unit)) ?? plan.openFor(unit.members, 'guests');
}

/** Each unit in turn moves to a table with room where it has strictly more lines, until nothing moves. */
function improve(
  plan: SeatingPlan,
  movable: readonly SeatingUnit[],
  affinity: Affinity,
  previous: SeatAssignment
): void {
  for (let round = 0; round < MAX_IMPROVEMENT_ROUNDS; round++) {
    let moved = false;
    for (const unit of movable) {
      moved = moveCloser(plan, unit, affinity, previousTableOf(plan, unit, previous)) || moved;
    }
    if (!moved) {
      return;
    }
  }
}

/** Moves the unit to the closest other table with room: strictly closer, or as close and its previous table. */
function moveCloser(
  plan: SeatingPlan,
  unit: SeatingUnit,
  affinity: Affinity,
  previousTable: SeatedTable | undefined
): boolean {
  const [first] = unit.members;
  const currentId = first ? plan.tableOf.get(first.id) : undefined;
  const current = currentId === undefined ? undefined : plan.tableById(currentId);
  if (!current) {
    return false;
  }
  let bestScore = scoreAt(unit, boxesAt(current, affinity, new Set(ids(unit.members))), affinity.graph);
  let target: SeatedTable | undefined;
  for (const table of plan.tables.filter(isGuestTable)) {
    if (table === current || !plan.fits(table, unit.seats)) {
      continue;
    }
    const score = scoreAt(unit, boxesAt(table, affinity), affinity.graph);
    const byScore = compareScores(score, bestScore);
    if (byScore > 0 || (byScore === 0 && table === previousTable && !target)) {
      bestScore = score;
      target = table;
    }
  }
  if (!target) {
    return false;
  }
  plan.unseat(current, unit.members);
  plan.seat(target, unit.members);
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Without a line to anyone (wildcards)
// ---------------------------------------------------------------------------------------------------------------

/** A guest table someone already sits at (the hosts and staff tables are never "completed"). */
const isOpenTable: TablePredicate = table => isGuestTable(table) && table.seatsTaken > 0;

/** "Close" tables: the open table with the fewest free seats that still takes the whole unit. */
function tableToComplete(plan: SeatingPlan, unit: SeatingUnit): SeatedTable | undefined {
  return plan.tables
    .filter(table => isOpenTable(table) && plan.fits(table, unit.seats))
    .sort((a, b) => plan.freeSeats(a) - plan.freeSeats(b))[0];
}

/** A table of the families without lines with room, an empty stored table, else a new one. */
function wildcardTable(plan: SeatingPlan, unit: SeatingUnit): SeatedTable | undefined {
  const table =
    plan.tables.find(candidate => plan.wildcardTables.has(candidate.tableId) && plan.fits(candidate, unit.seats)) ??
    plan.tables.find(
      candidate => isGuestTable(candidate) && candidate.guestIds.length === 0 && plan.fits(candidate, unit.seats)
    );
  if (!table) {
    return plan.openFor(unit.members, 'none');
  }
  plan.wildcardTables.add(table.tableId);
  return table;
}

interface WildcardStrategy {
  /** Tables a unit may keep from the previous run. */
  allowed: (plan: SeatingPlan) => TablePredicate;
  find: (plan: SeatingPlan, unit: SeatingUnit) => SeatedTable | undefined;
}

const WILDCARD_STRATEGIES: Record<WildcardMode, WildcardStrategy> = {
  'fill-then-group': {
    allowed: plan => table => isOpenTable(table) || plan.wildcardTables.has(table.tableId),
    find: (plan, unit) => tableToComplete(plan, unit) ?? wildcardTable(plan, unit),
  },
  'group-only': {
    allowed: plan => table => plan.wildcardTables.has(table.tableId),
    find: wildcardTable,
  },
  'fill-only': {
    allowed: () => isOpenTable,
    find: (plan, unit) =>
      tableToComplete(plan, unit) ??
      plan.leaveUnseated(unit.members, { code: 'noRoomForWildcard', guestIds: ids(unit.members) }),
  },
};

function seatWildcardUnit(plan: SeatingPlan, unit: SeatingUnit, mode: WildcardMode, previous: SeatAssignment) {
  const strategy = WILDCARD_STRATEGIES[mode];
  const table = keptTable(plan, unit, previous, strategy.allowed(plan)) ?? strategy.find(plan, unit);
  if (table) {
    plan.seat(table, unit.members);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// What the screen shows per table
// ---------------------------------------------------------------------------------------------------------------

/**
 * Each table's boxes and, at guest tables, the people whose family has no box or line in common with any other family
 * there ("sem ligação"). A family alone at its table is never flagged; a pinned guest counts with their family.
 */
function markLinks(plan: SeatingPlan, affinity: Affinity): void {
  for (const table of plan.tables) {
    table.boxIds = [...new Set(table.guestIds.flatMap(id => affinity.boxOf.get(id) ?? []))];
    if (!isGuestTable(table)) {
      continue;
    }
    const familyKey = (id: Id): string => String(affinity.familyOf.get(id) ?? id);
    const boxOfFamily = new Map(table.guestIds.map(id => [familyKey(id), affinity.boxOf.get(id) ?? null]));
    const isLinked = (family: string): boolean =>
      [...boxOfFamily].some(
        ([other, box]) => other !== family && affinity.graph.closeness(boxOfFamily.get(family) ?? null, box) !== 'none'
      );
    table.unlinkedIds = boxOfFamily.size < 2 ? [] : table.guestIds.filter(id => !isLinked(familyKey(id)));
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
  // Still read (older files, stored tables), no longer used: the seating goes by family boxes and lines.
  affinityLevel: optional(integerIn(1, MAX_AFFINITY_LEVEL)),
  forHosts: optional(flag),
  forStaff: optional(flag),
  order: numberIn(0, MAX_ORDER),
};

/** Whitelist, types and lengths of a table patch. */
export function sanitizeTablePatch(input: unknown): PatchResult<TableFields> {
  return sanitizePatch(input, TABLE_FIELD_READERS);
}
