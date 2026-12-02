import type { Id } from '@shared/models';

/**
 * The automatic arrangement of the Afinidade drawing: nobody places a box by hand. Families with lines between them
 * end up close together, no two boxes overlap, and the drawing keeps the width of the screen and grows downwards as
 * families are added. Deterministic: the same families and lines always give the same drawing, on every device.
 *
 * How: the boxes start on a grid in the order of who is linked to whom (a breadth-first walk from the most linked
 * box), then a force simulation pulls linked boxes together and pushes every pair apart, inside the width and lifted
 * towards the top; a last pass pushes apart any boxes that still overlap.
 */

/** Free canvas units kept between two boxes: room for the lines and for a finger. */
export const BOX_GAP = 40;
const ITERATIONS = 300;
const MAX_SEPARATION_PASSES = 400;
/** Extra room over a box width in the distance two linked boxes settle at. */
const IDEAL_SPACE = BOX_GAP * 1.5;
/** How strongly every box is pulled up, so the drawing fills the width before it grows down. */
const LIFT = 0.12;
/** Boxes farther apart than this many natural distances no longer push each other (no empty ring in the middle). */
const PUSH_REACH = 2;
/** Line weights: friends pull harder than acquaintances; the hosts' box pulls everyone a little (it links to all). */
export const FRIENDS_WEIGHT = 1;
export const ACQUAINTANCES_WEIGHT = 0.5;
export const HOSTS_WEIGHT = 0.15;

export interface LayoutBox {
  id: Id;
  width: number;
  height: number;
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

/** A body of the simulation: a box by its centre. */
interface Body {
  id: Id;
  width: number;
  height: number;
  x: number;
  y: number;
}

function weightsOf(boxes: readonly LayoutBox[], links: readonly LayoutLink[]): Map<Id, Map<Id, number>> {
  const weights = new Map<Id, Map<Id, number>>(boxes.map(box => [box.id, new Map()]));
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

/** Who is linked to whom, as one list: each walk starts at the most linked box left, neighbours strongest first. */
function seedOrder(boxes: readonly LayoutBox[], weights: Map<Id, Map<Id, number>>): Id[] {
  const index = new Map(boxes.map((box, at) => [box.id, at]));
  const total = (id: Id): number => [...(weights.get(id)?.values() ?? [])].reduce((sum, weight) => sum + weight, 0);
  const seen = new Set<Id>();
  const order: Id[] = [];
  while (order.length < boxes.length) {
    const start = boxes
      .filter(box => !seen.has(box.id))
      .reduce((best, box) => (total(box.id) > total(best.id) ? box : best));
    const queue = [start.id];
    seen.add(start.id);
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
  }
  return order;
}

/** The starting grid, rows filled left to right in the seed order, centred in the width. */
function seedBodies(boxes: readonly LayoutBox[], order: readonly Id[], width: number): Body[] {
  const byId = new Map(boxes.map(box => [box.id, box]));
  const cell = Math.max(...boxes.map(box => box.width)) + BOX_GAP;
  const columns = Math.max(1, Math.floor((width + BOX_GAP) / cell));
  const offset = Math.max(0, (width - (Math.min(columns, boxes.length) * cell - BOX_GAP)) / 2);
  const bodies: Body[] = [];
  let top = 0;
  for (let row = 0; row * columns < order.length; row++) {
    const ids = order.slice(row * columns, (row + 1) * columns);
    const rowBoxes = ids.map(id => byId.get(id)).filter((box): box is LayoutBox => box !== undefined);
    const rowHeight = Math.max(...rowBoxes.map(box => box.height));
    rowBoxes.forEach((box, column) => {
      bodies.push({ ...box, x: offset + column * cell + box.width / 2, y: top + box.height / 2 });
    });
    top += rowHeight + BOX_GAP;
  }
  return bodies;
}

function keepInside(body: Body, width: number): void {
  const half = body.width / 2;
  body.x = width < body.width ? width / 2 : Math.min(width - half, Math.max(half, body.x));
  body.y = Math.max(body.height / 2, body.y);
}

function simulate(bodies: Body[], weights: Map<Id, Map<Id, number>>, width: number): void {
  const at = new Map(bodies.map((body, index) => [body.id, index]));
  // Boxes are wider than tall: the natural distance is a box width and a half gap more, so two linked boxes settle
  // side by side with room for the line, and the last pass has little left to fix.
  const ideal = bodies.reduce((sum, body) => sum + body.width, 0) / bodies.length + IDEAL_SPACE;
  const pairs = [...weights.entries()].flatMap(([from, others]) =>
    [...others.entries()]
      .filter(([to]) => from < to)
      .map(([to, weight]) => [at.get(from) ?? 0, at.get(to) ?? 0, weight] as const)
  );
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
function overlap(a: Body, b: Body): { x: number; y: number } {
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

/** Every box placed inside `width`, linked boxes close, none overlapping; the top row at y = 0, centred across. */
export function layoutBoxes(boxes: readonly LayoutBox[], links: readonly LayoutLink[], width: number): Layout {
  if (boxes.length === 0) {
    return { rects: new Map(), height: 0 };
  }
  const weights = weightsOf(boxes, links);
  const bodies = seedBodies(boxes, seedOrder(boxes, weights), width);
  simulate(bodies, weights, width);
  removeOverlaps(bodies, width);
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
  const height = Math.max(...[...rects.values()].map(rect => rect.y + rect.height));
  return { rects, height };
}

/** Where the straight line from the centre of `rect` towards `target` leaves the box. */
export function edgePoint(rect: Rect, target: { x: number; y: number }): { x: number; y: number } {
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

export const centerOf = (rect: Rect): { x: number; y: number } => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2,
});

/** The box under a canvas point, if any. */
export function boxAt(rects: ReadonlyMap<Id, Rect>, point: { x: number; y: number }): Id | null {
  for (const [id, rect] of rects) {
    if (point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height) {
      return id;
    }
  }
  return null;
}
