import { inject, Service } from '@angular/core';

import { EVENT_DOC_ID } from '@shared/sync';

import { Store } from './store';

import type { DocPatch } from './doc-state';
import type { DocFields } from './store';
import type { EventDoc } from '@shared/models';

/** The single event doc (name, date, headcount basis, table settings), with this device's waiting changes. */
@Service()
export class EventState {
  private readonly store = inject(Store);
  /** Null until the first sync brings it (or it is created). */
  readonly event = this.store.event;

  /** Whether the event has a change still waiting to be sent. */
  isPending(): boolean {
    return this.store.isPending('event', EVENT_DOC_ID);
  }

  /** Creates the event doc with every field. */
  async put(fields: DocFields<EventDoc>): Promise<void> {
    await this.store.mutate('event', EVENT_DOC_ID, 'put', fields);
  }

  /** Changes only the given fields; null clears an optional one (date, venue note, ceiling, maximum tables). */
  async patch(fields: DocPatch<DocFields<EventDoc>>): Promise<void> {
    await this.store.mutate('event', EVENT_DOC_ID, 'patch', fields);
  }
}
