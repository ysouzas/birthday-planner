import { computed, Service } from '@angular/core';

import { byOrder, DocState } from './doc-state';

/** Tables: the live list in its manual order, plus put / patch / remove through the queue. */
@Service()
export class TablesState extends DocState<'table'> {
  readonly tables = computed(() => [...this.all()].sort(byOrder));

  constructor() {
    super('table');
  }
}
