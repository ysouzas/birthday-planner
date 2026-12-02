import { computed, Service } from '@angular/core';

import { byOrder, DocState } from './doc-state';

/** Tasks: the live list in its manual order, plus put / patch / remove through the queue. */
@Service()
export class TasksState extends DocState<'task'> {
  readonly tasks = computed(() => [...this.all()].sort(byOrder));

  constructor() {
    super('task');
  }
}
