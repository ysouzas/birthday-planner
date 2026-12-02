import {
  autoPosition,
  BOX_WIDTH,
  boxViews,
  canvasBounds,
  canvasName,
  clampPosition,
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

  it('places boxes without a saved place on a grid, and keeps the saved ones', () => {
    const groups = [
      affinityGroup('x', { order: 1, position: { x: 500, y: -40 } }),
      affinityGroup('y', { order: 2 }),
      affinityGroup('z', { order: 3 }),
    ];
    expect(boxViews(groups, []).map(box => box.position)).toEqual([
      { x: 500, y: -40 },
      autoPosition(1),
      autoPosition(2),
    ]);
    expect(autoPosition(3)).toEqual({ x: 0, y: autoPosition(3).y });
    expect(autoPosition(3).y).toBeGreaterThan(0);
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

  it('draws one line per linked pair, between the box centres, the stronger kind winning', () => {
    const groups = [
      affinityGroup('f1', { order: 1, position: { x: 0, y: 0 }, links: [{ groupId: 'f2', kind: 'acquaintances' }] }),
      affinityGroup('f2', { order: 2, position: { x: 400, y: 0 }, links: [{ groupId: 'f1', kind: 'friends' }] }),
      affinityGroup('f3', { order: 3, links: [{ groupId: 'missing', kind: 'friends' }] }),
    ];
    const boxes = boxViews(groups, []);
    const [line, ...others] = lineViews(boxes, groups);
    expect(others).toEqual([]);
    expect(line).toMatchObject({ key: 'f1|f2', from: 'f1', to: 'f2', kind: 'friends' });
    expect(line.x1).toBe(BOX_WIDTH / 2);
    expect(line.x2).toBe(400 + BOX_WIDTH / 2);
    expect(line.y1).toBe(line.y2);
  });

  it('frames the drawing with a margin, also when there is no box', () => {
    const boxes = boxViews([affinityGroup('x', { position: { x: 100, y: 50 } })], []);
    const bounds = canvasBounds(boxes);
    expect(bounds.x).toBeLessThan(100);
    expect(bounds.y).toBeLessThan(50);
    expect(bounds.width).toBeGreaterThan(BOX_WIDTH);
    expect(canvasBounds([]).width).toBeGreaterThan(BOX_WIDTH);
  });

  it('keeps a dragged place whole and inside the limits the API accepts', () => {
    expect(clampPosition({ x: 10.6, y: -3.2 })).toEqual({ x: 11, y: -3 });
    expect(clampPosition({ x: 1e9, y: -1e9 })).toEqual({ x: 100_000, y: -100_000 });
  });

  it('cuts long names on the canvas only', () => {
    expect(canvasName('Família A')).toBe('Família A');
    expect(canvasName('x'.repeat(40))).toHaveLength(24);
    expect(canvasName('x'.repeat(40)).endsWith('…')).toBe(true);
  });

  it('offers the family units in no box, the crew one by one', () => {
    expect(ids(unitsWithoutBox(guestList(), groupList()))).toEqual([['g'], ['s']]);
    expect(ids(unitsWithoutBox(guestList(), [])).length).toBe(4);
  });
});
