import { seatingView } from '@pages/tables/seating-view';
import { autoSeat } from '@shared/seating';

import { partyTable, smallParty } from '../helpers/seating';
import { guest } from '../helpers/sync';

describe('seatingView', () => {
  it('shows exactly the tables and people autoSeat gives', () => {
    const { guests, tables, event } = smallParty();
    const seating = autoSeat(guests, tables, event);
    const view = seatingView(guests, tables, event);

    expect(view.tables.map(table => [table.id, table.chips.map(chip => chip.id)])).toEqual(
      seating.tables.map(table => [table.tableId, table.guestIds])
    );
    expect(view.unseated.map(chip => chip.id)).toEqual(seating.unseated);
    expect(view.seated).toBe(seating.tableOf.size);
  });

  it('seats the couple with their children, the crew at its own table, and marks pending and babies', () => {
    const { guests, tables, event } = smallParty();
    const view = seatingView(guests, tables, event);
    const [first] = view.tables;

    expect(first).toMatchObject({ id: 't1', stored: true, name: 'Table 1', level: 1, capacity: 4, seatsTaken: 4 });
    expect(first.chips.map(chip => chip.name)).toEqual(['Guest A', 'Guest B', 'Child C', 'Baby D', 'Guest F']);
    expect(first.chips.find(chip => chip.id === 'i1')).toMatchObject({ infant: true, pending: false });
    expect(first.chips.find(chip => chip.id === 'p1')).toMatchObject({ pending: true });
    expect(first.tone).toBe('warn');
    const staff = view.tables.filter(table => table.chips.some(chip => chip.id === 's1'));
    expect(staff.map(table => [table.forStaff, table.chips.length])).toEqual([[true, 1]]);
    expect(view.people).toBe(8);
  });

  it('a table of a level nobody has still gets its block', () => {
    const { guests, tables, event } = smallParty();
    const view = seatingView(guests, [...tables, partyTable('t5', { affinityLevel: 5, order: 5 })], event);
    expect(view.blocks.flatMap(block => (block.kind === 'level' ? [block.level] : []))).toEqual([1, 2, 5]);
  });

  it('groups by the levels in use (numbers only), with people per level and the no-level list', () => {
    const { guests, tables, event } = smallParty();
    const view = seatingView(guests, tables, event);

    // Level 3 has a label on the event but nobody and no table: no block. The crew's table comes last.
    expect(view.blocks.map(block => (block.kind === 'level' ? [block.level, block.people] : block.kind))).toEqual([
      [1, 3],
      [2, 1],
      'staff',
    ]);
    const level2 = view.blocks[1];
    expect(level2.tables.map(table => table.stored)).toEqual([false]);
    expect(level2.tables[0].chips.map(chip => chip.id)).toEqual(['f1', 'n1']);
    expect(view.noLevel.map(chip => chip.id)).toEqual(['n1']);
  });

  it('is bad over capacity, and ok when everyone fits and confirmed', () => {
    const { tables, event } = smallParty();
    const pinned = ['x1', 'x2', 'x3', 'x4', 'x5'].map((id, index) =>
      guest(id, { order: index + 1, rsvp: 'confirmed', affinityLevels: [1], tableId: 't1', tableLocked: true })
    );
    const [over] = seatingView(pinned, tables, event).tables;
    expect(over).toMatchObject({ tone: 'bad', over: 1, fill: 100 });
    expect(over.chips.every(chip => chip.locked)).toBe(true);

    const [fits] = seatingView(pinned.slice(0, 2), tables, event).tables;
    expect(fits).toMatchObject({ tone: 'ok', over: 0, fill: 50 });
  });

  it('rows: no tables or seats, only the people who come and the rows they need', () => {
    const { guests, tables, event } = smallParty();
    const view = seatingView(guests, tables, { ...event, tableLayout: 'rows' });
    expect(view).toMatchObject({ blocks: [], tables: [], unseated: [], noLevel: [], seated: 0, warnings: [] });
    expect(view.people).toBe(8);
    expect(view.usedTables).toBe(2);
  });

  it('rows: an infant needs a seat only when infants take a seat', () => {
    const { guests, tables, event } = smallParty();
    const rows = { ...event, tableLayout: 'rows' as const, defaultTableCapacity: 3 };
    expect(seatingView(guests, tables, rows).usedTables).toBe(3);
    expect(seatingView(guests, tables, { ...rows, infantTakesSeat: true, defaultTableCapacity: 4 }).usedTables).toBe(2);
    expect(seatingView(guests, tables, { ...rows, defaultTableCapacity: 7 }).usedTables).toBe(1);
    expect(seatingView(guests, tables, { ...rows, infantTakesSeat: true, defaultTableCapacity: 7 }).usedTables).toBe(2);
  });
});
