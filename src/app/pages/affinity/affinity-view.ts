import { boxOfGuests, familyUnits, groupsById, hostBoxIds, unitGroupId } from '@shared/groups';

import { ACQUAINTANCES_WEIGHT, FRIENDS_WEIGHT, HOSTS_WEIGHT } from './affinity-layout';

import type { LayoutLink } from './affinity-layout';
import type { AffinityGroup, AffinityKind, Guest, Id } from '@shared/models';

/** Canvas units (the SVG viewBox): one unit is one CSS pixel once the screen is wide enough. */
export const BOX_WIDTH = 180;
const HEADER_HEIGHT = 40;
const ROW_HEIGHT = 22;
const BOTTOM_PADDING = 12;
/** Longer names are cut with "…" on the canvas (the panel and the list show them whole). */
const MAX_CANVAS_NAME = 22;

/** One family box as drawn and listed. */
export interface BoxView {
  id: Id;
  name: string;
  width: number;
  height: number;
  /** Family units in the box (couple, children, adult children; a crew member alone), adults first. */
  units: Guest[][];
  /** Everyone in the box, unit after unit. */
  members: Guest[];
  /** The hosts' box: linked to every box without lines ("liga a todos"). */
  hosts: boolean;
}

/** A line between two boxes, once per pair (the drawing works out where it runs). */
export interface LineView {
  key: string;
  from: Id;
  to: Id;
  kind: AffinityKind;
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
    .map(group => {
      const own = units.filter(unit => unitGroupId(unit, byId) === group.id);
      const members = own.flat();
      const hosts = hostBoxes.has(group.id);
      return {
        id: group.id,
        name: group.name,
        width: BOX_WIDTH,
        height: boxHeight(members.length, hosts),
        units: own,
        members,
        hosts,
      };
    });
}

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
      lines.set(key, { key, from: a.id, to: b.id, kind: link.kind });
    }
  }
  return [...lines.values()];
}

/** What pulls boxes together in the drawing: each line by its kind, and the hosts' box a little to every box. */
export function layoutLinks(boxes: readonly BoxView[], lines: readonly LineView[]): LayoutLink[] {
  const drawn = lines.map(line => ({
    from: line.from,
    to: line.to,
    weight: line.kind === 'friends' ? FRIENDS_WEIGHT : ACQUAINTANCES_WEIGHT,
  }));
  const hosts = boxes
    .filter(box => box.hosts)
    .flatMap(host =>
      boxes.filter(other => other.id !== host.id).map(other => ({ from: host.id, to: other.id, weight: HOSTS_WEIGHT }))
    );
  return [...drawn, ...hosts];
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
