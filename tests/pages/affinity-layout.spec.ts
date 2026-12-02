import { BOX_GAP, boxAt, edgePoint, layoutBoxes, tangle } from '@pages/affinity/affinity-layout';

import type { LayoutBox, LayoutLink, Rect } from '@pages/affinity/affinity-layout';

const box = (id: string, height = 100, width = 180): LayoutBox => ({ id, width, height });
const friends = (from: string, to: string): LayoutLink => ({ from, to, weight: 1 });

/** Every pair keeps at least the gap between them, on one axis or the other. */
function apart(a: Rect, b: Rect): boolean {
  return (
    a.x + a.width + BOX_GAP <= b.x + 1 ||
    b.x + b.width + BOX_GAP <= a.x + 1 ||
    a.y + a.height + BOX_GAP <= b.y + 1 ||
    b.y + b.height + BOX_GAP <= a.y + 1
  );
}

const centre = (rect: Rect) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
const distance = (a: Rect, b: Rect) => Math.hypot(centre(a).x - centre(b).x, centre(a).y - centre(b).y);

/** Thirty families of different sizes in five groups of friends, plus a few loose ones. */
function bigParty(): { boxes: LayoutBox[]; links: LayoutLink[] } {
  const boxes = Array.from({ length: 30 }, (_, n) => box(`f${n}`, 74 + (n % 5) * 22));
  const links = boxes.flatMap((_, n) => (n < 25 && n % 5 !== 4 ? [friends(`f${n}`, `f${n + 1}`)] : []));
  return { boxes, links };
}

describe('affinity layout', () => {
  it('places nothing when there is no box', () => {
    expect(layoutBoxes([], [], 900)).toEqual({ rects: new Map(), height: 0 });
  });

  it('keeps every box inside the width, none overlapping, the drawing starting at the top', () => {
    const { boxes, links } = bigParty();
    const { rects, height } = layoutBoxes(boxes, links, 900);
    const placed = [...rects.values()];
    expect(placed).toHaveLength(30);
    for (const rect of placed) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(900);
    }
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        expect(apart(placed[i], placed[j])).toBe(true);
      }
    }
    expect(Math.min(...placed.map(rect => rect.y))).toBe(0);
    expect(height).toBe(Math.max(...placed.map(rect => rect.y + rect.height)));
  });

  it('grows down, not wider, as families are added', () => {
    const { boxes, links } = bigParty();
    const few = layoutBoxes(boxes.slice(0, 6), links, 900);
    const many = layoutBoxes(boxes, links, 900);
    expect(many.height).toBeGreaterThan(few.height);
    expect(Math.max(...[...many.rects.values()].map(rect => rect.x + rect.width))).toBeLessThanOrEqual(900);
  });

  it('brings linked families closer than families with no line', () => {
    const { boxes, links } = bigParty();
    const { rects } = layoutBoxes(boxes, links, 900);
    const get = (id: string) => rects.get(id) as Rect;
    const linked = links.map(link => distance(get(link.from), get(link.to)));
    const strangers = [
      ['f0', 'f12'],
      ['f3', 'f21'],
      ['f7', 'f18'],
      ['f10', 'f24'],
    ].map(([a, b]) => distance(get(a), get(b)));
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    expect(mean(linked)).toBeLessThan(mean(strangers));
  });

  it('is the same drawing every time for the same families and lines', () => {
    const { boxes, links } = bigParty();
    expect(layoutBoxes(boxes, links, 900)).toEqual(layoutBoxes(boxes, links, 900));
  });

  it('on a narrow screen, one column when two boxes do not fit', () => {
    const { rects } = layoutBoxes([box('a'), box('b'), box('c')], [friends('a', 'b')], 200);
    const placed = [...rects.values()];
    // One box per row: only 20 units of play sideways.
    expect(Math.max(...placed.map(rect => rect.x)) - Math.min(...placed.map(rect => rect.x))).toBeLessThanOrEqual(20);
    expect(placed.every((rect, i) => placed.every((other, j) => i === j || apart(rect, other)))).toBe(true);
  });

  it('a line leaves a box at its edge, towards the other box', () => {
    const rect = { x: 0, y: 0, width: 200, height: 100 };
    expect(edgePoint(rect, { x: 500, y: 50 })).toEqual({ x: 200, y: 50 });
    expect(edgePoint(rect, { x: 100, y: -300 })).toEqual({ x: 100, y: 0 });
    expect(edgePoint(rect, { x: 100, y: 50 })).toEqual({ x: 100, y: 50 });
  });

  it('three bands: the hosts’ box on top, the linked families, the families without lines underneath', () => {
    const { boxes, links } = bigParty();
    const hosts = { ...box('hosts', 80), hosts: true };
    const { rects } = layoutBoxes([...boxes, hosts], [...links, friends('hosts', 'f0')], 900);
    const get = (id: string) => rects.get(id) as Rect;
    const linked = boxes.filter((_, n) => n < 25).map(b => get(b.id));
    const loose = boxes.filter((_, n) => n >= 26).map(b => get(b.id));
    expect(get('hosts').y).toBe(0);
    expect(Math.abs(centre(get('hosts')).x - 450)).toBeLessThanOrEqual(1);
    expect(Math.min(...linked.map(rect => rect.y))).toBeGreaterThan(get('hosts').y + get('hosts').height);
    const linkedBottom = Math.max(...linked.map(rect => rect.y + rect.height));
    expect(Math.min(...loose.map(rect => rect.y))).toBeGreaterThan(linkedBottom);
    // The five families without lines sit in tidy rows: four fit across 900 units, so two rows.
    expect(new Set(loose.map(rect => rect.y)).size).toBe(2);
  });

  it('counts lines running across boxes, and lines crossing each other', () => {
    const rects = new Map([
      ['a', { x: 0, y: 0, width: 100, height: 50 }],
      ['b', { x: 400, y: 0, width: 100, height: 50 }],
      ['c', { x: 200, y: 0, width: 100, height: 50 }],
      ['d', { x: 200, y: -300, width: 100, height: 50 }],
      ['e', { x: 200, y: 300, width: 100, height: 50 }],
    ]);
    // a—b runs across c (4); d—e crosses a—b (1) and runs across c too (4).
    expect(tangle(rects, [['a', 'b']])).toBe(4);
    expect(
      tangle(rects, [
        ['a', 'b'],
        ['d', 'e'],
      ])
    ).toBe(9);
    expect(tangle(rects, [['a', 'c']])).toBe(0);
  });

  it('finds the box under a point', () => {
    const rects = new Map([
      ['a', { x: 0, y: 0, width: 100, height: 50 }],
      ['b', { x: 200, y: 0, width: 100, height: 50 }],
    ]);
    expect(boxAt(rects, { x: 250, y: 25 })).toBe('b');
    expect(boxAt(rects, { x: 150, y: 25 })).toBeNull();
  });
});
