import { computed, Service } from '@angular/core';

import { byOrder, DocState } from './doc-state';

/** Guests: the live list in its manual order, plus put / patch / remove through the queue. */
@Service()
export class GuestsState extends DocState<'guest'> {
  readonly guests = computed(() => [...this.all()].sort(byOrder));

  constructor() {
    super('guest');
  }
}
