import { TestBed } from '@angular/core/testing';

import { BudgetsState } from '@core/budgets-state';

import { budgetDoc, paymentDoc, queuedPatches, seedCopy } from '../helpers/budgets';
import { useFakeIndexedDb } from '../helpers/sync';

describe('BudgetsState', () => {
  useFakeIndexedDb();

  it('choose demotes the previous choice first, then chooses; other categories untouched', async () => {
    const { queue } = await seedCopy([
      budgetDoc('v1', { status: 'chosen' }),
      budgetDoc('v2'),
      budgetDoc('cake', { category: 'cake', status: 'chosen' }),
    ]);
    const state = TestBed.inject(BudgetsState);

    await state.choose('v2');

    expect(queuedPatches(queue)).toEqual([
      ['v1', { status: 'received' }],
      ['v2', { status: 'chosen' }],
    ]);
    expect(state.get('v1')?.status).toBe('received');
    expect(state.get('v2')?.status).toBe('chosen');
    expect(state.get('cake')?.status).toBe('chosen');
  });

  it('choosing the chosen option or an unknown id writes nothing', async () => {
    const { queue } = await seedCopy([budgetDoc('v1', { status: 'chosen' })]);
    const state = TestBed.inject(BudgetsState);

    await state.choose('v1');
    await state.choose('missing');

    expect(queue.ops()).toEqual([]);
  });

  it('discard patches the status only', async () => {
    const { queue } = await seedCopy([budgetDoc('v1')]);

    await TestBed.inject(BudgetsState).discard('v1');

    expect(queuedPatches(queue)).toEqual([['v1', { status: 'discarded' }]]);
  });

  it('marks one payment paid and back, sending the payments list', async () => {
    const deposit = paymentDoc('p1', { amount: 575, isDeposit: true });
    const rest = paymentDoc('p2');
    const { queue } = await seedCopy([budgetDoc('v1', { payments: [deposit, rest] })]);
    const state = TestBed.inject(BudgetsState);

    await state.setPaymentPaid('v1', 'p1', '2026-12-02');
    expect(queuedPatches(queue)).toEqual([['v1', { payments: [{ ...deposit, paidAt: '2026-12-02' }, rest] }]]);

    await state.setPaymentPaid('v1', 'p1', null);
    expect(state.get('v1')?.payments[0].paidAt).toBeNull();

    await state.setPaymentPaid('v1', 'nope', '2026-12-02');
    expect(queue.ops()).toHaveLength(1);
  });
});
