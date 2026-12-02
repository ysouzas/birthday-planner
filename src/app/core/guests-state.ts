import { computed, Service } from '@angular/core';

import { clearPartner, guestsById, setPartner, unlinkGuest } from '@shared/guests';

import { byOrder, DocState } from './doc-state';

import type { DocFields } from './store';
import type { Issue } from '@shared/errors';
import type { Guest, Id, Rsvp } from '@shared/models';

type GuestFields = DocFields<Guest>;

/** Some fields of a guest; null clears an optional one (the server drops the field). */
export type GuestChanges = { [K in keyof GuestFields]?: GuestFields[K] | null };

const sameIds = (a: readonly Id[] = [], b: readonly Id[] = []): boolean =>
  a.length === b.length && a.every((id, index) => id === b[index]);

/** Only the link fields that differ between the current doc and the one a shared rule answered. */
function linkChanges(before: Guest | undefined, after: Guest): GuestChanges {
  const changes: GuestChanges = {};
  if ((before?.partnerId ?? null) !== (after.partnerId ?? null)) {
    changes.partnerId = after.partnerId ?? null;
  }
  if (!sameIds(before?.parentIds, after.parentIds)) {
    changes.parentIds = after.parentIds ?? [];
  }
  return changes;
}

/**
 * Guests: the live list in its manual order, plus put / patch / remove through the queue. Couples and links are
 * worked out by the shared rules (`setPartner`, `clearPartner`, `unlinkGuest`) and written as one patch per doc
 * they touch, so `partnerId` stays symmetric on every device, offline too.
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

  /** Changes some fields; null clears an optional one. */
  update(id: Id, changes: GuestChanges): Promise<void> {
    return this.store.mutate('guest', id, 'patch', changes);
  }

  /** Pairs two adults; their former partners are unpaired. Answers why when the rules refuse it. */
  async setPartner(guestId: Id, partnerId: Id): Promise<Issue[]> {
    const change = setPartner(guestId, partnerId, guestsById(this.guests()));
    if (change.issues.length === 0) {
      await this.writeLinks(change.docs);
    }
    return change.issues;
  }

  /** Unpairs a guest and their partner. */
  clearPartner(guestId: Id): Promise<void> {
    return this.writeLinks(clearPartner(guestId, guestsById(this.guests())));
  }

  /** Clears every partner or parent link pointing at this guest (before a delete, or when it stops being adult). */
  detach(guestId: Id): Promise<void> {
    return this.writeLinks(unlinkGuest(guestId, this.guests()));
  }

  /** Deletes a guest, clearing the links that pointed at it first. */
  async removeGuest(guestId: Id): Promise<void> {
    await this.detach(guestId);
    await this.remove(guestId);
  }

  /** One patch per doc, with only the link fields that changed, in order. */
  private async writeLinks(docs: readonly Guest[]): Promise<void> {
    for (const doc of docs) {
      const changes = linkChanges(this.get(doc.id), doc);
      if (Object.keys(changes).length > 0) {
        await this.update(doc.id, changes);
      }
    }
  }
}
