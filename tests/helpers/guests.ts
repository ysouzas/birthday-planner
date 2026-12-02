import { TestBed } from '@angular/core/testing';

import { LocalDb } from '@core/local-db';
import { MutationQueue } from '@core/mutation-queue';
import { Store } from '@core/store';

import { affinityGroup, eventDoc, guest, syncAnswer, T1 } from './sync';

import type { AffinityGroup, EventDoc, Guest } from '@shared/models';

/**
 * A fictitious list with every case the Guests screen shows:
 * - Guest A (confirmed, gluten free) + Guest B (declined), a couple in "Família A" with Child C (confirmed: counts,
 *   one parent confirmed);
 * - Guest D (in "Família B") + Guest E (both declined) with Baby F (confirmed, but the parents decline: counts as
 *   declined);
 * - Guest G alone (pending, in no family);
 * - Crew S (staff, confirmed): never a guest.
 */
export function guestList(): Guest[] {
  return [
    guest('a', {
      order: 1,
      name: 'Guest A',
      rsvp: 'confirmed',
      partnerId: 'b',
      groupId: 'f1',
      dietary: 'Sem glúten',
    }),
    guest('b', {
      order: 2,
      name: 'Guest B',
      rsvp: 'declined',
      partnerId: 'a',
      groupId: 'f1',
      phone: '+1 202 555 0100',
    }),
    guest('c', { order: 3, name: 'Child C', ageGroup: 'child', rsvp: 'confirmed', parentIds: ['a', 'b'] }),
    guest('d', { order: 4, name: 'Guest D', rsvp: 'declined', partnerId: 'e', groupId: 'f2' }),
    guest('e', { order: 5, name: 'Guest E', rsvp: 'declined', partnerId: 'd' }),
    guest('f', { order: 6, name: 'Baby F', ageGroup: 'infant', rsvp: 'confirmed', parentIds: ['d', 'e'] }),
    guest('g', { order: 7, name: 'Guest G', rsvp: 'pending' }),
    guest('s', { order: 8, name: 'Crew S', ageGroup: 'staff', rsvp: 'confirmed', notes: 'Fotografia' }),
  ];
}

/** The family boxes of `guestList`: "Família A" and "Família B", friends. */
export function groupList(): AffinityGroup[] {
  return [
    affinityGroup('f1', { name: 'Família A', order: 1, links: [{ groupId: 'f2', kind: 'friends' }] }),
    affinityGroup('f2', { name: 'Família B', order: 2, links: [{ groupId: 'f1', kind: 'friends' }] }),
  ];
}

export const partyEvent = (): EventDoc => eventDoc();

/** Opens the (fake) IndexedDB copy and loads it with a full sync of `guests` and boxes; the queue starts empty. */
export async function seedGuests(
  guests: Guest[] = guestList(),
  event: EventDoc | null = partyEvent(),
  groups: AffinityGroup[] = groupList()
): Promise<void> {
  const snapshot = await TestBed.inject(LocalDb).open('device-1');
  const store = TestBed.inject(Store);
  store.restore(snapshot);
  TestBed.inject(MutationQueue).restore(snapshot);
  await store.applySync(syncAnswer({ full: true, event, docs: { guest: guests, group: groups } }), T1);
}

/** Desktop size from here on (the Viewport reads matchMedia when it is created). */
export function useDesktop(): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList => ({
      matches: query.includes('min-width: 1024px'),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}
