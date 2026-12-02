import type { Id } from '@shared/models';

/**
 * The automatic arrangement of the Afinidade drawing: nobody places a box by hand. Deterministic: the same families
 * and lines always give the same drawing, on every device. The drawing keeps the width of the screen and grows
 * downwards as families are added, in three bands:
 *
 * 1. the hosts' box, centred on top (it links to everyone, so it draws no lines);
 * 2. the families with lines: a force simulation pulls linked boxes together and pushes every pair apart, from a few
 *    different starting grids; the try whose lines cross the fewest boxes and other lines wins;
 * 3. the families without any line, in a tidy grid underneath.
 */

/** Free canvas units kept between two boxes: room for the lines and for a finger. */
export const BOX_GAP = 40;
/** Space between the bands (hosts, linked families, families without lines). */
const BAND_GAP = 56;
const ITERATIONS = 300;
const MAX_SEPARATION_PASSES = 400;
/** Extra room over a box width in the distance two linked boxes settle at: room for lines between boxes. */
const IDEAL_SPACE = BOX_GAP * 2;
/** How strongly every box is pulled up, so the drawing fills the width before it grows down. */
const LIFT = 0.12;
/** Boxes farther apart than this many natural distances no longer push each other (no empty ring in the middle). */
const PUSH_REACH = 2;
/** Starting grids tried: walks from this many of the most linked boxes, each on a wide and on a narrower grid. */
const STARTS = 4;
const NARROW_GRID = 0.6;
/** A line running across a box hides it: it costs as much as this many crossings of two lines. */
const BOX_HIT_COST = 4;
/** A line must clear a box it passes by this much to not count as running across it. */
const HIT_MARGIN = 6;
/** Line weights: family pulls hardest, then friends, then acquaintances. */
export const FAMILY_WEIGHT = 1.5;
export const FRIENDS_WEIGHT = 1;
export const ACQUAINTANCES_WEIGHT = 0.5;

export interface LayoutBox {
  id: Id;
  width: number;
  height: number;
  /** The hosts' box: on top, apart from the lines. */
  hosts?: boolean;
}

export interface LayoutLink {
  from: Id;
  to: Id;
  weight: number;
}

/** A placed box: top-left corner and size, in canvas units. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Layout {
  rects: Map<Id, Rect>;
  /** Height of the whole drawing (the width is the one asked for). */
  height: number;
}

interface Point {
  x: number;
  y: number;
}

/** A body of the simulation: a box by its centre. */
interface Body {
  id: Id;
  width: number;
  height: number;
  x: number;
  y: number;
}

type Weights = Map<Id, Map<Id, number>>;

function weightsOf(boxes: readonly LayoutBox[], links: readonly LayoutLink[]): Weights {
  const weights: Weights = new Map(boxes.map(box => [box.id, new Map()]));
  for (const { from, to, weight } of links) {
    const a = weights.get(from);
    const b = weights.get(to);
    if (a && b && from !== to) {
      a.set(to, (a.get(to) ?? 0) + weight);
      b.set(from, (b.get(from) ?? 0) + weight);
    }
  }
  return weights;
}

const totalWeight = (weights: Weights, id: Id): number =>
  [...(weights.get(id)?.values() ?? [])].reduce((sum, weight) => sum + weight, 0);

/** Who is linked to whom, as one list: a walk from `first`, neighbours strongest first, then the next most linked. */
function walkOrder(boxes: readonly LayoutBox[], weights: Weights, first: Id): Id[] {
  const index = new Map(boxes.map((box, at) => [box.id, at]));
  const seen = new Set<Id>();
  const order: Id[] = [];
  let start: Id | undefined = first;
  while (start !== undefined) {
    const queue = [start];
    seen.add(start);
    while (queue.length > 0) {
      const id = queue.shift() as Id;
      order.push(id);
      const next = [...(weights.get(id) ?? new Map<Id, number>()).entries()]
        .filter(([other]) => !seen.has(other))
        .sort(([a, wa], [b, wb]) => wb - wa || (index.get(a) ?? 0) - (index.get(b) ?? 0));
      for (const [other] of next) {
        seen.add(other);
        queue.push(other);
      }
    }
    start = boxes
      .filter(box => !seen.has(box.id))
      .reduce<LayoutBox | undefined>(
        (best, box) => (!best || totalWeight(weights, box.id) > totalWeight(weights, best.id) ? box : best),
        undefined
      )?.id;
  }
  return order;
}

const columnsFor = (boxes: readonly LayoutBox[], width: number): number =>
  Math.max(1, Math.floor((width + BOX_GAP) / (Math.max(...boxes.map(box => box.width)) + BOX_GAP)));

/** Boxes in rows of `columns`, left to right in `order`, each row centred in the width. Centres, from y = 0. */
function gridBodies(boxes: readonly LayoutBox[], order: readonly Id[], width: number, columns: number): Body[] {
  const byId = new Map(boxes.map(box => [box.id, box]));
  const cell = Math.max(...boxes.map(box => box.width)) + BOX_GAP;
  const bodies: Body[] = [];
  let top = 0;
  for (let row = 0; row * columns < order.length; row++) {
    const rowBoxes = order
      .slice(row * columns, (row + 1) * columns)
      .map(id => byId.get(id))
      .filter((box): box is LayoutBox => box !== undefined);
    const offset = Math.max(0, (width - (rowBoxes.length * cell - BOX_GAP)) / 2);
    rowBoxes.forEach((box, column) => {
      bodies.push({ ...box, x: offset + column * cell + box.width / 2, y: top + box.height / 2 });
    });
    top += Math.max(...rowBoxes.map(box => box.height)) + BOX_GAP;
  }
  return bodies;
}

function keepInside(body: Body, width: number): void {
  const half = body.width / 2;
  body.x = width < body.width ? width / 2 : Math.min(width - half, Math.max(half, body.x));
  body.y = Math.max(body.height / 2, body.y);
}

function linkPairs(bodies: readonly Body[], weights: Weights): (readonly [number, number, number])[] {
  const at = new Map(bodies.map((body, index) => [body.id, index]));
  return [...weights.entries()].flatMap(([from, others]) =>
    [...others.entries()]
      .filter(([to]) => from < to && at.has(from) && at.has(to))
      .map(([to, weight]) => [at.get(from) ?? 0, at.get(to) ?? 0, weight] as const)
  );
}

function simulate(bodies: Body[], weights: Weights, width: number): void {
  const ideal = bodies.reduce((sum, body) => sum + body.width, 0) / bodies.length + IDEAL_SPACE;
  const pairs = linkPairs(bodies, weights);
  for (let step = 0; step < ITERATIONS; step++) {
    const temperature = ideal * (1 - step / ITERATIONS) + 1;
    const push = bodies.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        // Two boxes on the same spot are split the same way every time (no randomness).
        const dx = bodies[i].x - bodies[j].x || j - i;
        const dy = bodies[i].y - bodies[j].y || 1;
        const distance = Math.hypot(dx, dy);
        if (distance > PUSH_REACH * ideal) {
          continue;
        }
        const force = (ideal * ideal) / distance;
        push[i].x += (dx / distance) * force;
        push[i].y += (dy / distance) * force;
        push[j].x -= (dx / distance) * force;
        push[j].y -= (dy / distance) * force;
      }
    }
    for (const [i, j, weight] of pairs) {
      const dx = bodies[i].x - bodies[j].x;
      const dy = bodies[i].y - bodies[j].y;
      const distance = Math.hypot(dx, dy) || 1;
      const force = ((distance * distance) / ideal) * weight;
      push[i].x -= (dx / distance) * force;
      push[i].y -= (dy / distance) * force;
      push[j].x += (dx / distance) * force;
      push[j].y += (dy / distance) * force;
    }
    bodies.forEach((body, index) => {
      const move = push[index];
      move.y -= LIFT * (body.y - body.height / 2);
      const length = Math.hypot(move.x, move.y);
      if (length > 0) {
        const stride = Math.min(length, temperature);
        body.x += (move.x / length) * stride;
        body.y += (move.y / length) * stride;
      }
      keepInside(body, width);
    });
  }
}

/** How far two boxes still need to move apart on each axis (both positive = they are too close). */
function overlap(a: Body, b: Body): Point {
  return {
    x: (a.width + b.width) / 2 + BOX_GAP - Math.abs(b.x - a.x),
    y: (a.height + b.height) / 2 + BOX_GAP - Math.abs(b.y - a.y),
  };
}

/** Moves one pair apart: sideways when that is the shorter way and the width allows it, else up and down. */
function separate(a: Body, b: Body, width: number): void {
  const need = overlap(a, b);
  if (need.x < need.y) {
    const side = b.x > a.x || (b.x === a.x && b.id > a.id) ? 1 : -1;
    a.x -= (side * need.x) / 2;
    b.x += (side * need.x) / 2;
    keepInside(a, width);
    keepInside(b, width);
    const left = overlap(a, b);
    if (left.x <= 0 || left.y <= 0) {
      return;
    }
  }
  const [upper, lower] = a.y < b.y || (a.y === b.y && a.id < b.id) ? [a, b] : [b, a];
  const rest = overlap(upper, lower).y;
  const lift = Math.min(rest / 2, upper.y - upper.height / 2);
  upper.y -= lift;
  lower.y += rest - lift;
}

function removeOverlaps(bodies: Body[], width: number): void {
  for (let pass = 0; pass < MAX_SEPARATION_PASSES; pass++) {
    let moved = false;
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const need = overlap(bodies[i], bodies[j]);
        if (need.x > 0 && need.y > 0) {
          separate(bodies[i], bodies[j], width);
          moved = true;
        }
      }
    }
    if (!moved) {
      return;
    }
  }
}

/** The bodies as rects: the top at y = 0 and the whole group centred across the width. */
function toRects(bodies: readonly Body[], width: number): Layout {
  const top = Math.min(...bodies.map(body => body.y - body.height / 2));
  const left = Math.min(...bodies.map(body => body.x - body.width / 2));
  const right = Math.max(...bodies.map(body => body.x + body.width / 2));
  const shift = Math.max(0, (width - (right - left)) / 2) - left;
  const rects = new Map<Id, Rect>(
    bodies.map(body => [
      body.id,
      {
        x: Math.round(body.x - body.width / 2 + shift),
        y: Math.round(body.y - body.height / 2 - top),
        width: body.width,
        height: body.height,
      },
    ])
  );
  return { rects, height: Math.max(...[...rects.values()].map(rect => rect.y + rect.height)) };
}

// ---------------------------------------------------------------------------------------------------------------
// How tangled a drawing is
// ---------------------------------------------------------------------------------------------------------------

/** Whether the segment p→q passes through `rect` (Liang–Barsky clipping). */
function crossesRect(p: Point, q: Point, rect: Rect): boolean {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  let start = 0;
  let end = 1;
  const edges: [number, number][] = [
    [-dx, p.x - rect.x],
    [dx, rect.x + rect.width - p.x],
    [-dy, p.y - rect.y],
    [dy, rect.y + rect.height - p.y],
  ];
  for (const [direction, distance] of edges) {
    if (direction === 0) {
      if (distance < 0) {
        return false;
      }
      continue;
    }
    const at = distance / direction;
    if (direction < 0) {
      start = Math.max(start, at);
    } else {
      end = Math.min(end, at);
    }
    if (start > end) {
      return false;
    }
  }
  return true;
}

const turn = (a: Point, b: Point, c: Point): number => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}

const grow = (rect: Rect, by: number): Rect => ({
  x: rect.x - by,
  y: rect.y - by,
  width: rect.width + 2 * by,
  height: rect.height + 2 * by,
});

/** Lines across boxes (heavily) plus lines crossing each other: lower is cleaner. */
export function tangle(rects: ReadonlyMap<Id, Rect>, pairs: readonly (readonly [Id, Id])[]): number {
  const lines = pairs.flatMap(([a, b]) => {
    const from = rects.get(a);
    const to = rects.get(b);
    return from && to ? [{ a, b, p: centerOf(from), q: centerOf(to) }] : [];
  });
  let cost = 0;
  for (const line of lines) {
    for (const [id, rect] of rects) {
      if (id !== line.a && id !== line.b && crossesRect(line.p, line.q, grow(rect, HIT_MARGIN))) {
        cost += BOX_HIT_COST;
      }
    }
  }
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const [x, y] = [lines[i], lines[j]];
      const shared = x.a === y.a || x.a === y.b || x.b === y.a || x.b === y.b;
      if (!shared && segmentsCross(x.p, x.q, y.p, y.q)) {
        cost += 1;
      }
    }
  }
  return cost;
}

// ---------------------------------------------------------------------------------------------------------------
// The bands
// ---------------------------------------------------------------------------------------------------------------

/** The linked families: several starting grids, each settled by the simulation; the least tangled wins. */
function linkedBand(boxes: readonly LayoutBox[], weights: Weights, width: number): Layout {
  const pairs = [...weights.entries()].flatMap(([from, others]) =>
    [...others.keys()].filter(to => from < to).map(to => [from, to] as const)
  );
  const index = new Map(boxes.map((box, at) => [box.id, at]));
  const starts = [...boxes]
    .sort(
      (a, b) =>
        totalWeight(weights, b.id) - totalWeight(weights, a.id) || (index.get(a.id) ?? 0) - (index.get(b.id) ?? 0)
    )
    .slice(0, STARTS);
  const wide = columnsFor(boxes, width);
  const grids = [...new Set([wide, Math.max(1, Math.ceil(wide * NARROW_GRID))])];
  let best: { layout: Layout; cost: number } | null = null;
  for (const start of starts) {
    for (const columns of grids) {
      const bodies = gridBodies(boxes, walkOrder(boxes, weights, start.id), width, columns);
      simulate(bodies, weights, width);
      removeOverlaps(bodies, width);
      const layout = toRects(bodies, width);
      const cost = tangle(layout.rects, pairs);
      if (!best || cost < best.cost) {
        best = { layout, cost };
      }
    }
  }
  return best?.layout ?? { rects: new Map(), height: 0 };
}

/** Boxes in a plain grid, rows centred, in the given order. */
function gridBand(boxes: readonly LayoutBox[], width: number): Layout {
  return toRows(gridBodies(boxes, ids(boxes), width, columnsFor(boxes, width)), width);
}

const ids = (boxes: readonly LayoutBox[]): Id[] => boxes.map(box => box.id);

/** Grid bodies as rects without re-centring the whole group (each row is centred already). */
function toRows(bodies: readonly Body[], width: number): Layout {
  const rects = new Map<Id, Rect>(
    bodies.map(body => [
      body.id,
      {
        x: Math.round(Math.max(0, Math.min(width - body.width, body.x - body.width / 2))),
        y: Math.round(body.y - body.height / 2),
        width: body.width,
        height: body.height,
      },
    ])
  );
  return { rects, height: Math.max(...[...rects.values()].map(rect => rect.y + rect.height)) };
}

/** Every box placed inside `width`, none overlapping: the hosts on top, the linked families, then the others. */
export function layoutBoxes(boxes: readonly LayoutBox[], links: readonly LayoutLink[], width: number): Layout {
  const weights = weightsOf(
    boxes.filter(box => !box.hosts),
    links
  );
  const linked = (box: LayoutBox): boolean => (weights.get(box.id)?.size ?? 0) > 0;
  const bands = [
    boxes.filter(box => box.hosts === true),
    boxes.filter(box => !box.hosts && linked(box)),
    boxes.filter(box => !box.hosts && !linked(box)),
  ];
  const rects = new Map<Id, Rect>();
  let top = 0;
  bands.forEach((band, at) => {
    if (band.length === 0) {
      return;
    }
    const placed = at === 1 ? linkedBand(band, weights, width) : gridBand(band, width);
    for (const [id, rect] of placed.rects) {
      rects.set(id, { ...rect, y: rect.y + top });
    }
    top += placed.height + BAND_GAP;
  });
  return { rects, height: rects.size === 0 ? 0 : top - BAND_GAP };
}

/** Where the straight line from the centre of `rect` towards `target` leaves the box. */
export function edgePoint(rect: Rect, target: Point): Point {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const dx = target.x - cx;
  const dy = target.y - cy;
  if (dx === 0 && dy === 0) {
    return { x: cx, y: cy };
  }
  const scale = Math.min(
    dx === 0 ? Infinity : rect.width / 2 / Math.abs(dx),
    dy === 0 ? Infinity : rect.height / 2 / Math.abs(dy)
  );
  return { x: cx + dx * Math.min(1, scale), y: cy + dy * Math.min(1, scale) };
}

export const centerOf = (rect: Rect): Point => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2,
});

/** The box under a canvas point, if any. */
export function boxAt(rects: ReadonlyMap<Id, Rect>, point: Point): Id | null {
  for (const [id, rect] of rects) {
    if (point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height) {
      return id;
    }
  }
  return null;
}
