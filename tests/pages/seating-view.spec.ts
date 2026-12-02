import { seatingView } from '@pages/tables/seating-view';
import { autoSeat } from '@shared/seating';

import { smallParty } from '../helpers/seating';
import { guest } from '../helpers/sync';

describe('seatingView', () => {
  it('shows exactly the tables and people autoSeat gives', () => {
    const { guests, groups, tables, event } = smallParty();
    const seating = autoSeat(guests, groups, tables, event);
    const view = seatingView(guests, groups, tables, event);

    expect(view.tables.map(table => [table.id, table.chips.map(chip => chip.id)])).toEqual(
      seating.tables.map(table => [table.tableId, table.guestIds])
    );
    expect(view.unseated.map(chip => chip.id)).toEqual(seating.unseated);
    expect(view.seated).toBe(seating.tableOf.size);
  });

  it('seats the couple with their children, the crew at its own table, and marks pending and babies', () => {
    const { guests, groups, tables, event } = smallParty();
    const view = seatingView(guests, groups, tables, event);
    const [first] = view.tables;

    expect(first).toMatchObject({ id: 't1', stored: true, name: 'Table 1', capacity: 4, seatsTaken: 4 });
    expect(first.chips.map(chip => chip.name)).toEqual(['Guest A', 'Guest B', 'Child C', 'Baby D', 'Guest F']);
    expect(first.chips.find(chip => chip.id === 'i1')).toMatchObject({ infant: true, pending: false });
    expect(first.chips.find(chip => chip.id === 'p1')).toMatchObject({ pending: true });
    expect(first.tone).toBe('warn');
    const staff = view.tables.filter(table => table.chips.some(chip => chip.id === 's1'));
    expect(staff.map(table => [table.forStaff, table.chips.length])).toEqual([[true, 1]]);
    expect(view.people).toBe(8);
  });

  it('names the families at each table and flags who has no line to anyone else there', () => {
    const { guests, groups, tables, event } = smallParty();
    const view = seatingView(guests, groups, tables, event);
    expect(view.tables.map(table => [table.id, table.families])).toEqual([
      ['t1', ['Família A']],
      ['auto-guests-1', ['Família B']],
      ['auto-staff-2', []],
    ]);
    const unlinked = view.tables.flatMap(table => table.chips.filter(chip => chip.unlinked).map(chip => chip.id));
    expect(unlinked).toEqual(['f1', 'n1']);
    expect(view.noFamily.map(chip => chip.id)).toEqual(['n1']);
  });

  it('groups the people of each table by family box, the ones in no box last; a table with no box stays a list', () => {
    const { guests, groups, tables, event } = smallParty();
    const view = seatingView(guests, groups, tables, event);
    expect(
      view.tables.map(table => [table.id, table.groups.map(f => [f.boxId, f.name, f.chips.map(c => c.id)])])
    ).toEqual([
      ['t1', [['f1', 'Família A', ['a1', 'a2', 'c1', 'i1', 'p1']]]],
      [
        'auto-guests-1',
        [
          ['f2', 'Família B', ['f1']],
          [null, null, ['n1']],
        ],
      ],
      ['auto-staff-2', []],
    ]);
  });

  it('groups the tables: the families, then the staff; tables where nobody is in a family apart', () => {
    const { guests, groups, tables, event } = smallParty();
    const blocks = (view: ReturnType<typeof seatingView>) =>
      view.blocks.map(block => [block.kind, block.tables.map(table => table.id)]);
    expect(blocks(seatingView(guests, groups, tables, event))).toEqual([
      ['guests', ['t1', 'auto-guests-1']],
      ['staff', ['auto-staff-2']],
    ]);
    expect(blocks(seatingView(guests, [], tables, event))).toEqual([
      ['guests', []],
      ['noFamily', ['t1', 'auto-none-1']],
      ['staff', ['auto-staff-2']],
    ]);
  });

  it('the hosts’ family has its own block first and is never listed as in no family', () => {
    const party = smallParty();
    const guests = party.guests.map(g => (g.id === 'n1' ? { ...g, host: true } : g));
    const view = seatingView(guests, party.groups, party.tables, party.event);
    expect(view.blocks[0]).toMatchObject({ kind: 'hosts' });
    expect(view.noFamily).toEqual([]);
  });

  it('is bad over capacity, and ok when everyone fits and confirmed', () => {
    const { tables, event } = smallParty();
    const pinned = ['x1', 'x2', 'x3', 'x4', 'x5'].map((id, index) =>
      guest(id, { order: index + 1, rsvp: 'confirmed', tableId: 't1', tableLocked: true })
    );
    const [over] = seatingView(pinned, [], tables, event).tables;
    expect(over).toMatchObject({ tone: 'bad', over: 1, fill: 100 });
    expect(over.chips.every(chip => chip.locked)).toBe(true);

    const [fits] = seatingView(pinned.slice(0, 2), [], tables, event).tables;
    expect(fits).toMatchObject({ tone: 'ok', over: 0, fill: 50 });
  });

  it('free seating: no tables or seats, only the people who come and the chairs they need', () => {
    const { guests, groups, tables, event } = smallParty();
    const view = seatingView(guests, groups, tables, { ...event, tableLayout: 'rows' });
    expect(view).toMatchObject({ blocks: [], tables: [], unseated: [], noFamily: [], seated: 0, warnings: [] });
    expect(view).toMatchObject({ people: 8, seats: 7, usedTables: 0 });
  });

  it('free seating: a baby needs a chair only with needsSeat', () => {
    const { guests, groups, tables, event } = smallParty();
    const withChair = guests.map(member => (member.id === 'i1' ? { ...member, needsSeat: true } : member));
    expect(seatingView(withChair, groups, tables, { ...event, tableLayout: 'rows' }).seats).toBe(8);
  });

  it('assigned seats: the chairs taken at the tables', () => {
    const { guests, groups, tables, event } = smallParty();
    const view = seatingView(guests, groups, tables, event);
    expect(view.seats).toBe(view.tables.reduce((sum, table) => sum + table.seatsTaken, 0));
  });
});
