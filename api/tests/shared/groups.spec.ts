import { describe, expect, it } from 'vitest';

import {
  affinityGraph,
  boxOfGuests,
  CLOSENESS_RANK,
  familyOf,
  groupsById,
  hostBoxIds,
  linkChangeReader,
  linkGroups,
  linksReader,
  relinkGroup,
  sanitizeGroupPatch,
  unitGroupId,
  unlinkGroup,
} from '../../src/shared/groups.js';
import type { AffinityGroup, Guest } from '../../src/shared/models.js';

const base = { eventId: 'party-1', updatedAt: '2026-11-01T10:00:00.000Z', updatedBy: 'Tester' };

let nextOrder = 1;
const guest = (id: string, fields: Partial<Guest> = {}): Guest => ({
  ...base,
  id,
  order: nextOrder++,
  name: `Guest ${id}`,
  ageGroup: 'adult',
  rsvp: 'confirmed',
  affinityLevels: [],
  ...fields,
});

const box = (id: string, fields: Partial<AffinityGroup> = {}): AffinityGroup => ({
  ...base,
  id,
  name: `Família ${id}`,
  order: 1,
  links: [],
  ...fields,
});

describe('who is in which box', () => {
  it('the family unit shares the box of its first member that has one', () => {
    const groups = groupsById([box('f1'), box('f2', { deletedAt: base.updatedAt })]);
    const guests = [
      guest('a', { partnerId: 'b' }),
      guest('b', { partnerId: 'a', groupId: 'f1' }),
      guest('k', { ageGroup: 'child', parentIds: ['a', 'b'] }),
      guest('d', { parentIds: ['a'] }),
      guest('x', { groupId: 'f2' }),
      guest('s', { ageGroup: 'staff', groupId: 'f1' }),
      guest('t', { ageGroup: 'staff' }),
    ];
    const boxOf = boxOfGuests(guests, groups);
    expect(Object.fromEntries(boxOf)).toEqual({ a: 'f1', b: 'f1', k: 'f1', d: 'f1', s: 'f1' });
    expect(unitGroupId(guests.slice(4, 5), groups)).toBeNull();
  });

  it('answers the whole family of a guest, the crew alone', () => {
    const guests = [guest('a'), guest('k', { ageGroup: 'child', parentIds: ['a'] }), guest('s', { ageGroup: 'staff' })];
    expect(familyOf('k', guests).map(g => g.id)).toEqual(['a', 'k']);
    expect(familyOf('s', guests).map(g => g.id)).toEqual(['s']);
    expect(familyOf('zz', guests)).toEqual([]);
  });

  it('a box with a host is the hosts box', () => {
    const groups = groupsById([box('f1'), box('f2')]);
    const guests = [guest('a', { host: true, groupId: 'f1' }), guest('b', { groupId: 'f2' })];
    expect([...hostBoxIds(guests, boxOfGuests(guests, groups))]).toEqual(['f1']);
  });
});

describe('affinityGraph', () => {
  const groups = groupsById([
    box('f1', { links: [{ groupId: 'f2', kind: 'friends' }] }),
    box('f2', {
      links: [
        { groupId: 'f1', kind: 'friends' },
        { groupId: 'f3', kind: 'acquaintances' },
      ],
    }),
    box('f3', { links: [{ groupId: 'f2', kind: 'friends' }] }),
    box('f4'),
    box('gone', { deletedAt: base.updatedAt, links: [{ groupId: 'f4', kind: 'friends' }] }),
  ]);

  it('a family line is the closest after the same box', () => {
    const graph = affinityGraph(
      groupsById([
        box('f1', { links: [{ groupId: 'f2', kind: 'family' }] }),
        box('f2', { links: [{ groupId: 'f1', kind: 'friends' }] }),
      ])
    );
    // The two sides disagree: the stronger kind, family, wins.
    expect(graph.closeness('f1', 'f2')).toBe('family');
    expect(CLOSENESS_RANK.same > CLOSENESS_RANK.family).toBe(true);
    expect(CLOSENESS_RANK.family > CLOSENESS_RANK.friends).toBe(true);
  });

  it('same box > friends > acquaintances > none', () => {
    const graph = affinityGraph(groups);
    expect(graph.closeness('f1', 'f1')).toBe('same');
    expect(graph.closeness('f1', 'f2')).toBe('friends');
    expect(graph.closeness('f1', 'f3')).toBe('none');
    expect(graph.closeness('f1', null)).toBe('none');
    expect(graph.closeness('gone', 'f4')).toBe('none');
    expect(CLOSENESS_RANK.same > CLOSENESS_RANK.friends).toBe(true);
    expect(CLOSENESS_RANK.friends > CLOSENESS_RANK.acquaintances).toBe(true);
    expect(CLOSENESS_RANK.acquaintances > CLOSENESS_RANK.none).toBe(true);
  });

  it('reads a line from either side; on bad data the stronger kind wins', () => {
    expect(affinityGraph(groups).closeness('f3', 'f2')).toBe('friends');
  });

  it('the hosts box is a friend of every box', () => {
    const graph = affinityGraph(groups, new Set(['f4']));
    expect([graph.closeness('f4', 'f1'), graph.closeness('f3', 'f4'), graph.closeness('f4', null)]).toEqual([
      'friends',
      'friends',
      'none',
    ]);
  });
});

describe('lines', () => {
  it('draws, changes and removes a line on both boxes', () => {
    const byId = groupsById([box('f1'), box('f2', { links: [{ groupId: 'f3', kind: 'friends' }] }), box('f3')]);
    const drawn = linkGroups('f1', { groupId: 'f2', kind: 'acquaintances' }, byId);
    expect(drawn.issues).toEqual([]);
    expect(drawn.docs.map(doc => [doc.id, doc.links])).toEqual([
      ['f1', [{ groupId: 'f2', kind: 'acquaintances' }]],
      [
        'f2',
        [
          { groupId: 'f3', kind: 'friends' },
          { groupId: 'f1', kind: 'acquaintances' },
        ],
      ],
    ]);
    const after = groupsById([...drawn.docs, box('f3')]);
    expect(linkGroups('f1', { groupId: 'f2', kind: 'acquaintances' }, after).docs).toEqual([]);
    const changed = linkGroups('f2', { groupId: 'f1', kind: 'friends' }, after).docs;
    expect(changed.map(doc => doc.links.at(-1)?.kind)).toEqual(['friends', 'friends']);
    const removed = linkGroups('f2', { groupId: 'f1', kind: null }, after).docs;
    expect(removed.map(doc => doc.links.length)).toEqual([1, 0]);
  });

  it('refuses a line to itself or to a box that is gone', () => {
    const byId = groupsById([box('f1')]);
    expect(linkGroups('f1', { groupId: 'f1', kind: 'friends' }, byId).issues).toEqual([{ code: 'group-link-invalid' }]);
    expect(linkGroups('f1', { groupId: 'f9', kind: 'friends' }, byId).issues).toEqual([{ code: 'group-link-invalid' }]);
  });

  it('a deleted box leaves the others; a restored one comes back where it can', () => {
    const groups = [
      box('f1', {
        links: [
          { groupId: 'f2', kind: 'friends' },
          { groupId: 'f3', kind: 'acquaintances' },
        ],
      }),
      box('f2', { links: [{ groupId: 'f1', kind: 'friends' }] }),
      box('f3', { links: [{ groupId: 'f1', kind: 'acquaintances' }] }),
    ];
    expect(unlinkGroup('f1', groups).map(doc => [doc.id, doc.links])).toEqual([
      ['f2', []],
      ['f3', []],
    ]);
    const [revived, ...others] = relinkGroup(box('f1', { links: groups[0]?.links ?? [] }), groupsById([box('f2')]));
    expect(revived?.links).toEqual([{ groupId: 'f2', kind: 'friends' }]);
    expect(others.map(doc => [doc.id, doc.links])).toEqual([['f2', [{ groupId: 'f1', kind: 'friends' }]]]);
  });
});

describe('readers', () => {
  it('a box patch: name, order and an optional position', () => {
    expect(sanitizeGroupPatch({ name: ' Família A ', position: { x: 10, y: 20 }, links: [] })).toEqual({
      patch: { name: 'Família A', position: { x: 10, y: 20 } },
      issues: [],
    });
    expect(sanitizeGroupPatch({ position: null }).patch).toEqual({ position: undefined });
    expect(sanitizeGroupPatch({ position: { x: 1e9, y: 0 } }).issues).toEqual([
      { code: 'field-invalid', params: { field: 'position.x' } },
    ]);
  });

  it('a line change and the lines of a file', () => {
    expect(linkChangeReader({ groupId: 'f2', kind: null }, 'link')).toEqual({
      ok: true,
      value: { groupId: 'f2', kind: null },
    });
    expect(linkChangeReader({ groupId: 'f2', kind: 'family' }, 'link')).toEqual({
      ok: true,
      value: { groupId: 'f2', kind: 'family' },
    });
    expect(linkChangeReader({ groupId: 'f2', kind: 'cousins' }, 'link').ok).toBe(false);
    expect(linkChangeReader('f2', 'link').ok).toBe(false);
    const repeated = [
      { groupId: 'f2', kind: 'friends' },
      { groupId: 'f2', kind: 'acquaintances' },
    ];
    expect(linksReader(repeated, 'links')).toEqual({
      ok: false,
      issues: [{ code: 'field-repeated', params: { field: 'links' } }],
    });
  });
});
