/**
 * Automatic table seating (docs/SPEC.md sections 7.4, 17 and 20): derived, never stored, recomputed whenever RSVPs,
 * family links, family boxes and their lines, capacities, the layout, the wildcard mode or the basis change. Only
 * manual pins are stored (`tableId` + `tableLocked: true`). Layout `rows` (free seating) has no seating at all: people
 * sit where they like. Also the table patch whitelist.
 *
 * Affinity is a soft score, not a strict clique: each family unit goes to the table where its box has the most direct
 * lines to the boxes already seated there (same box > family > friends > acquaintances), as long as it fits. A unit with no
 * line to anyone only fills leftover seats (`wildcardMode`) or opens its own table.
 *
 * Pure and deterministic: same input, same output (ties by guest `order`, then id; then the previous assignment).
 *
 * This file imports only shared code: it is compiled by both the API and the app (`@shared/seating`).
 */
import type { AffinityGraph, Closeness } from './groups.js';
import { affinityGraph, boxOfGuests, CLOSENESS_RANK, familyUnits, groupsById, hostBoxIds } from './groups.js';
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
  /** Attending guests without a seat ("Without a table"), by list order; the reason is in `warnings`. */
  unseated: Id[];
  warnings: SeatingWarning[];
  /** Empty without a previous assignment. */
  moves: SeatMove[];
}

/** People seated together: a whole family box that fits one table, else one family; its unpinned members. */
interface SeatingUnit {
  /** Adults then children, by list order (a crew member alone). */
  members: Guest[];
  seats: number;
  /** The unit's family box; null = none ("No family"). */
  box: Id | null;
  /** Tables where a pinned member of the same family sits: tried first, to keep the family together. */
  pinnedTableIds: Id[];
  /** A host is in the family: it sits at the hosts table, whatever the boxes. */
  hosts: boolean;
  /** A crew member without a box: together with the crew at the staff table, last. */
  crew: boolean;
  /** How many other families at guest tables (pinned ones included) share its box or a line with it. */
  ties: number;
  /** A whole box: its families, seated apart only when the venue has no table left that takes the box. */
  families?: readonly SeatingUnit[];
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
  /** Seats each seated guest takes (the last pass weighs tables by it). */
  readonly seatsById = new Map<Id, number>();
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
      this.seatsById.set(guest.id, this.seatsOf(guest));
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

  /** Tables the algorithm opened that the last pass emptied again (nobody to show; stored tables always stay). */
  dropEmptyOpenedTables(): void {
    const kept = this.tables.filter(table => !table.opened || table.guestIds.length > 0);
    this.tables.splice(0, this.tables.length, ...kept);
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
  /** The lines as drawn: the hosts' box is close only to the boxes it has a line to. */
  drawn: AffinityGraph;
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
  const units = seatingUnits(plan, coming, pinned, affinity, settings.defaultTableCapacity);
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
  const byAffinity = seatByAffinity(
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
  const movable = [...byAffinity, ...wildcards].filter(
    unit => unit.pinnedTableIds.length === 0 && (unit.ties > 0 || mixesWildcards(settings))
  );
  rearrange(plan, movable, affinity, settings, kept);
  plan.dropEmptyOpenedTables();
  markLinks(plan, affinity);
  return plan.result(guests, previous);
}

/** Boxes of the attending families; the hosts' box (a host inside) is close to every box. */
function affinityOf(guests: readonly Guest[], coming: readonly Guest[], groups: readonly AffinityGroup[]): Affinity {
  const byId = groupsById(groups);
  const familyOf = new Map<Id, number>();
  familyUnits(coming).forEach((members, index) => members.forEach(member => familyOf.set(member.id, index)));
  const hostBoxes = hostBoxIds(guests, boxOfGuests(guests, byId));
  return {
    boxOf: boxOfGuests(coming, byId),
    familyOf,
    graph: affinityGraph(byId, hostBoxes),
    drawn: affinityGraph(byId),
    hostBoxes,
  };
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

/**
 * What sits together, without the pinned members: a whole family box when it fits one table (`capacity`, the size
 * of a table the seating opens), else each family unit of it (couple + attending children, or a crew member alone).
 */
function seatingUnits(
  plan: SeatingPlan,
  attending: readonly Guest[],
  pinned: ReadonlySet<Id>,
  affinity: Affinity,
  capacity: number
): SeatingUnit[] {
  const families = familyUnits(attending).flatMap((everyone): SeatingUnit[] => {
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
  const units = keepBoxesWhole(families, capacity);
  // The hosts' families sit at the hosts table: a line to them never brings anyone to a guest table.
  const guestFamilies = familyUnits(attending)
    .filter(family => !family.some(isHost))
    .map(family => ({ ids: new Set(ids(family)), box: affinity.boxOf.get(family[0]?.id ?? '') ?? null }));
  // The other families of a whole box count too: a box of several families is never "without a line to anyone".
  for (const unit of units) {
    const [first] = unit.members;
    unit.ties = guestFamilies.filter(
      family => !(first && family.ids.has(first.id)) && affinity.graph.closeness(unit.box, family.box) !== 'none'
    ).length;
  }
  return units;
}

/**
 * Families of one box are never split while the box fits one table (spec 20): its families become one unit, seated
 * as one. A box bigger than a table stays split by families (the fewest tables possible). The hosts' own families
 * stay apart: they go to the hosts table first.
 */
function keepBoxesWhole(families: readonly SeatingUnit[], capacity: number): SeatingUnit[] {
  const byBox = new Map<Id, SeatingUnit[]>();
  for (const family of families) {
    if (family.box !== null && !family.hosts) {
      byBox.set(family.box, [...(byBox.get(family.box) ?? []), family]);
    }
  }
  const merged = new Map<SeatingUnit, SeatingUnit>();
  const absorbed = new Set<SeatingUnit>();
  for (const [first, ...rest] of byBox.values()) {
    const box = [first, ...rest].filter(unit => unit !== undefined);
    const seats = box.reduce((sum, unit) => sum + unit.seats, 0);
    if (!first || rest.length === 0 || seats > capacity) {
      continue;
    }
    merged.set(first, {
      ...first,
      members: box.flatMap(unit => unit.members),
      seats,
      pinnedTableIds: [...new Set(box.flatMap(unit => unit.pinnedTableIds))],
      crew: false,
      families: box,
    });
    rest.forEach(unit => absorbed.add(unit));
  }
  return families.flatMap(family => (absorbed.has(family) ? [] : [merged.get(family) ?? family]));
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
 * whole boxes (every unit of a box at once, never split; first the boxes with a line drawn to the hosts' box, family
 * before friends before acquaintances, then the most linked box, then the bigger), and to families without a line to
 * anyone (the bigger first). Returns the units seated here.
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

/**
 * The boxes of the units (not the hosts' box), each with all its units: the closest line drawn to the hosts' box
 * first, then the most linked, then the bigger.
 */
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
  const toHosts = (box: Id): number =>
    Math.max(0, ...[...affinity.hostBoxes].map(hosts => CLOSENESS_RANK[affinity.drawn.closeness(box, hosts)]));
  const seats = (box: Id): number => (byBox.get(box) ?? []).reduce((sum, unit) => sum + unit.seats, 0);
  const byFirst = (a: Id, b: Id): number => {
    const [unitA] = byBox.get(a) ?? [];
    const [unitB] = byBox.get(b) ?? [];
    return unitA && unitB ? byFirstMember(unitA, unitB) : 0;
  };
  return boxes
    .sort((a, b) => toHosts(b) - toHosts(a) || lines(b) - lines(a) || seats(b) - seats(a) || byFirst(a, b))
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

/** How close a unit is to a table: how many boxes there are its own, family, friends, acquaintances (in order). */
type Score = readonly [same: number, family: number, friends: number, acquaintances: number];

const SCORED: readonly Closeness[] = ['same', 'family', 'friends', 'acquaintances'];

/** Lexicographic: the same box beats any number of family lines, a family line any number of friends, and so on. */
const compareScores = (a: Score, b: Score): number => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3];

const isPositive = (score: Score): boolean => score.some(count => count > 0);

/** The distinct boxes of the people at a table, leaving `except` out (a unit scoring its own table). */
function boxesAt(table: SeatedTable, affinity: Affinity, except: ReadonlySet<Id> = new Set()): Set<Id> {
  return new Set(table.guestIds.flatMap(id => (except.has(id) ? [] : (affinity.boxOf.get(id) ?? []))));
}

function scoreAt(unit: SeatingUnit, boxes: ReadonlySet<Id>, graph: AffinityGraph): Score {
  const counts: [number, number, number, number] = [0, 0, 0, 0];
  for (const box of boxes) {
    const index = SCORED.indexOf(graph.closeness(unit.box, box));
    if (index >= 0) {
      counts[index as 0 | 1 | 2 | 3] += 1;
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
 * Returns the units as seated: a whole box that found no table at the venue's limit is replaced by its families.
 */
function seatByAffinity(
  plan: SeatingPlan,
  units: readonly SeatingUnit[],
  affinity: Affinity,
  previous: SeatAssignment,
  fillers: number
): SeatingUnit[] {
  const order = seedOrder(units);
  const seated = [...units];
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
      break;
    }
    pending.splice(pending.indexOf(unit), 1);
    if (!best && unit.families && !hasRoomFor(plan, unit)) {
      // No table left takes the whole box: its families sit apart rather than nobody sitting.
      pending.push(...unit.families);
      pending.sort(order);
      seated.splice(seated.indexOf(unit), 1, ...unit.families);
      continue;
    }
    const toSeat = unit.seats + pending.reduce((sum, other) => sum + other.seats, 0) + fillers;
    const table = best?.table ?? seedTable(plan, unit, previous, toSeat);
    if (table) {
      plan.seat(table, unit.members);
    }
  }
  improve(plan, seated.filter(unit => unit.pinnedTableIds.length === 0).sort(order), affinity, previous);
  return seated;
}

/** A guest table that takes the whole unit, or room to open one. */
function hasRoomFor(plan: SeatingPlan, unit: SeatingUnit): boolean {
  return plan.canOpen() || plan.tables.some(table => isGuestTable(table) && plan.fits(table, unit.seats));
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
// The last pass: the whole party at once
// ---------------------------------------------------------------------------------------------------------------

/** Someone at a table with other families but no box or line in common with any of them ("no link"). */
const UNLINKED_PERSON_COST = 1000;
/**
 * Each guest table someone sits at, far above everything else: the party uses as few tables as it can, so two half
 * empty tables become one even when the families there do not know each other.
 */
const TABLE_COST = 100 * UNLINKED_PERSON_COST;
/**
 * Each table a box sits at: a box split over two tables costs it twice. The same box beats any line, so splitting a
 * box costs more than leaving one person without a line.
 */
const BOX_AT_TABLE_COST = 2 * UNLINKED_PERSON_COST;
/** A guest table with this many seats taken or fewer (and someone there) is a table for two, or for one. */
const LONELY_TABLE_SEATS = 2;
/**
 * Each seat a lonely table is short of three: a table for two is worse than one person without a line and better
 * than two (the hole a family fills is not always next to friends); someone alone at a table is worse still.
 */
const LONELY_SEAT_COST = 1.5 * UNLINKED_PERSON_COST;
/** What a line between two boxes at the same table is worth: family, then friends, then acquaintances. */
const LINE_GAIN: Record<Closeness, number> = { same: 0, family: 100, friends: 10, acquaintances: 1, none: 0 };
/** Each person kept at their previous table: only breaks ties, so a small change in the list moves few people. */
const KEEP_GAIN = 0.01;
/** Each person a change moves: of two equally good changes, the one that moves fewer people wins. */
const MOVE_COST = KEEP_GAIN / 10;
/** The last pass stops after this many changes (a party settles in far fewer). */
const MAX_REARRANGE_STEPS = 300;

/** Families without lines may share tables with the others, except in `group-only` (tables of their own). */
const mixesWildcards = (settings: SeatingSettings): boolean => settings.wildcardMode !== 'group-only';

/** A change the last pass tries: one family to another table, two families trading tables, or a table emptied. */
interface Rearrangement {
  delta: number;
  apply: () => void;
}

/**
 * The placement above goes family by family, so an early choice can leave someone with nobody close later. This pass
 * looks at the whole party: while one change makes the seating better, the best one is made. Better means fewer
 * tables, then a box bigger than a table over fewer tables, then fewer people with "no link" and no table for two or one
 * (weighed against each other above), then more lines inside each table, then fewer people moved. A change moves
 * `movable` families between guest tables someone already sits at, within their seats: no new table opens.
 */
function rearrange(
  plan: SeatingPlan,
  movable: readonly SeatingUnit[],
  affinity: Affinity,
  settings: SeatingSettings,
  previous: SeatAssignment
): void {
  const allowed: TablePredicate = table =>
    isOpenTable(table) && (mixesWildcards(settings) || !plan.wildcardTables.has(table.tableId));
  const cost = (table: SeatedTable, guestIds: readonly Id[]): number =>
    tableCost(plan, guestIds, affinity) - KEEP_GAIN * guestIds.filter(id => previous.get(id) === table.tableId).length;
  const costs = new Map(plan.tables.filter(allowed).map(table => [table, cost(table, table.guestIds)]));
  const tableOfUnit = (unit: SeatingUnit): SeatedTable | undefined => {
    const id = unit.members[0] ? plan.tableOf.get(unit.members[0].id) : undefined;
    const table = id === undefined ? undefined : plan.tableById(id);
    return table && costs.has(table) ? table : undefined;
  };
  for (let step = 0; step < MAX_REARRANGE_STEPS; step++) {
    const best = bestRearrangement(plan, movers(movable, tableOfUnit), [...costs.keys()], costs, cost);
    if (!best) {
      return;
    }
    best.apply();
    for (const table of costs.keys()) {
      costs.set(table, cost(table, table.guestIds));
    }
  }
}

/** What moves in one change: one family, or every movable family of one box at a table (a box moves as a block). */
interface Mover {
  members: Guest[];
  seats: number;
  table: SeatedTable;
  /** One family (false: the block of a box). */
  single: boolean;
}

/** Each seated family, then each box with more than one family at the same table, all together. */
function movers(units: readonly SeatingUnit[], tableOf: (unit: SeatingUnit) => SeatedTable | undefined): Mover[] {
  const single: Mover[] = [];
  const blocks = new Map<string, Mover & { families: number }>();
  for (const unit of units) {
    const table = tableOf(unit);
    if (!table) {
      continue;
    }
    single.push({ members: unit.members, seats: unit.seats, table, single: true });
    if (unit.box === null) {
      continue;
    }
    const key = `${table.tableId}|${unit.box}`;
    const block = blocks.get(key) ?? { members: [], seats: 0, table, single: false, families: 0 };
    block.members.push(...unit.members);
    block.seats += unit.seats;
    block.families += 1;
    blocks.set(key, block);
  }
  return [...single, ...[...blocks.values()].filter(block => block.families > 1)];
}

/** The change that lowers the cost the most (the first found on a tie), or null when none lowers it. */
function bestRearrangement(
  plan: SeatingPlan,
  movers: readonly Mover[],
  tables: readonly SeatedTable[],
  costs: ReadonlyMap<SeatedTable, number>,
  cost: (table: SeatedTable, guestIds: readonly Id[]) => number
): Rearrangement | null {
  let best: Rearrangement | null = null;
  const consider = (change: number, moving: number, apply: () => void): void => {
    const delta = change + MOVE_COST * moving;
    if (delta < 0 && (!best || delta < best.delta)) {
      best = { delta, apply };
    }
  };
  const before = (a: SeatedTable, b: SeatedTable): number => (costs.get(a) ?? 0) + (costs.get(b) ?? 0);
  for (const [index, mover] of movers.entries()) {
    const from = mover.table;
    const leaving = new Set(ids(mover.members));
    const rest = from.guestIds.filter(id => !leaving.has(id));
    for (const to of tables) {
      if (to !== from && plan.fits(to, mover.seats)) {
        const after = cost(from, rest) + cost(to, [...to.guestIds, ...leaving]);
        consider(after - before(from, to), mover.members.length, () => move(plan, mover.members, from, to));
      }
    }
    for (const other of movers.slice(index + 1)) {
      const to = other.table;
      if (to === from || !tradeFits(plan, mover, other)) {
        continue;
      }
      const coming = new Set(ids(other.members));
      const after =
        cost(from, [...rest, ...coming]) + cost(to, [...to.guestIds.filter(id => !coming.has(id)), ...leaving]);
      consider(after - before(from, to), mover.members.length + other.members.length, () => {
        move(plan, mover.members, from, to);
        move(plan, other.members, to, from);
      });
    }
  }
  for (const from of tables) {
    const emptied = emptyTable(plan, from, movers, tables, cost);
    if (emptied) {
      const after = emptied.costs.reduce((sum, { table, cost: value }) => sum + value - (costs.get(table) ?? 0), 0);
      consider(after - (costs.get(from) ?? 0), from.guestIds.length, emptied.apply);
    }
  }
  return best;
}

interface EmptiedTable {
  /** The new cost of each table that takes someone. */
  costs: { table: SeatedTable; cost: number }[];
  apply: () => void;
}

/**
 * Everyone at `from` spread over the free seats of the other tables, the biggest family first, each where it costs
 * least; null when someone there cannot move (a pin) or does not fit anywhere. One family at a time would never get
 * there: the first one to leave makes the seating worse until the last one goes.
 */
function emptyTable(
  plan: SeatingPlan,
  from: SeatedTable,
  movers: readonly Mover[],
  tables: readonly SeatedTable[],
  cost: (table: SeatedTable, guestIds: readonly Id[]) => number
): EmptiedTable | null {
  const leaving = movers.filter(mover => mover.single && mover.table === from).sort((a, b) => b.seats - a.seats);
  const people = leaving.reduce((sum, mover) => sum + mover.members.length, 0);
  if (from.guestIds.length === 0 || people !== from.guestIds.length) {
    return null;
  }
  const others = tables.filter(table => table !== from && table.guestIds.length > 0);
  const seated = new Map(others.map(table => [table, { guestIds: [...table.guestIds], free: plan.freeSeats(table) }]));
  const targets: { mover: Mover; table: SeatedTable }[] = [];
  for (const mover of leaving) {
    let target: { table: SeatedTable; extra: number } | null = null;
    for (const [table, state] of seated) {
      if (state.free < mover.seats) {
        continue;
      }
      const extra = cost(table, [...state.guestIds, ...ids(mover.members)]) - cost(table, state.guestIds);
      if (!target || extra < target.extra) {
        target = { table, extra };
      }
    }
    const state = target ? seated.get(target.table) : undefined;
    if (!target || !state) {
      return null;
    }
    state.guestIds.push(...ids(mover.members));
    state.free -= mover.seats;
    targets.push({ mover, table: target.table });
  }
  const changed = [...new Set(targets.map(({ table }) => table))];
  return {
    costs: changed.map(table => ({ table, cost: cost(table, seated.get(table)?.guestIds ?? table.guestIds) })),
    apply: () => targets.forEach(({ mover, table }) => move(plan, mover.members, from, table)),
  };
}

/** Two movers can trade tables when each fits in the seats the other leaves. */
function tradeFits(plan: SeatingPlan, a: Mover, b: Mover): boolean {
  return plan.freeSeats(a.table) + a.seats >= b.seats && plan.freeSeats(b.table) + b.seats >= a.seats;
}

function move(plan: SeatingPlan, members: readonly Guest[], from: SeatedTable, to: SeatedTable): void {
  plan.unseat(from, members);
  plan.seat(to, members);
}

/** How bad a guest table is with these people (lower is better): the costs above, minus its lines. */
function tableCost(plan: SeatingPlan, guestIds: readonly Id[], affinity: Affinity): number {
  if (guestIds.length === 0) {
    return 0;
  }
  const families = new Map<string, { box: Id | null; people: number }>();
  for (const id of guestIds) {
    const key = String(affinity.familyOf.get(id) ?? id);
    const family = families.get(key) ?? { box: affinity.boxOf.get(id) ?? null, people: 0 };
    family.people += 1;
    families.set(key, family);
  }
  const seats = guestIds.reduce((sum, id) => sum + (plan.seatsById.get(id) ?? 0), 0);
  const boxes = [...new Set([...families.values()].flatMap(family => family.box ?? []))];
  const closeness = (a: Id | null, b: Id | null): Closeness => affinity.graph.closeness(a, b);
  const lonely = Math.max(0, LONELY_TABLE_SEATS + 1 - seats);
  let total = TABLE_COST + boxes.length * BOX_AT_TABLE_COST + lonely * LONELY_SEAT_COST;
  for (const [key, family] of families) {
    const linked = [...families].some(([other, { box }]) => other !== key && closeness(family.box, box) !== 'none');
    total += families.size > 1 && !linked ? family.people * UNLINKED_PERSON_COST : 0;
  }
  for (const [index, box] of boxes.entries()) {
    total -= boxes.slice(index + 1).reduce((sum, other) => sum + LINE_GAIN[closeness(box, other)], 0);
  }
  return total;
}

// ---------------------------------------------------------------------------------------------------------------
// What the screen shows per table
// ---------------------------------------------------------------------------------------------------------------

/**
 * Each table's boxes and, at guest tables, the people whose family has no box or line in common with any other family
 * there ("no link"). A family alone at its table is never flagged; a pinned guest counts with their family.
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
