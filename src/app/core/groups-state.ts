import { computed, Service } from '@angular/core';

import { groupsById, LINK_FIELD } from '@shared/groups';

import { byOrder, DocState } from './doc-state';

import type { AffinityKind, Id } from '@shared/models';

/** The hosts' family box, created by the app (`HostsGroup`): a fixed id, so every device writes the same box. */
export const HOSTS_GROUP_ID = 'hosts';

/**
 * Affinity families ("Family" boxes, docs/SPEC.md section 17): the live list in its manual order, plus create,
 * rename and the lines between boxes through the queue. The drawing places the boxes by itself: no place is saved.
 *
 * A line is one op on the edited box (`link`): the server draws it on both boxes, and until it answers `Store` shows
 * the other end with the same shared rule (`core/group-links.ts`).
 */
@Service()
export class GroupsState extends DocState<'group'> {
  readonly groups = computed(() => [...this.all()].sort(byOrder));
  /** Active boxes by id: a guest pointing at anything else is in no box. */
  readonly byId = computed(() => groupsById(this.groups()));

  constructor() {
    super('group');
  }

  /** A new box at the end of the list (no lines yet). Returns its id. */
  create(name: string): Promise<Id> {
    const order = this.groups().reduce((max, group) => Math.max(max, group.order), 0) + 1;
    return this.put({ name, order, links: [] });
  }

  /** The hosts' family box, first in the list. */
  async createHosts(name: string): Promise<void> {
    await this.put({ name, order: 0, links: [] }, HOSTS_GROUP_ID);
  }

  rename(id: Id, name: string): Promise<void> {
    return this.patch(id, { name });
  }

  /** Draws (or changes the kind of) the line between two boxes; null removes it. */
  async link(id: Id, otherId: Id, kind: AffinityKind | null): Promise<void> {
    await this.store.mutate('group', id, 'patch', { [LINK_FIELD]: { groupId: otherId, kind } });
  }
}
