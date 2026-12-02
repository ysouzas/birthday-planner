import { TestBed } from '@angular/core/testing';

import { GroupsState, HOSTS_GROUP_ID } from '@core/groups-state';
import { MutationQueue } from '@core/mutation-queue';

import { seedGuests } from '../helpers/guests';
import { useFakeIndexedDb } from '../helpers/sync';

/** The ops waiting in the queue, as `docId action fields`. */
const queued = () =>
  TestBed.inject(MutationQueue)
    .ops()
    .map(({ op }) => ({ target: op.target, docId: op.docId, action: op.action, fields: op.fields }));

describe('GroupsState', () => {
  useFakeIndexedDb();

  beforeEach(async () => {
    await seedGuests();
  });

  it('lists the boxes in their order, active ones by id', () => {
    const state = TestBed.inject(GroupsState);
    expect(state.groups().map(group => group.name)).toEqual(['Família A', 'Família B']);
    expect([...state.byId().keys()]).toEqual(['f1', 'f2']);
  });

  it('creates a box at the end with no lines and no place (the drawing arranges itself)', async () => {
    const state = TestBed.inject(GroupsState);
    const id = await state.create('Família C');
    await state.create('Família D');
    expect(queued().map(op => [op.action, op.fields])).toEqual([
      ['put', { name: 'Família C', order: 3, links: [] }],
      ['put', { name: 'Família D', order: 4, links: [] }],
    ]);
    expect(state.get(id)?.name).toBe('Família C');
  });

  it('creates the hosts’ box with its fixed id, first in the list', async () => {
    const state = TestBed.inject(GroupsState);
    await state.createHosts('Donos da festa');
    expect(queued()).toEqual([
      {
        target: 'group',
        docId: HOSTS_GROUP_ID,
        action: 'put',
        fields: { name: 'Donos da festa', order: 0, links: [] },
      },
    ]);
    expect(state.groups()[0]?.id).toBe(HOSTS_GROUP_ID);
  });

  it('renames with a one-field patch', async () => {
    const state = TestBed.inject(GroupsState);
    await state.rename('f1', 'Família Z');
    expect(queued()).toEqual([{ target: 'group', docId: 'f1', action: 'patch', fields: { name: 'Família Z' } }]);
  });

  it('draws, changes and removes a line with one op on the edited box; both ends show it at once', async () => {
    const state = TestBed.inject(GroupsState);
    await state.create('Família C').then(id => state.link('f1', id, 'acquaintances'));
    const c = state.groups()[2];
    expect(state.get('f1')?.links).toContainEqual({ groupId: c.id, kind: 'acquaintances' });
    expect(state.get(c.id)?.links).toEqual([{ groupId: 'f1', kind: 'acquaintances' }]);
    await state.link('f1', 'f2', null);
    expect(state.get('f2')?.links).toEqual([]);
    expect(queued().slice(1)).toEqual([
      { target: 'group', docId: 'f1', action: 'patch', fields: { link: { groupId: c.id, kind: 'acquaintances' } } },
      { target: 'group', docId: 'f1', action: 'patch', fields: { link: { groupId: 'f2', kind: null } } },
    ]);
  });
});
