import { eventDoc, guest, T0 } from './sync';

import type { EventDoc, Guest, PartyTable } from '@shared/models';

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

/**
 * A small party: a couple of level 1 with a child and a baby, a pending level 1 guest, a level 2 guest, a pending
 * guest without a level and a staff member (never seated). One stored table of 4 for level 1; level 3 has a label
 * (never shown: levels are numbers only) and nobody.
 */
export function smallParty(): { guests: Guest[]; tables: PartyTable[]; event: EventDoc } {
  return {
    guests: [
      guest('a1', { name: 'Guest A', order: 1, rsvp: 'confirmed', partnerId: 'a2', affinityLevels: [1] }),
      guest('a2', { name: 'Guest B', order: 2, rsvp: 'confirmed', partnerId: 'a1', affinityLevels: [1] }),
      guest('c1', { name: 'Child C', order: 3, rsvp: 'confirmed', ageGroup: 'child', parentIds: ['a1'] }),
      guest('i1', { name: 'Baby D', order: 4, rsvp: 'confirmed', ageGroup: 'infant', parentIds: ['a1'] }),
      guest('s1', { name: 'Staff E', order: 5, rsvp: 'confirmed', ageGroup: 'staff', affinityLevels: [1] }),
      guest('p1', { name: 'Guest F', order: 6, rsvp: 'pending', affinityLevels: [1] }),
      guest('f1', { name: 'Guest G', order: 7, rsvp: 'confirmed', affinityLevels: [2] }),
      guest('n1', { name: 'Guest H', order: 8, rsvp: 'pending' }),
    ],
    tables: [partyTable('t1', { name: 'Table 1', capacity: 4, affinityLevel: 1, order: 1 })],
    event: eventDoc({
      defaultTableCapacity: 4,
      affinityLabels: ['Close family', 'Family', 'Friends'],
      infantTakesSeat: false,
    }),
  };
}
