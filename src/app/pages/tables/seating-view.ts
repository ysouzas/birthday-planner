import { boxOfGuests, familyUnits, groupsById } from '@shared/groups';
import { attendingGuests, effectiveRsvp, guestsById, isStaff, takesSeat } from '@shared/guests';
import { autoSeat } from '@shared/seating';

import type { AffinityGroup, EventDoc, Guest, Id, PartyTable } from '@shared/models';
import type { SeatedTable, SeatingResult, SeatingWarning } from '@shared/seating';

const PERCENT = 100;

/** ok = fits and everyone confirmed; warn = fits, someone still has to answer; bad = over capacity. */
export type SeatTone = 'ok' | 'warn' | 'bad';

/** One person on screen: a chip that opens the pin picker. */
export interface SeatChip {
  id: Id;
  name: string;
  /** Effective RSVP still pending (drawn dashed). */
  pending: boolean;
  infant: boolean;
  /** Pinned by hand (`tableLocked`). */
  locked: boolean;
  /** The table the seating gives this person now; null = none. */
  tableId: Id | null;
  /** At a guest table: their family has no box or line in common with anyone else there. */
  unlinked: boolean;
}

/** The people of one family box at a table, drawn as a box with the family's name on top. */
export interface SeatFamily {
  /** The box id; null = the people in no family box. */
  boxId: Id | null;
  /** The box name; null for the people in no family box. */
  name: string | null;
  chips: SeatChip[];
}

export interface TableView {
  id: Id;
  /** false = opened by the algorithm, not stored yet. */
  stored: boolean;
  /** 1-based place in the seating, for "Mesa 3" when the table has no stored name. */
  position: number;
  /** The stored name; null for a table the algorithm opened. */
  name: string | null;
  /** Names of the family boxes seated here, in seat order. */
  families: string[];
  /**
   * The people grouped by family box, in seat order (the ones in no box last). Empty when nobody here is in a box:
   * the table then shows its people as one plain list.
   */
  groups: SeatFamily[];
  /** The hosts table ("Mesa dos donos"). */
  forHosts: boolean;
  /** The staff table ("Mesa da equipe"). */
  forStaff: boolean;
  capacity: number;
  seatsTaken: number;
  /** Seats taken above the capacity (only manual pins cause it). */
  over: number;
  tone: SeatTone;
  /** Meter width, 0 to 100. */
  fill: number;
  chips: SeatChip[];
}

export type SeatingBlock =
  /** The hosts table(s), first (layout `separate`). */
  | { kind: 'hosts'; tables: TableView[] }
  /** The vendor crew's table(s), last (layout `separate`). */
  | { kind: 'staff'; tables: TableView[] }
  /** Tables with someone in a family box, and the empty stored ones. */
  | { kind: 'guests'; tables: TableView[] }
  /** Tables where nobody seated is in a family box. */
  | { kind: 'noFamily'; tables: TableView[] };

export interface SeatingView {
  blocks: SeatingBlock[];
  /** Every table in seating order (the pin picker's options). */
  tables: TableView[];
  unseated: SeatChip[];
  /** Attending families in no box, listed apart (they fill the seats left over); the crew without one is not. */
  noFamily: SeatChip[];
  seated: number;
  /** Attending people who sit at tables (staff never do), seated or not. */
  people: number;
  /** Tables with someone at them (none with free seating). */
  usedTables: number;
  /** Chairs the attending people need (a baby only with their own chair); free seating counts the crew too. */
  seats: number;
  warnings: SeatingWarning[];
}

function toneOf(table: SeatedTable, chips: readonly SeatChip[]): SeatTone {
  if (table.seatsTaken > table.capacity) {
    return 'bad';
  }
  return chips.some(chip => chip.pending) ? 'warn' : 'ok';
}

/**
 * What the Mesas screen shows, straight from `autoSeat` (derived, never stored): the tables with their families and
 * people, the unseated, the people in no family box and the warnings. Only grouping and naming happen here.
 */
export function seatingView(
  guests: readonly Guest[],
  groups: readonly AffinityGroup[],
  tables: readonly PartyTable[],
  event: EventDoc
): SeatingView {
  const attending = attendingGuests(guests, event.headcountBasis).filter(guest => !isStaff(guest));
  if (event.tableLayout === 'rows') {
    // The crew needs seats along the rows too.
    return freeSeatingView(attendingGuests(guests, event.headcountBasis));
  }
  const seating = autoSeat(guests, groups, tables, event);
  const byId = guestsById(guests);
  const boxes = groupsById(groups);
  const unlinked = new Set(seating.tables.flatMap(table => table.unlinkedIds));
  const boxOf = boxOfGuests(guests, boxes);

  const chipOf = (id: Id): SeatChip[] => {
    const guest = byId.get(id);
    if (!guest) {
      return [];
    }
    return [
      {
        id,
        name: guest.name,
        pending: effectiveRsvp(guest, byId) === 'pending',
        infant: guest.ageGroup === 'infant',
        locked: guest.tableLocked === true && seating.tableOf.get(id) === guest.tableId,
        tableId: seating.tableOf.get(id) ?? null,
        unlinked: unlinked.has(id),
      },
    ];
  };

  const views = seating.tables.map((table, index): TableView => {
    const chips = table.guestIds.flatMap(chipOf);
    return {
      id: table.tableId,
      stored: !table.opened,
      position: index + 1,
      name: table.opened ? null : (tables.find(stored => stored.id === table.tableId)?.name ?? null),
      families: table.boxIds.flatMap(boxId => boxes.get(boxId)?.name ?? []),
      groups: familiesAt(chips, boxOf, boxes),
      forHosts: table.forHosts,
      forStaff: table.forStaff,
      capacity: table.capacity,
      seatsTaken: table.seatsTaken,
      over: Math.max(0, table.seatsTaken - table.capacity),
      tone: toneOf(table, chips),
      fill: table.capacity > 0 ? Math.min(PERCENT, Math.round((table.seatsTaken * PERCENT) / table.capacity)) : 0,
      chips,
    };
  });

  return {
    blocks: separateBlocks(views),
    tables: views,
    unseated: seating.unseated.flatMap(chipOf),
    noFamily: familiesWithoutBox(attending, groups).flatMap(guest => chipOf(guest.id)),
    seated: seating.tableOf.size,
    people: seatedPeople(seating),
    usedTables: seating.tables.filter(table => table.guestIds.length > 0).length,
    seats: seating.tables.reduce((sum, table) => sum + table.seatsTaken, 0),
    warnings: seating.warnings,
  };
}

/** The chips of a table by family box, boxes in the order their first person sits, the people in no box last. */
function familiesAt(
  chips: readonly SeatChip[],
  boxOf: ReadonlyMap<Id, Id>,
  boxes: ReadonlyMap<Id, AffinityGroup>
): SeatFamily[] {
  if (chips.every(chip => !boxOf.has(chip.id))) {
    return [];
  }
  const byBox = new Map<Id | null, SeatChip[]>();
  for (const chip of chips) {
    const boxId = boxOf.get(chip.id) ?? null;
    byBox.set(boxId, [...(byBox.get(boxId) ?? []), chip]);
  }
  const named = [...byBox.entries()].flatMap(([boxId, members]) =>
    boxId === null ? [] : [{ boxId, name: boxes.get(boxId)?.name ?? null, chips: members }]
  );
  const loose = byBox.get(null);
  return loose ? [...named, { boxId: null, name: null, chips: loose }] : named;
}

/** Families in no box (a box shared by the whole unit). The hosts' family is not listed: it has its own table. */
function familiesWithoutBox(attending: readonly Guest[], groups: readonly AffinityGroup[]): Guest[] {
  const boxOf = boxOfGuests(attending, groupsById(groups));
  return familyUnits(attending)
    .filter(members => members.every(member => !boxOf.has(member.id) && member.host !== true))
    .flat();
}

const seatedPeople = (seating: SeatingResult): number => seating.tableOf.size + seating.unseated.length;

/** Free seating (layout `rows`): nobody has a seat; only how many come and the chairs they need. */
function freeSeatingView(attending: readonly Guest[]): SeatingView {
  return {
    blocks: [],
    tables: [],
    unseated: [],
    noFamily: [],
    seated: 0,
    people: attending.length,
    usedTables: 0,
    seats: attending.filter(takesSeat).length,
    warnings: [],
  };
}

/** The hosts table, the tables of the families, the tables of people in no family, the staff table. */
function separateBlocks(views: readonly TableView[]): SeatingBlock[] {
  const guestTables = views.filter(view => !view.forHosts && !view.forStaff);
  const noFamily = (view: TableView): boolean => view.chips.length > 0 && view.families.length === 0;
  const blocks: SeatingBlock[] = [
    { kind: 'hosts', tables: views.filter(view => view.forHosts) },
    // Always shown: it holds the "create a table" action.
    { kind: 'guests', tables: guestTables.filter(view => !noFamily(view)) },
    { kind: 'noFamily', tables: guestTables.filter(noFamily) },
    { kind: 'staff', tables: views.filter(view => view.forStaff) },
  ];
  return blocks.filter(block => block.kind === 'guests' || block.tables.length > 0);
}
