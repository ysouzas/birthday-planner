import { TestBed } from '@angular/core/testing';

import { GroupsState, HOSTS_GROUP_ID } from '@core/groups-state';
import { HostsGroup } from '@core/hosts-group';
import { LocalDb } from '@core/local-db';
import { MutationQueue } from '@core/mutation-queue';
import { Store } from '@core/store';

import { guestList, seedGuests } from '../helpers/guests';
import { useDeviceLanguage } from '../helpers/language';
import { affinityGroup, settle, useFakeIndexedDb } from '../helpers/sync';

const queued = () =>
  TestBed.inject(MutationQueue)
    .ops()
    .map(({ op }) => ({ target: op.target, docId: op.docId, action: op.action, fields: op.fields }));

/** Guest G (alone, in no box) marked as host. */
const withHostG = () => guestList().map(guest => (guest.id === 'g' ? { ...guest, host: true } : guest));

async function start(): Promise<void> {
  TestBed.inject(HostsGroup).start();
  TestBed.tick();
  await settle();
  TestBed.tick();
  await settle();
}

describe('HostsGroup', () => {
  useFakeIndexedDb();

  beforeEach(() => useDeviceLanguage('pt-BR'));

  it('creates the hosts’ family box with its fixed id and puts the hosts in it', async () => {
    await seedGuests(withHostG());
    await start();
    expect(queued()).toEqual([
      {
        target: 'group',
        docId: HOSTS_GROUP_ID,
        action: 'put',
        fields: { name: 'Donos da festa', order: 0, links: [] },
      },
      { target: 'guest', docId: 'g', action: 'patch', fields: { groupId: HOSTS_GROUP_ID } },
    ]);
    expect(TestBed.inject(GroupsState).get(HOSTS_GROUP_ID)?.name).toBe('Donos da festa');
  });

  it('does nothing when a host is already in a box', async () => {
    const hostInBox = guestList().map(guest => (guest.id === 'a' ? { ...guest, host: true } : guest));
    await seedGuests(hostInBox);
    await start();
    expect(queued()).toEqual([]);
  });

  it('does nothing when nobody is marked as host', async () => {
    await seedGuests();
    await start();
    expect(queued()).toEqual([]);
  });

  it('only puts the hosts in the box when the box is already there', async () => {
    await seedGuests(withHostG(), undefined, [affinityGroup(HOSTS_GROUP_ID, { order: 0, name: 'Donos da festa' })]);
    await start();
    expect(queued()).toEqual([{ target: 'guest', docId: 'g', action: 'patch', fields: { groupId: HOSTS_GROUP_ID } }]);
  });

  it('waits for this device to have the server’s copy before it writes anything', async () => {
    const snapshot = await TestBed.inject(LocalDb).open('device-1');
    TestBed.inject(Store).restore(snapshot);
    TestBed.inject(MutationQueue).restore(snapshot);
    await start();
    expect(queued()).toEqual([]);
  });
});
