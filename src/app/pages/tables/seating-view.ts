import { attendingGuests, effectiveRsvp, families, guestsById, isStaff } from '@shared/guests';
import { autoSeat } from '@shared/seating';

import type { EventDoc, Guest, Id, PartyTable } from '@shared/models';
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
}

export interface TableView {
  id: Id;
  /** false = opened by the algorithm, not stored yet. */
  stored: boolean;
  /** 1-based place in the seating, for "Mesa 3" when the table has no stored name. */
  position: number;
  /** The stored name; null for a table the algorithm opened. */
  name: string | null;
  level: number | null;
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
  /** One affinity level: its tables and how many attending people have that level. */
  | { kind: 'level'; level: number; label: string; tables: TableView[]; people: number }
  /** Tables for people without a level. */
  | { kind: 'noLevel'; tables: TableView[] };

export interface SeatingView {
  blocks: SeatingBlock[];
  /** Every table in seating order (the pin picker's options). */
  tables: TableView[];
  unseated: SeatChip[];
  /** Attending families where nobody has a level, listed apart (they may still fill a level's table). */
  noLevel: SeatChip[];
  seated: number;
  /** Attending people who sit at tables (staff never do), seated or not. */
  people: number;
  /** Tables with someone at them; layout `rows`: the rows the people need. */
  usedTables: number;
  warnings: SeatingWarning[];
}

function toneOf(table: SeatedTable, chips: readonly SeatChip[]): SeatTone {
  if (table.seatsTaken > table.capacity) {
    return 'bad';
  }
  return chips.some(chip => chip.pending) ? 'warn' : 'ok';
}

/**
 * What the Mesas screen shows, straight from `autoSeat` (derived, never stored): tables grouped by affinity level
 * with their people, the unseated, the no-level people and the warnings. Only grouping and naming happen here.
 */
export function seatingView(guests: readonly Guest[], tables: readonly PartyTable[], event: EventDoc): SeatingView {
  const attending = attendingGuests(guests, event.headcountBasis).filter(guest => !isStaff(guest));
  if (event.tableLayout === 'rows') {
    // The crew needs seats along the rows too.
    return freeSeatingView(attendingGuests(guests, event.headcountBasis), event);
  }
  const seating = autoSeat(guests, tables, event);
  const byId = guestsById(guests);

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
      level: table.level,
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
    blocks: separateBlocks(views, attending, event),
    tables: views,
    unseated: seating.unseated.flatMap(chipOf),
    noLevel: noLevelFamilies(attending).flatMap(guest => chipOf(guest.id)),
    seated: seating.tableOf.size,
    people: seatedPeople(seating),
    usedTables: seating.tables.filter(table => table.guestIds.length > 0).length,
    warnings: seating.warnings,
  };
}

/**
 * A child without levels sits with leveled parents, so only whole families without any level are listed. The hosts'
 * family is not: it has its own table.
 */
const noLevelFamilies = (attending: readonly Guest[]): Guest[] =>
  families(attending)
    .map(family => [...family.adults, ...family.children])
    .filter(members => members.every(member => member.affinityLevels.length === 0 && member.host !== true))
    .flat();

const seatedPeople = (seating: SeatingResult): number => seating.tableOf.size + seating.unseated.length;

/** Layout `rows`: nobody has a seat, people sit where they like; only how many come and the rows they need. */
function freeSeatingView(attending: readonly Guest[], event: EventDoc): SeatingView {
  // Everyone counts as a person; an infant takes a seat only with `infantTakesSeat` (as at separate tables).
  const seats = attending.filter(guest => guest.ageGroup !== 'infant' || event.infantTakesSeat).length;
  return {
    blocks: [],
    tables: [],
    unseated: [],
    noLevel: [],
    seated: 0,
    people: attending.length,
    usedTables: Math.ceil(seats / Math.max(1, event.defaultTableCapacity)),
    warnings: [],
  };
}

/**
 * The hosts table, one block per level that has a label, people or tables (lowest first), the no-level tables, the
 * staff table.
 */
function separateBlocks(allViews: readonly TableView[], attending: readonly Guest[], event: EventDoc): SeatingBlock[] {
  const hostsTables = allViews.filter(view => view.forHosts);
  const staffTables = allViews.filter(view => view.forStaff);
  const views = allViews.filter(view => !view.forHosts && !view.forStaff);
  const levels = [
    ...event.affinityLabels.map((_, index) => index + 1),
    ...attending.flatMap(guest => guest.affinityLevels),
    ...views.flatMap(view => (view.level === null ? [] : [view.level])),
  ];
  const blocks: SeatingBlock[] = [...new Set(levels)]
    .sort((a, b) => a - b)
    .map(level => ({
      kind: 'level',
      level,
      label: event.affinityLabels[level - 1] ?? '',
      tables: views.filter(view => view.level === level),
      people: attending.filter(guest => guest.affinityLevels.includes(level)).length,
    }));
  const noLevelTables = views.filter(view => view.level === null);
  return [
    ...(hostsTables.length > 0 ? [{ kind: 'hosts' as const, tables: hostsTables }] : []),
    ...blocks,
    ...(noLevelTables.length > 0 ? [{ kind: 'noLevel' as const, tables: noLevelTables }] : []),
    ...(staffTables.length > 0 ? [{ kind: 'staff' as const, tables: staffTables }] : []),
  ];
}
