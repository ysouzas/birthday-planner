import { boxOfGuests, familyUnits, groupsById, hostBoxIds, MAX_CANVAS_COORDINATE, unitGroupId } from '@shared/groups';

import type { AffinityGroup, AffinityKind, CanvasPosition, Guest, Id } from '@shared/models';

/** Canvas units (the SVG viewBox), not pixels: the drawing scales to the screen width. */
export const BOX_WIDTH = 200;
const HEADER_HEIGHT = 40;
const ROW_HEIGHT = 22;
const BOTTOM_PADDING = 12;
/** Boxes without a saved place go on a grid of this many columns, this far apart. */
const AUTO_COLUMNS = 3;
const AUTO_STEP_X = BOX_WIDTH + 60;
const AUTO_STEP_Y = 240;
/** Room around the drawing, so a box at the edge is not cut. */
const MARGIN = 24;
/** Longer names are cut with "…" on the canvas (the panel and the list show them whole). */
const MAX_CANVAS_NAME = 24;

/** One family box as drawn and listed. */
export interface BoxView {
  id: Id;
  name: string;
  /** The saved place, or the automatic one. */
  position: CanvasPosition;
  width: number;
  height: number;
  /** Family units in the box (couple, children, adult children; a crew member alone), adults first. */
  units: Guest[][];
  /** Everyone in the box, unit after unit. */
  members: Guest[];
  /** The hosts' box: linked to every box without lines ("liga a todos"). */
  hosts: boolean;
}

/** A line between two boxes, drawn once per pair. */
export interface LineView {
  key: string;
  from: Id;
  to: Id;
  kind: AffinityKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface CanvasBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The place of the n-th box (by order) that has none saved. */
export function autoPosition(index: number): CanvasPosition {
  return { x: (index % AUTO_COLUMNS) * AUTO_STEP_X, y: Math.floor(index / AUTO_COLUMNS) * AUTO_STEP_Y };
}

/** Rows a box draws: the name, the "liga a todos" mark of the hosts' box, then one per person (at least one). */
function boxHeight(members: number, hosts: boolean): number {
  return HEADER_HEIGHT + (hosts ? ROW_HEIGHT : 0) + Math.max(1, members) * ROW_HEIGHT + BOTTOM_PADDING;
}

/** The boxes in their order with their people. Active guests only; who points at a deleted box is in none. */
export function boxViews(groups: readonly AffinityGroup[], guests: readonly Guest[]): BoxView[] {
  const byId = groupsById(groups);
  const units = familyUnits(guests);
  const hostBoxes = hostBoxIds(guests, boxOfGuests(guests, byId));
  return [...byId.values()]
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
    .map((group, index) => {
      const own = units.filter(unit => unitGroupId(unit, byId) === group.id);
      const members = own.flat();
      const hosts = hostBoxes.has(group.id);
      return {
        id: group.id,
        name: group.name,
        position: group.position ?? autoPosition(index),
        width: BOX_WIDTH,
        height: boxHeight(members.length, hosts),
        units: own,
        members,
        hosts,
      };
    });
}

const center = (box: BoxView): CanvasPosition => ({
  x: box.position.x + box.width / 2,
  y: box.position.y + box.height / 2,
});

/** One line per linked pair of drawn boxes (the stronger kind wins if the two sides disagree). */
export function lineViews(boxes: readonly BoxView[], groups: readonly AffinityGroup[]): LineView[] {
  const byId = new Map(boxes.map(box => [box.id, box]));
  const lines = new Map<string, LineView>();
  for (const group of groups) {
    const from = byId.get(group.id);
    for (const link of from ? group.links : []) {
      const to = byId.get(link.groupId);
      if (!from || !to || to.id === from.id) {
        continue;
      }
      const [a, b] = from.id < to.id ? [from, to] : [to, from];
      const key = `${a.id}|${b.id}`;
      if (lines.get(key)?.kind === 'friends') {
        continue;
      }
      const start = center(a);
      const end = center(b);
      lines.set(key, { key, from: a.id, to: b.id, kind: link.kind, x1: start.x, y1: start.y, x2: end.x, y2: end.y });
    }
  }
  return [...lines.values()];
}

/** The rectangle the drawing needs, with a margin; an empty canvas still has the size of one box. */
export function canvasBounds(boxes: readonly BoxView[]): CanvasBounds {
  if (boxes.length === 0) {
    return { x: -MARGIN, y: -MARGIN, width: BOX_WIDTH + 2 * MARGIN, height: boxHeight(0, false) + 2 * MARGIN };
  }
  const left = Math.min(...boxes.map(box => box.position.x));
  const top = Math.min(...boxes.map(box => box.position.y));
  const right = Math.max(...boxes.map(box => box.position.x + box.width));
  const bottom = Math.max(...boxes.map(box => box.position.y + box.height));
  return { x: left - MARGIN, y: top - MARGIN, width: right - left + 2 * MARGIN, height: bottom - top + 2 * MARGIN };
}

/** A place the API accepts: whole canvas units inside the limits. */
export function clampPosition({ x, y }: CanvasPosition): CanvasPosition {
  const clamp = (value: number): number =>
    Math.max(-MAX_CANVAS_COORDINATE, Math.min(MAX_CANVAS_COORDINATE, Math.round(value)));
  return { x: clamp(x), y: clamp(y) };
}

/** A name short enough for a box on the canvas. */
export function canvasName(name: string): string {
  return name.length > MAX_CANVAS_NAME ? `${name.slice(0, MAX_CANVAS_NAME - 1)}…` : name;
}

/** Family units in no box, by list order: what the "add someone" picker offers. */
export function unitsWithoutBox(guests: readonly Guest[], groups: readonly AffinityGroup[]): Guest[][] {
  const byId = groupsById(groups);
  return familyUnits(guests).filter(unit => unitGroupId(unit, byId) === null);
}

/** Y of the n-th text row of a box (0 = the name). */
export const rowY = (row: number): number => HEADER_HEIGHT - ROW_HEIGHT / 2 + row * ROW_HEIGHT - 4;
