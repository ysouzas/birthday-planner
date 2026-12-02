import { groupLinkEffects } from '@core/group-links';

import { affinityGroup } from '../helpers/sync';

import type { MutationOp } from '@shared/sync';

const view = new Map(
  [
    affinityGroup('f1', { links: [{ groupId: 'f2', kind: 'friends' }] }),
    affinityGroup('f2', { links: [{ groupId: 'f1', kind: 'friends' }] }),
    affinityGroup('f3'),
  ].map(group => [group.id, group])
);

const op = (overrides: Partial<MutationOp>): MutationOp => ({
  opId: 'op-1',
  target: 'group',
  docId: 'f1',
  action: 'patch',
  ...overrides,
});

describe('groupLinkEffects', () => {
  it('a line shows on both boxes, and the box never keeps the link field', () => {
    const docs = groupLinkEffects(view, op({ fields: { link: { groupId: 'f3', kind: 'acquaintances' } } }));
    expect(docs.map(doc => [doc.id, doc.links])).toEqual([
      [
        'f1',
        [
          { groupId: 'f2', kind: 'friends' },
          { groupId: 'f3', kind: 'acquaintances' },
        ],
      ],
      ['f3', [{ groupId: 'f1', kind: 'acquaintances' }]],
    ]);
    expect(docs[0]).not.toHaveProperty('link');
  });

  it('removing a line clears the other end; a line already there changes nothing but the stray field', () => {
    const removed = groupLinkEffects(view, op({ fields: { link: { groupId: 'f2', kind: null } } }));
    expect(removed.map(doc => [doc.id, doc.links])).toEqual([
      ['f1', []],
      ['f2', []],
    ]);
    const same = groupLinkEffects(view, op({ fields: { link: { groupId: 'f2', kind: 'friends' } } }));
    expect(same).toEqual([view.get('f1')]);
  });

  it('a delete removes the lines of the other boxes to it; other ops change nothing else', () => {
    expect(groupLinkEffects(view, op({ action: 'delete' })).map(doc => [doc.id, doc.links])).toEqual([['f2', []]]);
    expect(groupLinkEffects(view, op({ fields: { name: 'Família A' } }))).toEqual([]);
    expect(groupLinkEffects(view, op({ fields: { link: 'f2' } }))).toEqual([]);
  });
});
