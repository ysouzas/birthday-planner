import { computed, Service } from '@angular/core';

import { groupsById, LINK_FIELD } from '@shared/groups';

import { byOrder, DocState } from './doc-state';

import type { AffinityKind, CanvasPosition, Id } from '@shared/models';

/**
 * Affinity families ("Família" boxes, docs/SPEC.md section 17): the live list in its manual order, plus create,
 * rename, move and the lines between boxes through the queue.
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
  create(name: string, position?: CanvasPosition): Promise<Id> {
    const order = this.groups().reduce((max, group) => Math.max(max, group.order), 0) + 1;
    return this.put({ name, order, links: [], ...(position && { position }) });
  }

  rename(id: Id, name: string): Promise<void> {
    return this.patch(id, { name });
  }

  /** Where the box sits on the canvas (saved, so every device sees the same drawing). */
  move(id: Id, position: CanvasPosition): Promise<void> {
    return this.patch(id, { position });
  }

  /** Draws (or changes the kind of) the line between two boxes; null removes it. */
  link(id: Id, otherId: Id, kind: AffinityKind | null): Promise<void> {
    return this.store.mutate('group', id, 'patch', { [LINK_FIELD]: { groupId: otherId, kind } });
  }
}
