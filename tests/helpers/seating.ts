import { affinityGroup, eventDoc, guest, T0 } from './sync';

import type { AffinityGroup, EventDoc, Guest, PartyTable } from '@shared/models';

/** A fictitious stored table. */
export function partyTable(id: string, overrides: Partial<PartyTable> = {}): PartyTable {
  return {
    id,
    eventId: 'party-1',
    updatedAt: T0,
    updatedBy: 'Guest A',
    name: `Table ${id}`,
    capacity: 4,
    order: 1,
    ...overrides,
  };
}

export interface SmallParty {
  guests: Guest[];
  groups: AffinityGroup[];
  tables: PartyTable[];
  event: EventDoc;
}

/**
 * A small party: a couple in "Família A" with a child and a baby, a pending guest in the same box, a guest in
 * "Família B" (acquaintances of A), a pending guest in no box and a staff member in no box (the staff table). One
 * stored table of 4.
 */
export function smallParty(): SmallParty {
  return {
    guests: [
      guest('a1', { name: 'Guest A', order: 1, rsvp: 'confirmed', partnerId: 'a2', groupId: 'f1' }),
      guest('a2', { name: 'Guest B', order: 2, rsvp: 'confirmed', partnerId: 'a1', groupId: 'f1' }),
      guest('c1', { name: 'Child C', order: 3, rsvp: 'confirmed', ageGroup: 'child', parentIds: ['a1'] }),
      guest('i1', { name: 'Baby D', order: 4, rsvp: 'confirmed', ageGroup: 'infant', parentIds: ['a1'] }),
      guest('s1', { name: 'Staff E', order: 5, rsvp: 'confirmed', ageGroup: 'staff' }),
      guest('p1', { name: 'Guest F', order: 6, rsvp: 'pending', groupId: 'f1' }),
      guest('f1', { name: 'Guest G', order: 7, rsvp: 'confirmed', groupId: 'f2' }),
      guest('n1', { name: 'Guest H', order: 8, rsvp: 'pending' }),
    ],
    groups: [
      affinityGroup('f1', { name: 'Família A', order: 1, links: [{ groupId: 'f2', kind: 'acquaintances' }] }),
      affinityGroup('f2', { name: 'Família B', order: 2, links: [{ groupId: 'f1', kind: 'acquaintances' }] }),
    ],
    tables: [partyTable('t1', { name: 'Table 1', capacity: 4, order: 1 })],
    event: eventDoc({ defaultTableCapacity: 4 }),
  };
}
