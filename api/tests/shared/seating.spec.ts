import { describe, expect, it } from 'vitest';

import type { Guest, PartyTable } from '../../src/shared/models.js';
import { autoSeat, sanitizeTablePatch } from '../../src/shared/seating.js';
import type { SeatingResult, SeatingSettings } from '../../src/shared/seating.js';

const SETTINGS: SeatingSettings = {
  headcountBasis: 'confirmedAndPending',
  tableLayout: 'separate',
  wildcardMode: 'fill-then-group',
  defaultTableCapacity: 10,
};

let nextOrder = 1;
function guest(id: string, levels: number[], fields: Partial<Guest> = {}): Guest {
  return {
    id,
    eventId: 'party-1',
    updatedAt: '2026-11-01T10:00:00.000Z',
    updatedBy: 'Tester',
    order: nextOrder++,
    name: `Guest ${id}`,
    ageGroup: 'adult',
    rsvp: 'confirmed',
    affinityLevels: levels,
    ...fields,
  };
}

const couple = (a: string, b: string, levels: number[], fields: Partial<Guest> = {}): Guest[] => [
  guest(a, levels, { partnerId: b, ...fields }),
  guest(b, levels, { partnerId: a, ...fields }),
];

const kid = (id: string, parentIds: string[], fields: Partial<Guest> = {}) =>
  guest(id, [], { ageGroup: 'child', parentIds, ...fields });

const singles = (prefix: string, count: number, levels: number[]) =>
  Array.from({ length: count }, (_, index) => guest(`${prefix}${index + 1}`, levels));

function table(id: string, capacity: number, affinityLevel?: number, order = Number(id.replace(/\D/g, ''))) {
  const doc: PartyTable = {
    id,
    eventId: 'party-1',
    updatedAt: '2026-11-01T10:00:00.000Z',
    updatedBy: 'Tester',
    name: `Table ${id}`,
    capacity,
    order,
  };
  return affinityLevel === undefined ? doc : { ...doc, affinityLevel };
}

/** Table id → seated guest ids, in seat order. */
const layout = (result: SeatingResult) => Object.fromEntries(result.tables.map(t => [t.tableId, t.guestIds]));

describe('autoSeat: spec 20 example (Guest D, levels 1 and 2)', () => {
  it('level 1 full with single-level people → Guest D goes to the level 2 table', () => {
    const list = [...singles('one', 10, [1]), ...singles('two', 3, [2]), guest('d', [1, 2])];
    const result = autoSeat(list, [], SETTINGS);
    expect(result.tables.map(t => [t.tableId, t.level, t.opened, t.seatsTaken])).toEqual([
      ['auto-1-1', 1, true, 10],
      ['auto-2-2', 2, true, 4],
    ]);
    expect(result.tableOf.get('d')).toBe('auto-2-2');
    expect(result.unseated).toEqual([]);
  });

  it('if Guest D were only level 1, a new level 1 table opens', () => {
    const list = [...singles('one', 10, [1]), ...singles('two', 3, [2]), guest('d', [1])];
    const result = autoSeat(list, [], SETTINGS);
    expect(result.tableOf.get('d')).toBe('auto-1-3');
    expect(result.tables.find(t => t.tableId === 'auto-1-3')?.level).toBe(1);
  });

  it('a multi-level person without a table of its levels opens one at a level others still wait for', () => {
    const list = [guest('d', [1, 2]), guest('e', [2, 3])];
    const result = autoSeat(list, [], { ...SETTINGS, defaultTableCapacity: 1 });
    expect(result.tables.map(t => [t.tableId, t.guestIds])).toEqual([
      ['auto-2-1', ['d']],
      ['auto-2-2', ['e']],
    ]);
  });
});

describe('autoSeat: families', () => {
  it('a couple that does not fit goes to the next table of the level; the child sits with its parents', () => {
    const list = [...couple('p1', 'p2', [1]), kid('k1', ['p1', 'p2']), ...couple('q1', 'q2', [1]), guest('s1', [1])];
    const result = autoSeat(list, [table('t1', 4, 1), table('t2', 4, 1)], SETTINGS);
    expect(layout(result)).toEqual({ t1: ['p1', 'p2', 'k1', 's1'], t2: ['q1', 'q2'] });
  });

  it('a child whose parents do not go is not seated (nor listed as unseated)', () => {
    const list = [...couple('p1', 'p2', [1], { rsvp: 'declined' }), kid('k1', ['p1', 'p2'])];
    const result = autoSeat(list, [table('t1', 4, 1)], SETTINGS);
    expect(result.tableOf.has('k1')).toBe(false);
    expect(result.unseated).toEqual([]);
  });

  it('an adult daughter sits at her parents’ table, and her partner and child come along', () => {
    const list = [
      ...couple('p1', 'p2', [1]),
      ...singles('one', 3, [1]),
      guest('d', [1], { partnerId: 'dp', parentIds: ['p1', 'p2'] }),
      guest('dp', [2], { partnerId: 'd' }),
      kid('gk', ['d', 'dp']),
    ];
    const result = autoSeat(list, [table('t1', 5, 1), table('t2', 5, 1)], SETTINGS);
    // One group (levels 1 and 2), seated after the single-level people.
    expect(layout(result)).toEqual({ t1: ['one1', 'one2', 'one3'], t2: ['p1', 'p2', 'd', 'dp', 'gk'] });
  });

  it('an adult daughter of the hosts sits at the hosts table', () => {
    const list = [...couple('h1', 'h2', [], { host: true }), guest('d', [3], { parentIds: ['h1'] }), guest('w', [3])];
    expect(layout(autoSeat(list, [], SETTINGS))).toEqual({ 'auto-hosts-1': ['h1', 'h2', 'd'], 'auto-3-2': ['w'] });
  });

  it('an adult daughter whose parents do not go sits on her own', () => {
    const list = [guest('p1', [1], { rsvp: 'declined' }), guest('d', [2], { parentIds: ['p1'] })];
    expect(layout(autoSeat(list, [], SETTINGS))).toEqual({ 'auto-2-1': ['d'] });
  });

  it('a child goes with the parent who attends', () => {
    const list = [guest('p1', [1], { rsvp: 'declined' }), guest('p2', [2]), kid('k1', ['p1', 'p2'])];
    const result = autoSeat(list, [], SETTINGS);
    expect(result.tableOf.get('k1')).toBe(result.tableOf.get('p2'));
  });

  it('declined guests are ignored; staff never sit at a guest table', () => {
    const list = [guest('a', [1]), guest('s', [1], { ageGroup: 'staff' }), guest('n', [1], { rsvp: 'declined' })];
    const result = autoSeat(list, [table('t1', 4, 1)], SETTINGS);
    expect(layout(result)).toEqual({ t1: ['a'], 'auto-staff-1': ['s'] });
  });

  it('confirmedOnly leaves pending guests out', () => {
    const list = [guest('a', [1]), guest('b', [1], { rsvp: 'pending' })];
    const result = autoSeat(list, [table('t1', 4, 1)], { ...SETTINGS, headcountBasis: 'confirmedOnly' });
    expect(layout(result)).toEqual({ t1: ['a'] });
  });

  it('a baby takes a seat only with their own chair (needsSeat, over 6 months)', () => {
    const baby = (fields: Partial<Guest> = {}): Guest =>
      guest('b1', [], { ageGroup: 'infant', parentIds: ['p1'], ...fields });
    const lap = autoSeat([...couple('p1', 'p2', [1]), baby()], [table('t1', 2, 1)], SETTINGS);
    expect(lap.tables[0]).toMatchObject({ guestIds: ['p1', 'p2', 'b1'], seatsTaken: 2 });
    const chair = [...couple('p1', 'p2', [1]), baby({ needsSeat: true })];
    const withSeat = autoSeat(chair, [table('t1', 2, 1)], { ...SETTINGS, defaultTableCapacity: 3 });
    expect(layout(withSeat)).toEqual({ t1: [], 'auto-1-1': ['p1', 'p2', 'b1'] });
  });

  it('needsSeat means nothing for children and adults: they always take a seat', () => {
    const list = [guest('a', [1], { needsSeat: false }), kid('k', ['a'], { needsSeat: false })];
    expect(autoSeat(list, [table('t1', 2, 1)], SETTINGS).tables[0]).toMatchObject({ seatsTaken: 2 });
  });

  it('a family larger than a table stays unseated with a warning', () => {
    const list = [...couple('p1', 'p2', [1]), kid('k1', ['p1']), kid('k2', ['p1'])];
    const result = autoSeat(list, [], { ...SETTINGS, defaultTableCapacity: 3 });
    expect(result.unseated).toEqual(['p1', 'p2', 'k1', 'k2']);
    expect(result.warnings).toEqual([
      { code: 'groupLargerThanTable', guestIds: ['p1', 'p2', 'k1', 'k2'], seats: 4, capacity: 3 },
    ]);
  });
});

describe('autoSeat: no level (wildcards)', () => {
  const list = () => [
    ...singles('one', 3, [1]),
    guest('two1', [2]),
    ...couple('w1', 'w2', [], { order: 100 }),
    guest('w3', [], { order: 101 }),
    ...couple('f1', 'f2', [], { order: 102 }),
    kid('f3', ['f1'], { order: 103 }),
    kid('f4', ['f1'], { order: 104 }),
    kid('f5', ['f1'], { order: 105 }),
  ];
  const tables = () => [table('t1', 4, 1), table('t2', 4, 2)];

  it('fill-then-group: fill the table with fewest seats left, the rest forms a no-level table', () => {
    expect(layout(autoSeat(list(), tables(), SETTINGS))).toEqual({
      t1: ['one1', 'one2', 'one3', 'w3'],
      t2: ['two1', 'w1', 'w2'],
      'auto-none-1': ['f1', 'f2', 'f3', 'f4', 'f5'],
    });
  });

  it('group-only: wildcards never complete level tables', () => {
    expect(layout(autoSeat(list(), tables(), { ...SETTINGS, wildcardMode: 'group-only' }))).toEqual({
      t1: ['one1', 'one2', 'one3'],
      t2: ['two1'],
      'auto-none-1': ['f1', 'f2', 'f3', 'f4', 'f5', 'w1', 'w2', 'w3'],
    });
  });

  it('fill-only: leftovers go to "no table" with a warning', () => {
    const result = autoSeat(list(), tables(), { ...SETTINGS, wildcardMode: 'fill-only' });
    expect(layout(result)).toEqual({ t1: ['one1', 'one2', 'one3', 'w3'], t2: ['two1', 'w1', 'w2'] });
    expect(result.unseated).toEqual(['f1', 'f2', 'f3', 'f4', 'f5']);
    expect(result.warnings).toEqual([{ code: 'noRoomForWildcard', guestIds: ['f1', 'f2', 'f3', 'f4', 'f5'] }]);
  });

  it('a stored no-level table is used before opening one', () => {
    const result = autoSeat([guest('w', [])], [table('t1', 4, 1), table('t9', 4)], SETTINGS);
    expect(layout(result)).toEqual({ t1: [], t9: ['w'] });
  });
});

describe('autoSeat: pins and capacity', () => {
  it('a pinned guest never moves, and the partner joins them', () => {
    const list = [...couple('p1', 'p2', [1]), guest('a', [1])];
    list[0] = { ...list[0], tableId: 't2', tableLocked: true };
    const result = autoSeat(list, [table('t1', 4, 1), table('t2', 4, 2)], SETTINGS);
    expect(layout(result)).toEqual({ t1: ['a'], t2: ['p1', 'p2'] });
  });

  it('pins may push a table over capacity: warning', () => {
    const pinned = ['a', 'b', 'c'].map(id => guest(id, [1], { tableId: 't1', tableLocked: true }));
    const result = autoSeat(pinned, [table('t1', 2, 1)], SETTINGS);
    expect(layout(result)).toEqual({ t1: ['a', 'b', 'c'] });
    expect(result.warnings).toEqual([{ code: 'overCapacity', tableId: 't1', seatsTaken: 3, capacity: 2 }]);
  });

  it('a pin to a missing table is seated automatically, with a warning', () => {
    const result = autoSeat([guest('a', [1], { tableId: 'gone', tableLocked: true })], [table('t1', 4, 1)], SETTINGS);
    expect(layout(result)).toEqual({ t1: ['a'] });
    expect(result.warnings).toEqual([{ code: 'pinnedTableMissing', guestId: 'a', tableId: 'gone' }]);
  });

  it('stored tables use their own capacity; opened ones the event default', () => {
    const result = autoSeat(singles('a', 8, [1]), [table('t1', 6, 1)], { ...SETTINGS, defaultTableCapacity: 4 });
    expect(result.tables.map(t => [t.tableId, t.capacity, t.seatsTaken])).toEqual([
      ['t1', 6, 6],
      ['auto-1-1', 4, 2],
    ]);
  });

  it('a stored table without a valid capacity uses the default', () => {
    expect(autoSeat([], [table('t1', 0, 1)], SETTINGS).tables[0].capacity).toBe(10);
  });

  it('over the venue limit: "no table" with a warning', () => {
    const list = [...singles('one', 2, [1]), guest('two', [2])];
    const result = autoSeat(list, [], { ...SETTINGS, defaultTableCapacity: 2, maxTables: 1 });
    expect(result.unseated).toEqual(['two']);
    expect(result.warnings).toEqual([{ code: 'maxTablesReached', guestIds: ['two'], maxTables: 1 }]);
  });

  it('opened ids never clash with stored ones', () => {
    const result = autoSeat(singles('a', 2, [1]), [table('auto-1-1', 1, 1, 1)], SETTINGS);
    expect(result.tables.map(t => t.tableId)).toEqual(['auto-1-1', 'auto-1-2']);
  });
});

describe('autoSeat: rows layout (one long table)', () => {
  it('seats nobody: people sit where they like, pins and hosts included', () => {
    const list = [
      ...couple('h1', 'h2', [], { host: true }),
      guest('p', [1], { tableId: 'r1', tableLocked: true }),
      guest('none', []),
    ];
    const result = autoSeat(list, [table('r1', 2)], { ...SETTINGS, tableLayout: 'rows', maxTables: 1 }, new Map());
    expect(result).toEqual({ tables: [], tableOf: new Map(), unseated: [], warnings: [], moves: [] });
  });
});

describe('autoSeat: determinism and stability', () => {
  const list = () => [
    ...singles('one', 9, [1]),
    ...couple('c1', 'c2', [2]),
    guest('d', [1, 2]),
    guest('w', []),
    kid('k', ['c1']),
  ];
  const tables = () => [table('t1', 10, 1), table('t2', 10, 2)];

  it('same input in any order → same output', () => {
    const first = autoSeat(list(), tables(), SETTINGS);
    const shuffled = autoSeat([...list()].reverse(), [...tables()].reverse(), SETTINGS);
    expect(shuffled.tables).toEqual(first.tables);
    expect([...shuffled.tableOf]).toEqual([...first.tableOf]);
  });

  it('keeps a person at a previous table that is still valid', () => {
    const fresh = autoSeat(list(), tables(), SETTINGS);
    expect(fresh.tableOf.get('d')).toBe('t1');
    const previous = new Map([...fresh.tableOf, ['d', 't2']]);
    expect(autoSeat(list(), tables(), SETTINGS, previous).tableOf.get('d')).toBe('t2');
  });

  it('lists who moved since the previous assignment', () => {
    const before = autoSeat(list(), tables(), SETTINGS);
    const changed = list().map(g => (g.id === 'one1' ? { ...g, rsvp: 'declined' as const } : g));
    const after = autoSeat(changed, tables(), SETTINGS, before.tableOf);
    expect(after.moves).toEqual([{ guestId: 'one1', from: 't1', to: null }]);
    expect(autoSeat(list(), tables(), SETTINGS).moves).toEqual([]);
  });
});

describe('autoSeat: hosts (donos da festa)', () => {
  const hostFamily = () => [...couple('h1', 'h2', [], { host: true }), kid('baby', ['h1', 'h2'])];

  it('the hosts and their children get their own table first, whatever the levels', () => {
    const result = autoSeat([...singles('one', 3, [1]), ...hostFamily()], [], SETTINGS);
    expect(result.tables.map(t => [t.tableId, t.forHosts, t.guestIds])).toEqual([
      ['auto-hosts-1', true, ['h1', 'h2', 'baby']],
      ['auto-1-2', false, ['one1', 'one2', 'one3']],
    ]);
  });

  it('a partner without the mark still sits with the host', () => {
    const list = [guest('h1', [], { host: true, partnerId: 'p' }), guest('p', [2], { partnerId: 'h1' })];
    expect(layout(autoSeat(list, [], SETTINGS))).toEqual({ 'auto-hosts-1': ['h1', 'p'] });
  });

  it('nobody else is seated at the hosts table automatically, not even wildcards filling seats', () => {
    const result = autoSeat([...hostFamily(), guest('w', [])], [], SETTINGS);
    expect(layout(result)).toEqual({ 'auto-hosts-1': ['h1', 'h2', 'baby'], 'auto-none-2': ['w'] });
  });

  it('a stored hosts table is used, and a pin can still seat someone else there', () => {
    const stored = { ...table('t1', 10), forHosts: true };
    const list = [...hostFamily(), guest('grandma', [1], { tableId: 't1', tableLocked: true })];
    expect(layout(autoSeat(list, [stored], SETTINGS))).toEqual({ t1: ['grandma', 'h1', 'h2', 'baby'] });
  });

  it('a level table is never taken for the hosts', () => {
    const result = autoSeat(hostFamily(), [table('t1', 10, 1)], SETTINGS);
    expect(layout(result)).toEqual({ t1: [], 'auto-hosts-1': ['h1', 'h2', 'baby'] });
  });
});

describe('autoSeat: staff (vendor crew) sit together', () => {
  const crew = (count: number, fields: Partial<Guest> = {}) =>
    Array.from({ length: count }, (_, index) => guest(`s${index + 1}`, [], { ageGroup: 'staff', ...fields }));

  it('the crew gets its own table, after the guests, whatever their levels', () => {
    const result = autoSeat([...crew(2), guest('w', [])], [], SETTINGS);
    expect(result.tables.map(t => [t.tableId, t.forStaff, t.guestIds])).toEqual([
      ['auto-none-1', false, ['w']],
      ['auto-staff-2', true, ['s1', 's2']],
    ]);
  });

  it('more crew than a table holds opens another staff table; nobody else fills it', () => {
    const result = autoSeat([...crew(3), guest('w', [])], [], { ...SETTINGS, defaultTableCapacity: 2 });
    expect(layout(result)).toEqual({ 'auto-none-1': ['w'], 'auto-staff-2': ['s1', 's2'], 'auto-staff-3': ['s3'] });
  });

  it('a stored staff table is used first, a pinned crew member stays put, and a declined one is left out', () => {
    const stored = { ...table('t1', 10), forStaff: true };
    const list = [...crew(2), guest('s3', [], { ageGroup: 'staff', rsvp: 'declined' })];
    expect(layout(autoSeat(list, [stored], SETTINGS))).toEqual({ t1: ['s1', 's2'] });
    const pinned = [guest('s1', [], { ageGroup: 'staff', tableId: 't2', tableLocked: true })];
    expect(layout(autoSeat(pinned, [stored, table('t2', 4, 1)], SETTINGS))).toEqual({ t1: [], t2: ['s1'] });
  });

  it('over the venue limit the crew has no table, with a warning', () => {
    const result = autoSeat([guest('a', [1]), ...crew(1)], [], { ...SETTINGS, maxTables: 1 });
    expect(result.unseated).toEqual(['s1']);
    expect(result.warnings).toContainEqual({ code: 'maxTablesReached', guestIds: ['s1'], maxTables: 1 });
  });

  it('a staff table is never taken for guests', () => {
    const stored = { ...table('t1', 10), forStaff: true };
    expect(layout(autoSeat([guest('w', [])], [stored], SETTINGS))).toEqual({ t1: [], 'auto-none-1': ['w'] });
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

  it('validates name, capacity and level', () => {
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
