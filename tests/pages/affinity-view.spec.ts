import { ACQUAINTANCES_WEIGHT, FAMILY_WEIGHT, FRIENDS_WEIGHT } from '@pages/affinity/affinity-layout';
import {
  BOX_WIDTH,
  boxViews,
  canvasName,
  layoutLinks,
  lineViews,
  unitsWithoutBox,
} from '@pages/affinity/affinity-view';

import { groupList, guestList } from '../helpers/guests';
import { affinityGroup } from '../helpers/sync';

const ids = (units: { id: string }[][]) => units.map(unit => unit.map(member => member.id));

describe('affinity view helpers', () => {
  it('lists each box in order with its family units, the whole unit sharing the box', () => {
    const boxes = boxViews(groupList(), guestList());
    expect(boxes.map(box => [box.id, box.name, ids(box.units)])).toEqual([
      ['f1', 'Família A', [['a', 'b', 'c']]],
      ['f2', 'Família B', [['d', 'e', 'f']]],
    ]);
    expect(boxes[0].members.map(member => member.name)).toEqual(['Guest A', 'Guest B', 'Child C']);
    expect(boxes[0]).toMatchObject({ width: BOX_WIDTH, hosts: false });
  });

  it('marks the hosts’ box and makes room for the mark; deleted boxes are not drawn', () => {
    const guests = guestList().map(g => (g.id === 'd' ? { ...g, host: true } : g));
    const groups = [...groupList(), affinityGroup('gone', { deletedAt: '2026-11-02T10:00:00.000Z' })];
    const boxes = boxViews(groups, guests);
    expect(boxes.map(box => [box.id, box.hosts])).toEqual([
      ['f1', false],
      ['f2', true],
    ]);
    expect(boxes[1].height).toBeGreaterThan(boxes[0].height);
  });

  it('draws one line per linked pair, the stronger kind winning', () => {
    const groups = [
      affinityGroup('f1', { order: 1, links: [{ groupId: 'f2', kind: 'acquaintances' }] }),
      affinityGroup('f2', { order: 2, links: [{ groupId: 'f1', kind: 'friends' }] }),
      affinityGroup('f3', { order: 3, links: [{ groupId: 'missing', kind: 'friends' }] }),
    ];
    const boxes = boxViews(groups, []);
    const [line, ...others] = lineViews(boxes, groups);
    expect(others).toEqual([]);
    expect(line).toEqual({ key: 'f1|f2', from: 'f1', to: 'f2', kind: 'friends' });
  });

  it('a family line wins over friends when the two sides disagree, and pulls the hardest', () => {
    const groups = [
      affinityGroup('f1', { order: 1, links: [{ groupId: 'f2', kind: 'friends' }] }),
      affinityGroup('f2', { order: 2, links: [{ groupId: 'f1', kind: 'family' }] }),
    ];
    const lines = lineViews(boxViews(groups, []), groups);
    expect(lines.map(line => line.kind)).toEqual(['family']);
    expect(layoutLinks(lines)).toEqual([{ from: 'f1', to: 'f2', weight: FAMILY_WEIGHT }]);
    expect(FAMILY_WEIGHT).toBeGreaterThan(FRIENDS_WEIGHT);
  });

  it('a saved place is ignored: the drawing arranges itself', () => {
    const [box] = boxViews([affinityGroup('x', { position: { x: 500, y: -40 } })], []);
    expect(box).not.toHaveProperty('position');
  });

  it('pulls by the kind of each line; the hosts’ box draws none (it sits apart, on top)', () => {
    const guests = guestList().map(g => (g.id === 'd' ? { ...g, host: true } : g));
    const groups = [
      affinityGroup('f1', { order: 1, links: [{ groupId: 'f3', kind: 'acquaintances' }] }),
      affinityGroup('f2', { order: 2 }),
      affinityGroup('f3', {
        order: 3,
        links: [
          { groupId: 'f1', kind: 'acquaintances' },
          { groupId: 'f4', kind: 'friends' },
        ],
      }),
      affinityGroup('f4', { order: 4, links: [{ groupId: 'f3', kind: 'friends' }] }),
    ];
    const boxes = boxViews(groups, guests);
    expect(layoutLinks(lineViews(boxes, groups))).toEqual([
      { from: 'f1', to: 'f3', weight: ACQUAINTANCES_WEIGHT },
      { from: 'f3', to: 'f4', weight: FRIENDS_WEIGHT },
    ]);
  });

  it('cuts long names on the canvas only', () => {
    expect(canvasName('Família A')).toBe('Família A');
    expect(canvasName('x'.repeat(40))).toHaveLength(22);
    expect(canvasName('x'.repeat(40)).endsWith('…')).toBe(true);
  });

  it('offers the family units in no box, the crew one by one', () => {
    expect(ids(unitsWithoutBox(guestList(), groupList()))).toEqual([['g'], ['s']]);
    expect(ids(unitsWithoutBox(guestList(), [])).length).toBe(4);
  });
});
