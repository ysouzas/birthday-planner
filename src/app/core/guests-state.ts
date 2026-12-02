import { computed, inject, Service } from '@angular/core';

import { familyOf, unitGroupId } from '@shared/groups';
import { canHaveParents, guestsById, setPartner } from '@shared/guests';

import { byOrder, DocState } from './doc-state';
import { GroupsState } from './groups-state';

import type { Issue } from '@shared/errors';
import type { AgeGroup, Guest, Id, Rsvp } from '@shared/models';

const isHost = (guest: Guest): boolean => guest.host === true;

/**
 * Guests: the live list in its manual order, plus put / patch / remove through the queue.
 *
 * Couples and deletes are one op on the edited guest: the server pairs or unpairs both sides (and former partners)
 * and clears the links to a deleted guest in one write. Until it answers, `Store` shows the other sides with the same
 * shared rules (`core/guest-links.ts`).
 *
 * A couple shares the host mark, and a whole family unit (couple, children, adult children) shares its family box
 * (spec 17): changing them on one person writes the same patch to the others, one op per doc.
 */
@Service()
export class GuestsState extends DocState<'guest'> {
  readonly guests = computed(() => [...this.all()].sort(byOrder));
  private readonly groups = inject(GroupsState);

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
      await this.shareHost(guestId, partnerId);
      await this.alignGroup(guestId);
    }
    return issues;
  }

  /** Puts a guest's whole family unit in a family box, or in none (null). */
  async setGroup(guestId: Id, groupId: Id | null): Promise<void> {
    for (const member of familyOf(guestId, this.guests())) {
      if ((member.groupId ?? null) !== groupId) {
        await this.patch(member.id, { groupId });
      }
    }
  }

  /**
   * After the family unit changed (a new partner, a parent): whoever still points at another box moves to the unit's
   * box, the one of its first member in a box. Members in no box already follow it; nobody in a box changes nothing.
   */
  async alignGroup(guestId: Id): Promise<void> {
    const unit = familyOf(guestId, this.guests());
    const groupId = unitGroupId(unit, this.groups.byId());
    for (const member of unit) {
      if (groupId !== null && member.groupId !== undefined && member.groupId !== groupId) {
        await this.patch(member.id, { groupId });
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

  /** A new couple: both are hosts when one is. */
  private async shareHost(guestId: Id, partnerId: Id): Promise<void> {
    const pair = [this.get(guestId), this.get(partnerId)].filter((member): member is Guest => member !== undefined);
    const host = pair.some(isHost);
    for (const member of pair) {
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
