import { Service } from '@angular/core';

import { DocState } from './doc-state';

/** Budgets: the live list, plus put / patch / remove through the queue. */
@Service()
export class BudgetsState extends DocState<'budget'> {
  readonly budgets = this.all;

  constructor() {
    super('budget');
  }
}
