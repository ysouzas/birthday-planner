import { Service } from '@angular/core';

import { chooseBudget } from '@shared/budgets';

import { DocState } from './doc-state';

import type { Id, IsoDate } from '@shared/models';

/** Budgets: the live list, plus put / patch / remove through the queue and the writes the screens need. */
@Service()
export class BudgetsState extends DocState<'budget'> {
  readonly budgets = this.all;
  /** False until the copy on this device is read (a cold start shows nothing rather than "not found"). */
  readonly loaded = this.store.loaded;

  constructor() {
    super('budget');
  }

  /**
   * Makes `id` the one chosen option of its category (`chooseBudget`). One status patch per doc it touches, the
   * previous choice first, so the copy never holds two chosen options of a category.
   */
  async choose(id: Id): Promise<void> {
    const [target, ...demoted] = chooseBudget(this.budgets(), id);
    if (!target) {
      return;
    }
    for (const doc of demoted) {
      await this.patch(doc.id, { status: doc.status });
    }
    await this.patch(target.id, { status: target.status });
  }

  /** Leaves comparisons and totals, stays stored. */
  discard(id: Id): Promise<void> {
    return this.patch(id, { status: 'discarded' });
  }

  /** Marks one payment paid on `paidAt` (null = not paid). The payments list is one field: it goes whole. */
  async setPaymentPaid(id: Id, paymentId: Id, paidAt: IsoDate | null): Promise<void> {
    const budget = this.get(id);
    if (!budget?.payments.some(payment => payment.id === paymentId)) {
      return;
    }
    const payments = budget.payments.map(payment => (payment.id === paymentId ? { ...payment, paidAt } : payment));
    await this.patch(id, { payments });
  }
}
