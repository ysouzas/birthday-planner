import { computed, Service } from '@angular/core';

import { guestsById, isChildAge, setPartner } from '@shared/guests';

import { byOrder, DocState } from './doc-state';

import type { Issue } from '@shared/errors';
import type { AgeGroup, Id, Rsvp } from '@shared/models';

/**
 * Guests: the live list in its manual order, plus put / patch / remove through the queue.
 *
 * Couples and deletes are one op on the edited guest: the server pairs or unpairs both sides (and former partners)
 * and clears the links to a deleted guest in one write. Until it answers, `Store` shows the other sides with the same
 * shared rules (`core/guest-links.ts`).
 */
@Service()
export class GuestsState extends DocState<'guest'> {
  readonly guests = computed(() => [...this.all()].sort(byOrder));

  constructor() {
    super('guest');
  }

  /** The `order` for a guest added at the end of the list. */
  nextOrder(): number {
    return this.guests().reduce((max, guest) => Math.max(max, guest.order), 0) + 1;
  }

  setRsvp(id: Id, rsvp: Rsvp): Promise<void> {
    return this.patch(id, { rsvp });
  }

  /** Pairs two adults (their former partners are unpaired by the server). Answers why when the rules refuse it. */
  async setPartner(guestId: Id, partnerId: Id): Promise<Issue[]> {
    const { issues } = setPartner(guestId, partnerId, guestsById(this.guests()));
    if (issues.length === 0) {
      await this.patch(guestId, { partnerId });
    }
    return issues;
  }

  /** Unpairs a guest and their partner. */
  async clearPartner(guestId: Id): Promise<void> {
    if (this.get(guestId)?.partnerId) {
      await this.patch(guestId, { partnerId: null });
    }
  }

  /**
   * Changes the age group and keeps the links valid, as the server requires: someone who stops being an adult
   * leaves their couple and stops being anyone's parent (each child's own `parentIds` changes); someone who stops
   * being a child loses their parents.
   */
  async changeAgeGroup(guestId: Id, ageGroup: AgeGroup): Promise<void> {
    const guest = this.get(guestId);
    if (!guest || guest.ageGroup === ageGroup) {
      return;
    }
    if (guest.ageGroup === 'adult') {
      for (const child of this.guests().filter(other => other.parentIds?.includes(guestId))) {
        await this.patch(child.id, { parentIds: (child.parentIds ?? []).filter(id => id !== guestId) });
      }
    }
    const leavesCouple = ageGroup !== 'adult' && Boolean(guest.partnerId);
    const dropsParents = !isChildAge({ ageGroup }) && (guest.parentIds ?? []).length > 0;
    await this.patch(guestId, {
      ageGroup,
      ...(leavesCouple && { partnerId: null }),
      ...(dropsParents && { parentIds: [] }),
    });
  }
}
