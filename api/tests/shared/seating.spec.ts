import { describe, expect, it } from 'vitest';

import type { AffinityGroup, AffinityKind, Guest, PartyTable } from '../../src/shared/models.js';
import { autoSeat, sanitizeTablePatch } from '../../src/shared/seating.js';
import type { SeatingResult, SeatingSettings } from '../../src/shared/seating.js';

const SETTINGS: SeatingSettings = {
  headcountBasis: 'confirmedAndPending',
  tableLayout: 'separate',
  wildcardMode: 'fill-then-group',
  defaultTableCapacity: 10,
};

let nextOrder = 1;
function guest(id: string, fields: Partial<Guest> = {}): Guest {
  return {
    id,
    eventId: 'party-1',
    updatedAt: '2026-11-01T10:00:00.000Z',
    updatedBy: 'Tester',
    order: nextOrder++,
    name: `Guest ${id}`,
    ageGroup: 'adult',
    rsvp: 'confirmed',
    affinityLevels: [],
    ...fields,
  };
}

const couple = (a: string, b: string, fields: Partial<Guest> = {}): Guest[] => [
  guest(a, { partnerId: b, ...fields }),
  guest(b, { partnerId: a, ...fields }),
];

const kid = (id: string, parentIds: string[], fields: Partial<Guest> = {}) =>
  guest(id, { ageGroup: 'child', parentIds, ...fields });

/** `count` single guests in one box: `a1`, `a2`... in box `A`. */
const inBox = (prefix: string, count: number, groupId = prefix.toUpperCase()) =>
  Array.from({ length: count }, (_, index) => guest(`${prefix}${index + 1}`, { groupId }));

type Line = [string, string, AffinityKind];

/** Family boxes with their lines, drawn on both sides as the server keeps them. */
function boxes(ids: string[], lines: Line[] = []): AffinityGroup[] {
  return ids.map((id, index) => ({
    id,
    eventId: 'party-1',
    updatedAt: '2026-11-01T10:00:00.000Z',
    updatedBy: 'Tester',
    name: `Família ${id}`,
    order: index + 1,
    links: lines.flatMap(([a, b, kind]) =>
      a === id ? [{ groupId: b, kind }] : b === id ? [{ groupId: a, kind }] : []
    ),
  }));
}

function table(id: string, capacity: number, order = Number(id.replace(/\D/g, ''))): PartyTable {
  return {
    id,
    eventId: 'party-1',
    updatedAt: '2026-11-01T10:00:00.000Z',
    updatedBy: 'Tester',
    name: `Table ${id}`,
    capacity,
    order,
  };
}

const pinnedTo = (tableId: string): Partial<Guest> => ({ tableId, tableLocked: true });

/** Table id → seated guest ids, in seat order. */
const layout = (result: SeatingResult) => Object.fromEntries(result.tables.map(t => [t.tableId, t.guestIds]));

describe('autoSeat: by family boxes and lines (spec 20)', () => {
  it('A—B and B—C linked, A—C not: with one table of room, C sits with A and B', () => {
    const list = [...inBox('a', 2), ...inBox('b', 2), ...inBox('c', 2)];
    const groups = boxes(
      ['A', 'B', 'C'],
      [
        ['A', 'B', 'friends'],
        ['B', 'C', 'friends'],
      ]
    );
    expect(layout(autoSeat(list, groups, [table('t1', 6)], SETTINGS))).toEqual({
      t1: ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'],
    });
  });

  it('with two tables, C prefers the table where it has more lines', () => {
    const list = ['a', 'b', 'c', 'd', 'e'].map(id => guest(id, { groupId: id.toUpperCase() }));
    const groups = boxes(
      ['A', 'B', 'C', 'D', 'E'],
      [
        ['A', 'B', 'friends'],
        ['B', 'C', 'friends'],
        ['C', 'D', 'friends'],
        ['C', 'E', 'friends'],
        ['D', 'E', 'friends'],
      ]
    );
    expect(layout(autoSeat(list, groups, [table('t1', 3), table('t2', 3)], SETTINGS))).toEqual({
      t1: ['a', 'b'],
      t2: ['d', 'e', 'c'],
    });
  });

  it('a friend-linked table wins over an acquaintance-linked one; an acquaintance link still beats no link', () => {
    const tables = [table('t1', 4), table('t2', 4)];
    const list = [guest('x', { groupId: 'X', ...pinnedTo('t1') }), guest('y', { groupId: 'Y', ...pinnedTo('t2') })];
    const z = guest('z', { groupId: 'Z' });
    const friendsWin = boxes(
      ['X', 'Y', 'Z'],
      [
        ['Z', 'Y', 'acquaintances'],
        ['Z', 'X', 'friends'],
      ]
    );
    expect(autoSeat([...list, z], friendsWin, tables, SETTINGS).tableOf.get('z')).toBe('t1');
    const acquaintancesWin = boxes(['X', 'Y', 'Z'], [['Z', 'Y', 'acquaintances']]);
    expect(autoSeat([...list, z], acquaintancesWin, tables, SETTINGS).tableOf.get('z')).toBe('t2');
  });

  it('one family line beats several friends lines', () => {
    const tables = [table('t1', 6), table('t2', 6)];
    const list = [
      ...inBox('x', 2).map(person => ({ ...person, ...pinnedTo('t1') })),
      guest('y1', { groupId: 'Y1', ...pinnedTo('t2') }),
      guest('y2', { groupId: 'Y2', ...pinnedTo('t2') }),
      guest('z', { groupId: 'Z' }),
    ];
    const groups = boxes(
      ['X', 'Y1', 'Y2', 'Z'],
      [
        ['Z', 'X', 'family'],
        ['Z', 'Y1', 'friends'],
        ['Z', 'Y2', 'friends'],
        ['Y1', 'Y2', 'friends'],
      ]
    );
    expect(autoSeat(list, groups, tables, SETTINGS).tableOf.get('z')).toBe('t1');
  });

  it('the same box beats any line, and one friends line beats several acquaintances', () => {
    const tables = [table('t1', 6), table('t2', 6)];
    const sameBox = [
      guest('x', { groupId: 'X', ...pinnedTo('t1') }),
      guest('z0', { groupId: 'Z', ...pinnedTo('t2') }),
      guest('z', { groupId: 'Z' }),
    ];
    expect(autoSeat(sameBox, boxes(['X', 'Z'], [['X', 'Z', 'friends']]), tables, SETTINGS).tableOf.get('z')).toBe('t2');
    // Both tables full enough and linked inside: only z's lines decide.
    const list = [
      ...inBox('x', 3).map(person => ({ ...person, ...pinnedTo('t1') })),
      guest('y1', { groupId: 'Y1', ...pinnedTo('t2') }),
      guest('y2', { groupId: 'Y2', ...pinnedTo('t2') }),
      guest('y3', { groupId: 'Y1', ...pinnedTo('t2') }),
      guest('z', { groupId: 'Z' }),
    ];
    const groups = boxes(
      ['X', 'Y1', 'Y2', 'Z'],
      [
        ['Z', 'X', 'friends'],
        ['Z', 'Y1', 'acquaintances'],
        ['Z', 'Y2', 'acquaintances'],
        ['Y1', 'Y2', 'friends'],
      ]
    );
    expect(autoSeat(list, groups, tables, SETTINGS).tableOf.get('z')).toBe('t1');
  });

  it('families with nobody close share a table while everyone fits: no table for two', () => {
    const result = autoSeat([...inBox('a', 2), ...inBox('b', 2)], boxes(['A', 'B']), [], SETTINGS);
    expect(layout(result)).toEqual({ 'auto-guests-1': ['a1', 'a2', 'b1', 'b2'] });
  });

  it('a box opens a table of its own only when the people still to seat do not fit in the open tables', () => {
    const small = { ...SETTINGS, defaultTableCapacity: 3 };
    const result = autoSeat([...inBox('a', 2), ...inBox('b', 2)], boxes(['A', 'B']), [], small);
    expect(layout(result)).toEqual({ 'auto-guests-1': ['a1', 'a2'], 'auto-guests-2': ['b1', 'b2'] });
  });

  it('a small pair of linked boxes completes a table instead of opening one for four', () => {
    const list = [...inBox('a', 6), ...inBox('b', 6), ...inBox('c', 2), ...inBox('d', 2)];
    const groups = boxes(
      ['A', 'B', 'C', 'D'],
      [
        ['A', 'B', 'friends'],
        ['C', 'D', 'friends'],
      ]
    );
    const result = autoSeat(list, groups, [], SETTINGS);
    expect(result.tables).toHaveLength(2);
    expect(result.tableOf.get('c1')).toBe(result.tableOf.get('d1'));
    expect(result.tables.every(seated => seated.seatsTaken >= 6)).toBe(true);
  });

  it('a box with a line drawn to the hosts’ box completes the hosts table before the others', () => {
    // B has more lines overall, but only L is linked to the hosts: L takes the last seats at their table.
    const list = [
      ...couple('h1', 'h2', { host: true, groupId: 'H' }),
      ...inBox('b', 2),
      ...inBox('c', 2),
      ...inBox('l', 2),
    ];
    const groups = boxes(
      ['H', 'B', 'C', 'L'],
      [
        ['B', 'C', 'friends'],
        ['L', 'H', 'family'],
      ]
    );
    const result = autoSeat(list, groups, [], { ...SETTINGS, defaultTableCapacity: 4 });
    expect(result.tableOf.get('l1')).toBe(result.tableOf.get('h1'));
    expect(result.tableOf.get('l2')).toBe(result.tableOf.get('h1'));
  });

  it('the families of a box never split while the box fits one table', () => {
    // Family by family, a1 would join its friends' table B and leave a2 and a3 for the next one.
    const list = [...inBox('a', 3), ...inBox('b', 4), ...inBox('c', 3)];
    const groups = boxes(
      ['A', 'B', 'C'],
      [
        ['A', 'B', 'friends'],
        ['B', 'C', 'friends'],
      ]
    );
    const result = autoSeat(list, groups, [], { ...SETTINGS, defaultTableCapacity: 6 });
    const tablesOf = (prefix: string) =>
      new Set(list.filter(g => g.id.startsWith(prefix)).map(g => result.tableOf.get(g.id)));
    expect([tablesOf('a').size, tablesOf('b').size, tablesOf('c').size]).toEqual([1, 1, 1]);
  });

  it('at the venue limit a box that no table takes whole sits apart by families instead of going without a table', () => {
    // A and B take a table each; C (2) fits neither table whole and no table can open: c1 and c2 sit apart.
    const list = [...inBox('a', 3), ...inBox('b', 3), ...inBox('c', 2)];
    const result = autoSeat(list, boxes(['A', 'B', 'C']), [table('t1', 4), table('t2', 4)], {
      ...SETTINGS,
      defaultTableCapacity: 4,
      maxTables: 2,
    });
    expect(result.unseated).toEqual([]);
    expect(new Set(['a1', 'a2', 'a3'].map(id => result.tableOf.get(id))).size).toBe(1);
    expect(new Set(['c1', 'c2'].map(id => result.tableOf.get(id))).size).toBe(2);
  });

  it('two half-empty tables become one: the party uses as few tables as it can', () => {
    // Boxes C and E (7 each) do not fit a table of 6: each leaves a family of 3 behind, and those share a table.
    const list = [
      ...couple('b1', 'b2', { groupId: 'B' }),
      ...couple('c1', 'c2', { groupId: 'C' }),
      ...couple('c3', 'c4', { groupId: 'C' }),
      kid('ck', ['c3', 'c4']),
      ...couple('c5', 'c6', { groupId: 'C' }),
      ...couple('d1', 'd2', { groupId: 'D' }),
      ...couple('d3', 'd4', { groupId: 'D' }),
      ...couple('e1', 'e2', { groupId: 'E' }),
      kid('ek1', ['e1', 'e2']),
      ...couple('e3', 'e4', { groupId: 'E' }),
      kid('ek2', ['e3', 'e4']),
      kid('ek3', ['e3', 'e4']),
    ];
    const groups = boxes(['B', 'C', 'D', 'E'], [['B', 'C', 'friends']]);
    const result = autoSeat(list, groups, [], { ...SETTINGS, defaultTableCapacity: 6 });
    expect(result.tables).toHaveLength(4);
    expect(result.tables.filter(seated => seated.seatsTaken <= 3)).toEqual([]);
    expect(result.tableOf.get('d1')).toBe(result.tableOf.get('d3'));
  });

  it('the last pass trades families between tables so nobody is left without a line', () => {
    // Family by family, D joins C first and A sits with B, strangers; trading B and D links everyone.
    const list = [...inBox('a', 1), ...inBox('b', 1), ...inBox('c', 2), ...inBox('d', 1)];
    const groups = boxes(
      ['A', 'B', 'C', 'D'],
      [
        ['A', 'D', 'friends'],
        ['B', 'C', 'acquaintances'],
        ['C', 'D', 'friends'],
      ]
    );
    const result = autoSeat(list, groups, [], { ...SETTINGS, defaultTableCapacity: 3 });
    expect(result.tableOf.get('b1')).toBe(result.tableOf.get('c1'));
    expect(result.tableOf.get('a1')).toBe(result.tableOf.get('d1'));
    expect(result.tables.flatMap(seated => seated.unlinkedIds)).toEqual([]);
  });

  it('a table the algorithm opened and then emptied is not listed', () => {
    const list = [
      ...couple('a1', 'a2', { groupId: 'A' }),
      ...inBox('b', 2),
      ...inBox('c', 3),
      ...inBox('d', 1),
      guest('w'),
    ];
    const groups = boxes(
      ['A', 'B', 'C', 'D'],
      [
        ['B', 'C', 'acquaintances'],
        ['C', 'D', 'acquaintances'],
      ]
    );
    const result = autoSeat(list, groups, [], { ...SETTINGS, defaultTableCapacity: 4, wildcardMode: 'fill-only' });
    expect(result.tables).toHaveLength(2);
    expect(result.tables.every(seated => seated.guestIds.length > 0)).toBe(true);
  });

  it('a deleted box, or a box that does not exist, counts as no box', () => {
    const groups = boxes(['A']).map(group => ({ ...group, deletedAt: '2026-11-02T10:00:00.000Z' }));
    const result = autoSeat([...inBox('a', 2), guest('m', { groupId: 'gone' })], groups, [], SETTINGS);
    expect(layout(result)).toEqual({ 'auto-none-1': ['a1', 'a2', 'm'] });
  });
});

describe('autoSeat: families', () => {
  it('a box too big for one table splits by families, never leaving a table for two; children sit with parents', () => {
    const list = [
      ...couple('p1', 'p2', { groupId: 'F' }),
      kid('k1', ['p1', 'p2']),
      ...couple('q1', 'q2', { groupId: 'F' }),
      guest('s1', { groupId: 'F' }),
    ];
    const result = autoSeat(list, boxes(['F']), [table('t1', 4), table('t2', 4)], {
      ...SETTINGS,
      defaultTableCapacity: 4,
    });
    expect(layout(result)).toEqual({ t1: ['p1', 'p2', 'k1'], t2: ['q1', 'q2', 's1'] });
  });

  it('a child whose parents do not go is not seated (nor listed as unseated)', () => {
    const list = [...couple('p1', 'p2', { rsvp: 'declined' }), kid('k1', ['p1', 'p2'])];
    const result = autoSeat(list, [], [table('t1', 4)], SETTINGS);
    expect(result.tableOf.has('k1')).toBe(false);
    expect(result.unseated).toEqual([]);
  });

  it('an adult daughter sits at her parents’ table, and her partner and child come along', () => {
    const list = [
      ...couple('p1', 'p2', { groupId: 'F' }),
      ...inBox('one', 3, 'F'),
      guest('d', { partnerId: 'dp', parentIds: ['p1', 'p2'] }),
      guest('dp', { partnerId: 'd', groupId: 'G' }),
      kid('gk', ['d', 'dp']),
    ];
    const result = autoSeat(list, boxes(['F', 'G']), [table('t1', 5), table('t2', 5)], {
      ...SETTINGS,
      defaultTableCapacity: 5,
    });
    // One family unit, in the box of its first member: the biggest unit of box F opens the first table.
    expect(layout(result)).toEqual({ t1: ['p1', 'p2', 'd', 'dp', 'gk'], t2: ['one1', 'one2', 'one3'] });
  });

  it('an adult daughter of the hosts sits at the hosts table', () => {
    const list = [...couple('h1', 'h2', { host: true }), guest('d', { parentIds: ['h1'] }), guest('w')];
    expect(layout(autoSeat(list, [], [], SETTINGS))).toEqual({ 'auto-hosts-1': ['h1', 'h2', 'd', 'w'] });
  });

  it('an adult daughter whose parents do not go sits on her own', () => {
    const list = [guest('p1', { rsvp: 'declined' }), guest('d', { parentIds: ['p1'] })];
    expect(layout(autoSeat(list, [], [], SETTINGS))).toEqual({ 'auto-none-1': ['d'] });
  });

  it('a child goes with the parent who attends', () => {
    const list = [guest('p1', { rsvp: 'declined' }), guest('p2'), kid('k1', ['p1', 'p2'])];
    const result = autoSeat(list, [], [], SETTINGS);
    expect(result.tableOf.get('k1')).toBe(result.tableOf.get('p2'));
  });

  it('declined guests are ignored; staff without a box never sit at a guest table', () => {
    const list = [guest('a'), guest('s', { ageGroup: 'staff' }), guest('n', { rsvp: 'declined' })];
    const result = autoSeat(list, [], [table('t1', 4)], SETTINGS);
    expect(layout(result)).toEqual({ t1: ['a'], 'auto-staff-1': ['s'] });
  });

  it('confirmedOnly leaves pending guests out', () => {
    const list = [guest('a'), guest('b', { rsvp: 'pending' })];
    const result = autoSeat(list, [], [table('t1', 4)], { ...SETTINGS, headcountBasis: 'confirmedOnly' });
    expect(layout(result)).toEqual({ t1: ['a'] });
  });

  it('a baby takes a seat only with their own chair (needsSeat, over 6 months)', () => {
    const baby = (fields: Partial<Guest> = {}): Guest =>
      guest('b1', { ageGroup: 'infant', parentIds: ['p1'], ...fields });
    const lap = autoSeat([...couple('p1', 'p2'), baby()], [], [table('t1', 2)], SETTINGS);
    expect(lap.tables[0]).toMatchObject({ guestIds: ['p1', 'p2', 'b1'], seatsTaken: 2 });
    const chair = [...couple('p1', 'p2'), baby({ needsSeat: true })];
    const withSeat = autoSeat(chair, [], [table('t1', 2)], { ...SETTINGS, defaultTableCapacity: 3 });
    expect(layout(withSeat)).toEqual({ t1: [], 'auto-none-1': ['p1', 'p2', 'b1'] });
  });

  it('needsSeat means nothing for children and adults: they always take a seat', () => {
    const list = [guest('a', { needsSeat: false }), kid('k', ['a'], { needsSeat: false })];
    expect(autoSeat(list, [], [table('t1', 2)], SETTINGS).tables[0]).toMatchObject({ seatsTaken: 2 });
  });

  it('a family larger than a table stays unseated with a warning, with or without a box', () => {
    const family = (fields: Partial<Guest> = {}) => [
      ...couple('p1', 'p2', fields),
      kid('k1', ['p1']),
      kid('k2', ['p1']),
      guest('x', fields),
    ];
    const settings = { ...SETTINGS, defaultTableCapacity: 3 };
    const result = autoSeat(family(), [], [], settings);
    expect(result.unseated).toEqual(['p1', 'p2', 'k1', 'k2']);
    expect(result.warnings).toEqual([
      { code: 'groupLargerThanTable', guestIds: ['p1', 'p2', 'k1', 'k2'], seats: 4, capacity: 3 },
    ]);
    const boxed = autoSeat(family({ groupId: 'F' }), boxes(['F']), [], settings);
    expect(boxed.unseated).toEqual(['p1', 'p2', 'k1', 'k2']);
    expect(layout(boxed)).toEqual({ 'auto-guests-1': ['x'] });
  });
});

describe('autoSeat: no line to anyone (wildcards)', () => {
  const list = () => [
    ...inBox('one', 3, 'A'),
    ...inBox('two', 2, 'B'),
    ...couple('w1', 'w2', { order: 100 }),
    guest('w3', { order: 101 }),
    ...couple('f1', 'f2', { order: 102 }),
    kid('f3', ['f1'], { order: 103 }),
    kid('f4', ['f1'], { order: 104 }),
    kid('f5', ['f1'], { order: 105 }),
  ];
  const groups = boxes(['A', 'B']);
  const tables = () => [table('t1', 4), table('t2', 4)];

  it('fill-then-group: fill the table with fewest seats left, the rest forms a table of its own', () => {
    // An opened table of 5 holds F exactly: three tables are needed, none can go.
    expect(layout(autoSeat(list(), groups, tables(), { ...SETTINGS, defaultTableCapacity: 5 }))).toEqual({
      t1: ['one1', 'one2', 'one3', 'w3'],
      t2: ['two1', 'two2', 'w1', 'w2'],
      'auto-none-1': ['f1', 'f2', 'f3', 'f4', 'f5'],
    });
  });

  it('group-only: families without a line never complete the tables of the boxes', () => {
    expect(layout(autoSeat(list(), groups, tables(), { ...SETTINGS, wildcardMode: 'group-only' }))).toEqual({
      t1: ['one1', 'one2', 'one3'],
      t2: ['two1', 'two2'],
      'auto-none-1': ['f1', 'f2', 'f3', 'f4', 'f5', 'w1', 'w2', 'w3'],
    });
  });

  it('fill-only: leftovers go to "no table" with a warning', () => {
    const result = autoSeat(list(), groups, tables(), { ...SETTINGS, wildcardMode: 'fill-only' });
    expect(layout(result)).toEqual({ t1: ['one1', 'one2', 'one3', 'w3'], t2: ['two1', 'two2', 'w1', 'w2'] });
    expect(result.unseated).toEqual(['f1', 'f2', 'f3', 'f4', 'f5']);
    expect(result.warnings).toEqual([{ code: 'noRoomForWildcard', guestIds: ['f1', 'f2', 'f3', 'f4', 'f5'] }]);
  });

  it('a family alone in a box without lines also only fills leftover seats', () => {
    const result = autoSeat([...inBox('one', 3, 'A'), guest('x', { groupId: 'X' })], boxes(['A', 'X']), [], SETTINGS);
    expect(layout(result)).toEqual({ 'auto-guests-1': ['one1', 'one2', 'one3', 'x'] });
  });

  it('an empty stored table is used before opening one', () => {
    expect(layout(autoSeat([guest('w')], [], [table('t1', 4)], SETTINGS))).toEqual({ t1: ['w'] });
  });
});

describe('autoSeat: pins and capacity', () => {
  it('a pinned guest never moves; the partner and their box join them', () => {
    const list = [...couple('p1', 'p2', { groupId: 'F' }), guest('a', { groupId: 'F' })];
    list[0] = { ...list[0], ...pinnedTo('t2') };
    const result = autoSeat(list, boxes(['F']), [table('t1', 4), table('t2', 4)], SETTINGS);
    expect(layout(result)).toEqual({ t1: [], t2: ['p1', 'p2', 'a'] });
  });

  it('pins may push a table over capacity: warning', () => {
    const pinned = ['a', 'b', 'c'].map(id => guest(id, pinnedTo('t1')));
    const result = autoSeat(pinned, [], [table('t1', 2)], SETTINGS);
    expect(layout(result)).toEqual({ t1: ['a', 'b', 'c'] });
    expect(result.warnings).toEqual([{ code: 'overCapacity', tableId: 't1', seatsTaken: 3, capacity: 2 }]);
  });

  it('a pin to a missing table is seated automatically, with a warning', () => {
    const result = autoSeat([guest('a', pinnedTo('gone'))], [], [table('t1', 4)], SETTINGS);
    expect(layout(result)).toEqual({ t1: ['a'] });
    expect(result.warnings).toEqual([{ code: 'pinnedTableMissing', guestId: 'a', tableId: 'gone' }]);
  });

  it('stored tables use their own capacity; opened ones the event default', () => {
    const result = autoSeat(inBox('a', 9), boxes(['A']), [table('t1', 6)], { ...SETTINGS, defaultTableCapacity: 4 });
    expect(result.tables.map(t => [t.tableId, t.capacity, t.seatsTaken])).toEqual([
      ['t1', 6, 6],
      ['auto-guests-1', 4, 3],
    ]);
  });

  it('a stored table without a valid capacity uses the default', () => {
    expect(autoSeat([], [], [table('t1', 0)], SETTINGS).tables[0].capacity).toBe(10);
  });

  it('over the venue limit: "no table" with a warning', () => {
    const list = [...inBox('one', 2, 'A'), guest('two')];
    const result = autoSeat(list, boxes(['A']), [], { ...SETTINGS, defaultTableCapacity: 2, maxTables: 1 });
    expect(result.unseated).toEqual(['two']);
    expect(result.warnings).toEqual([{ code: 'maxTablesReached', guestIds: ['two'], maxTables: 1 }]);
  });

  it('at the venue limit a box with nobody close seated fills leftover seats first', () => {
    const list = [...inBox('b', 2), ...inBox('c', 2)];
    const result = autoSeat(list, boxes(['B', 'C']), [], { ...SETTINGS, defaultTableCapacity: 4, maxTables: 1 });
    expect(layout(result)).toEqual({ 'auto-guests-1': ['b1', 'b2', 'c1', 'c2'] });
  });

  it('opened ids never clash with stored ones', () => {
    const result = autoSeat(inBox('a', 2), boxes(['A']), [table('auto-guests-1', 1, 1)], SETTINGS);
    expect(result.tables.map(t => t.tableId)).toEqual(['auto-guests-1', 'auto-guests-2']);
  });
});

describe('autoSeat: rows layout (free seating)', () => {
  it('seats nobody: people sit where they like, pins and hosts included', () => {
    const list = [...couple('h1', 'h2', { host: true }), guest('p', pinnedTo('r1')), guest('none')];
    const result = autoSeat(list, [], [table('r1', 2)], { ...SETTINGS, tableLayout: 'rows', maxTables: 1 }, new Map());
    expect(result).toEqual({ tables: [], tableOf: new Map(), unseated: [], warnings: [], moves: [] });
  });
});

describe('autoSeat: determinism and stability', () => {
  const list = () => [
    ...inBox('one', 9, 'A'),
    ...couple('c1', 'c2', { groupId: 'B' }),
    guest('d', { groupId: 'D' }),
    guest('w'),
    kid('k', ['c1']),
  ];
  const groups = boxes(
    ['A', 'B', 'D'],
    [
      ['D', 'A', 'friends'],
      ['D', 'B', 'friends'],
    ]
  );
  const tables = () => [table('t1', 10), table('t2', 10)];

  it('the biggest box fills a table; someone linked to two boxes sits where fewer people are left without a line', () => {
    // At t1, d would leave B's family and w with nobody close; at t2 only w (no box, no line) has no one.
    const result = autoSeat(list(), groups, tables(), SETTINGS);
    expect(layout(result)).toEqual({
      t1: ['one1', 'one2', 'one3', 'one4', 'one5', 'one6', 'one7', 'one8', 'one9'],
      t2: ['c1', 'c2', 'k', 'w', 'd'],
    });
    expect(result.tables.flatMap(seated => seated.unlinkedIds)).toEqual(['w']);
  });

  it('same input in any order → same output', () => {
    const first = autoSeat(list(), groups, tables(), SETTINGS);
    const shuffled = autoSeat([...list()].reverse(), [...groups].reverse(), [...tables()].reverse(), SETTINGS);
    expect(shuffled.tables).toEqual(first.tables);
    expect([...shuffled.tableOf]).toEqual([...first.tableOf]);
  });

  it('keeps a person at a previous table that is still as close', () => {
    const withoutW = () => list().filter(person => person.id !== 'w');
    const fresh = autoSeat(withoutW(), groups, tables(), SETTINGS);
    expect(fresh.tableOf.get('d')).toBe('t1');
    const previous = new Map([...fresh.tableOf, ['d', 't2']]);
    expect(autoSeat(withoutW(), groups, tables(), SETTINGS, previous).tableOf.get('d')).toBe('t2');
  });

  it('lists who moved since the previous assignment', () => {
    const before = autoSeat(list(), groups, tables(), SETTINGS);
    const changed = list().map(g => (g.id === 'one1' ? { ...g, rsvp: 'declined' as const } : g));
    const after = autoSeat(changed, groups, tables(), SETTINGS, before.tableOf);
    expect(after.moves).toEqual([{ guestId: 'one1', from: 't1', to: null }]);
    expect(autoSeat(list(), groups, tables(), SETTINGS).moves).toEqual([]);
  });
});

describe('autoSeat: hosts (donos da festa)', () => {
  const hostFamily = () => [...couple('h1', 'h2', { host: true }), kid('baby', ['h1', 'h2'])];

  it('the hosts and their children get their own table first, then a whole box fills it', () => {
    const result = autoSeat([...inBox('one', 3, 'A'), ...hostFamily()], boxes(['A']), [], SETTINGS);
    expect(result.tables.map(t => [t.tableId, t.forHosts, t.guestIds])).toEqual([
      ['auto-hosts-1', true, ['h1', 'h2', 'baby', 'one1', 'one2', 'one3']],
    ]);
  });

  it('the hosts’ box sits with them first; a box joins only whole, the most linked first', () => {
    const list = [
      ...couple('h1', 'h2', { host: true, groupId: 'H' }),
      guest('grandma', { groupId: 'H' }),
      ...inBox('big', 6, 'A'),
      ...inBox('pair', 2, 'B'),
      ...inBox('trio', 3, 'C'),
      ...inBox('solo', 1, 'D'),
    ];
    const groups = boxes(
      ['H', 'A', 'B', 'C', 'D'],
      [
        ['C', 'A', 'acquaintances'],
        ['C', 'D', 'friends'],
        ['B', 'A', 'friends'],
      ]
    );
    const hostsTable = { ...table('th', 8), forHosts: true };
    const result = autoSeat(list, groups, [hostsTable], SETTINGS);
    // 5 seats left after the hosts and grandma: A (6) does not fit whole, so it is never split; C (2 lines) comes
    // before B (1 line), and B still fits whole; D (1 line, 1 seat) finds no room left.
    expect(layout(result).th).toEqual(['h1', 'h2', 'grandma', 'trio1', 'trio2', 'trio3', 'pair1', 'pair2']);
    expect(new Set(['big1', 'big6'].map(id => result.tableOf.get(id))).size).toBe(1);
  });

  it('a partner without the mark still sits with the host', () => {
    const list = [guest('h1', { host: true, partnerId: 'p' }), guest('p', { partnerId: 'h1', groupId: 'A' })];
    expect(layout(autoSeat(list, boxes(['A']), [], SETTINGS))).toEqual({ 'auto-hosts-1': ['h1', 'p'] });
  });

  it('the hosts never sit alone: a family without lines fills their table', () => {
    const result = autoSeat([...hostFamily(), guest('w')], [], [], SETTINGS);
    expect(layout(result)).toEqual({ 'auto-hosts-1': ['h1', 'h2', 'baby', 'w'] });
  });

  it('a stored hosts table is used, and a pin can still seat someone else there', () => {
    const stored = { ...table('t1', 10), forHosts: true };
    const list = [...hostFamily(), guest('grandma', pinnedTo('t1'))];
    expect(layout(autoSeat(list, [], [stored], SETTINGS))).toEqual({ t1: ['grandma', 'h1', 'h2', 'baby'] });
  });

  it('a guest table is never taken for the hosts', () => {
    const result = autoSeat(hostFamily(), [], [table('t1', 10)], SETTINGS);
    expect(layout(result)).toEqual({ t1: [], 'auto-hosts-1': ['h1', 'h2', 'baby'] });
  });

  it('whoever is in the hosts’ box sits with the hosts; the others fill their table while it has room', () => {
    const list = [
      ...couple('h1', 'h2', { host: true, groupId: 'H' }),
      guest('x', { groupId: 'X' }),
      guest('g', { groupId: 'H' }),
      guest('y', { groupId: 'Y' }),
    ];
    const full = { ...table('th', 3), forHosts: true };
    const result = autoSeat(list, boxes(['H', 'X', 'Y']), [table('t1', 10), full], SETTINGS);
    expect(layout(result)).toEqual({ t1: ['x', 'y'], th: ['h1', 'h2', 'g'] });
    const roomy = { ...table('th', 10), forHosts: true };
    expect(layout(autoSeat(list, boxes(['H', 'X', 'Y']), [table('t1', 10), roomy], SETTINGS))).toEqual({
      t1: [],
      th: ['h1', 'h2', 'g', 'x', 'y'],
    });
  });
});

describe('autoSeat: staff (vendor crew)', () => {
  const crew = (count: number, fields: Partial<Guest> = {}) =>
    Array.from({ length: count }, (_, index) => guest(`s${index + 1}`, { ageGroup: 'staff', ...fields }));

  it('the crew without a box gets its own table, after the guests', () => {
    const result = autoSeat([...crew(2), guest('w')], [], [], SETTINGS);
    expect(result.tables.map(t => [t.tableId, t.forStaff, t.guestIds])).toEqual([
      ['auto-none-1', false, ['w']],
      ['auto-staff-2', true, ['s1', 's2']],
    ]);
  });

  it('a staff member in a box linked as friends sits at that box’s table; boxless staff still go to the staff table', () => {
    const list = [
      ...inBox('x', 2),
      ...inBox('y', 2),
      guest('s1', { ageGroup: 'staff', groupId: 'S' }),
      guest('s2', { ageGroup: 'staff' }),
    ];
    const groups = boxes(['X', 'Y', 'S'], [['S', 'X', 'friends']]);
    const result = autoSeat(list, groups, [table('t1', 4), table('t2', 4)], SETTINGS);
    expect(layout(result)).toEqual({ t1: ['y1', 'y2'], t2: ['x1', 'x2', 's1'], 'auto-staff-1': ['s2'] });
  });

  it('more crew than a table holds opens another staff table; nobody else fills it', () => {
    const result = autoSeat([...crew(3), guest('w')], [], [], { ...SETTINGS, defaultTableCapacity: 2 });
    expect(layout(result)).toEqual({ 'auto-none-1': ['w'], 'auto-staff-2': ['s1', 's2'], 'auto-staff-3': ['s3'] });
  });

  it('a stored staff table is used first, a pinned crew member stays put, and a declined one is left out', () => {
    const stored = { ...table('t1', 10), forStaff: true };
    const list = [...crew(2), guest('s3', { ageGroup: 'staff', rsvp: 'declined' })];
    expect(layout(autoSeat(list, [], [stored], SETTINGS))).toEqual({ t1: ['s1', 's2'] });
    const pinned = [guest('s1', { ageGroup: 'staff', ...pinnedTo('t2') })];
    expect(layout(autoSeat(pinned, [], [stored, table('t2', 4)], SETTINGS))).toEqual({ t1: [], t2: ['s1'] });
  });

  it('over the venue limit the crew has no table, with a warning', () => {
    const result = autoSeat([guest('a'), ...crew(1)], [], [], { ...SETTINGS, maxTables: 1 });
    expect(result.unseated).toEqual(['s1']);
    expect(result.warnings).toContainEqual({ code: 'maxTablesReached', guestIds: ['s1'], maxTables: 1 });
  });

  it('a staff table is never taken for guests', () => {
    const stored = { ...table('t1', 10), forStaff: true };
    expect(layout(autoSeat([guest('w')], [], [stored], SETTINGS))).toEqual({ t1: [], 'auto-none-1': ['w'] });
  });
});

describe('autoSeat: what each table shows', () => {
  it('lists the boxes seated and who has no box or line in common with anyone else there', () => {
    const list = [
      guest('x1', { groupId: 'X', ...pinnedTo('t1') }),
      guest('x2', { groupId: 'X', ...pinnedTo('t1') }),
      guest('y', { groupId: 'Y', ...pinnedTo('t1') }),
      guest('z', pinnedTo('t1')),
      guest('q', { groupId: 'Q', ...pinnedTo('t1') }),
    ];
    const groups = boxes(['X', 'Y', 'Q'], [['Q', 'X', 'acquaintances']]);
    const result = autoSeat(list, groups, [table('t1', 10)], SETTINGS);
    expect(result.tables[0]).toMatchObject({ boxIds: ['X', 'Y', 'Q'], unlinkedIds: ['y', 'z'] });
  });

  it('a family alone at its table, the hosts and the staff tables are never flagged', () => {
    const list = [...couple('p1', 'p2'), kid('k', ['p1']), ...couple('h1', 'h2', { host: true })];
    const result = autoSeat([...list, guest('s', { ageGroup: 'staff' })], [], [table('t1', 10)], SETTINGS);
    expect(result.tables.map(t => [t.tableId, t.boxIds, t.unlinkedIds])).toEqual([
      ['t1', [], []],
      ['auto-hosts-1', [], []],
      ['auto-staff-2', [], []],
    ]);
  });
});

describe('table patch', () => {
  it('reads the staff mark', () => {
    expect(sanitizeTablePatch({ forStaff: true }).patch).toEqual({ forStaff: true });
  });

  it('reads the hosts mark', () => {
    expect(sanitizeTablePatch({ forHosts: true }).patch).toEqual({ forHosts: true });
    expect(sanitizeTablePatch({ forHosts: 'yes' }).issues).toEqual([
      { code: 'field-invalid', params: { field: 'forHosts' } },
    ]);
  });

  it('validates name and capacity, and still reads the old table level', () => {
    expect(sanitizeTablePatch({ name: ' Table 1 ', capacity: 10, affinityLevel: null, id: 'x' })).toEqual({
      patch: { name: 'Table 1', capacity: 10, affinityLevel: undefined },
      issues: [],
    });
    expect(sanitizeTablePatch({ capacity: 0, affinityLevel: 1.5 }).issues).toEqual([
      { code: 'field-invalid', params: { field: 'capacity' } },
      { code: 'field-invalid', params: { field: 'affinityLevel' } },
    ]);
  });
});
