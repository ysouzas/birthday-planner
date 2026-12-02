import { computed, Service } from '@angular/core';

import { canHaveParents, guestsById, setPartner } from '@shared/guests';

import { byOrder, DocState } from './doc-state';

import type { Issue } from '@shared/errors';
import type { AgeGroup, Guest, Id, Rsvp } from '@shared/models';

const sortedLevels = (levels: readonly number[]): number[] => [...new Set(levels)].sort((a, b) => a - b);

const sameLevels = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((level, index) => level === b[index]);

const isHost = (guest: Guest): boolean => guest.host === true;

/**
 * Guests: the live list in its manual order, plus put / patch / remove through the queue.
 *
 * Couples and deletes are one op on the edited guest: the server pairs or unpairs both sides (and former partners)
 * and clears the links to a deleted guest in one write. Until it answers, `Store` shows the other sides with the same
 * shared rules (`core/guest-links.ts`).
 *
 * A couple shares its levels and the host mark (spec 17): changing them on one adult writes the same patch to the
 * partner, one op per doc, and pairing two adults gives both the union.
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
      await this.shareAffinity(guestId, partnerId);
    }
    return issues;
  }

  /** Sets the affinity levels of a guest and of their partner. */
  async setLevels(guestId: Id, levels: readonly number[]): Promise<void> {
    const wanted = sortedLevels(levels);
    for (const member of this.couple(guestId)) {
      if (!sameLevels(member.affinityLevels, wanted)) {
        await this.patch(member.id, { affinityLevels: wanted });
      }
    }
  }

  /** Marks (or unmarks) a guest and their partner as hosts of the party. */
  async setHost(guestId: Id, on: boolean): Promise<void> {
    for (const member of this.couple(guestId)) {
      if (isHost(member) !== on) {
        await this.patch(member.id, { host: on ? true : null });
      }
    }
  }

  /** Gives a baby their own chair (over 6 months), or takes it away. */
  setNeedsSeat(guestId: Id, on: boolean): Promise<void> {
    return this.patch(guestId, { needsSeat: on ? true : null });
  }

  /** The guest and, when both point at each other, their partner. */
  private couple(guestId: Id): Guest[] {
    const guest = this.get(guestId);
    if (!guest) {
      return [];
    }
    const partner = guest.partnerId ? this.get(guest.partnerId) : undefined;
    return partner?.partnerId === guest.id ? [guest, partner] : [guest];
  }

  /** A new couple: both get the union of their levels, and both are hosts when one is. */
  private async shareAffinity(guestId: Id, partnerId: Id): Promise<void> {
    const pair = [this.get(guestId), this.get(partnerId)].filter((member): member is Guest => member !== undefined);
    const levels = sortedLevels(pair.flatMap(member => member.affinityLevels));
    const host = pair.some(isHost);
    for (const member of pair) {
      if (!sameLevels(member.affinityLevels, levels)) {
        await this.patch(member.id, { affinityLevels: levels });
      }
      if (host && !isHost(member)) {
        await this.patch(member.id, { host: true });
      }
    }
  }

  /** Unpairs a guest and their partner. */
  async clearPartner(guestId: Id): Promise<void> {
    if (this.get(guestId)?.partnerId) {
      await this.patch(guestId, { partnerId: null });
    }
  }

  /**
   * Changes the age group and keeps the links valid, as the server requires: someone who stops being an adult
   * leaves their couple and stops being anyone's parent (each child's own `parentIds` changes); someone who joins
   * the crew loses their parents.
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
    const dropsParents = !canHaveParents({ ageGroup }) && (guest.parentIds ?? []).length > 0;
    await this.patch(guestId, {
      ageGroup,
      ...(leavesCouple && { partnerId: null }),
      ...(dropsParents && { parentIds: [] }),
    });
  }
}
