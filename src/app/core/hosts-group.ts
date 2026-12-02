import { effect, inject, Injector, Service, untracked } from '@angular/core';

import { boxOfGuests, hostBoxIds } from '@shared/groups';

import { COMMON_TEXT } from './common.i18n';
import { GroupsState, HOSTS_GROUP_ID } from './groups-state';
import { GuestsState } from './guests-state';
import { I18n } from './i18n';
import { Store } from './store';

/**
 * The hosts' family box exists from the start (docs/SPEC.md section 17): as soon as this device has the server's
 * copy and someone is marked as a host but no host is in a box, it creates the "Donos da festa" box and puts the
 * hosts (with their family units) in it. The box has a fixed id, so two devices doing it at once write the same box
 * instead of two. Tried once per app start: if the server refuses (the box was deleted), nothing loops.
 */
@Service()
export class HostsGroup {
  private readonly store = inject(Store);
  private readonly groups = inject(GroupsState);
  private readonly guests = inject(GuestsState);
  private readonly t = inject(I18n).for(COMMON_TEXT);
  private readonly injector = inject(Injector);
  private tried = false;

  /** Starts watching; called once by the app root. */
  start(): void {
    effect(
      () => {
        if (this.tried || !this.store.loaded() || this.store.syncedAt() === null) {
          return;
        }
        const guests = this.guests.guests();
        const hosts = guests.filter(guest => guest.host === true);
        if (hosts.length === 0 || hostBoxIds(guests, boxOfGuests(guests, this.groups.byId())).size > 0) {
          return;
        }
        this.tried = true;
        untracked(() => void this.create(hosts.map(host => host.id)));
      },
      { injector: this.injector }
    );
  }

  private async create(hostIds: readonly string[]): Promise<void> {
    if (!this.groups.byId().has(HOSTS_GROUP_ID)) {
      await this.groups.createHosts(this.t('hostsFamily'));
    }
    for (const id of hostIds) {
      await this.guests.setGroup(id, HOSTS_GROUP_ID);
    }
  }
}
