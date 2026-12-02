import { changedFields, draftFields, draftFrom, emptyPayment, parseDecimal } from '@pages/budgets/budget-draft';

import { budgetDoc, paymentDoc, venueTwo } from '../helpers/budgets';

describe('budget draft', () => {
  it('reads "," and "." decimals; empty is null; anything else is NaN', () => {
    expect(parseDecimal('54')).toBe(54);
    expect(parseDecimal('54,5')).toBe(54.5);
    expect(parseDecimal('54.5')).toBe(54.5);
    expect(parseDecimal('1.234,50')).toBe(1234.5);
    expect(parseDecimal(' ')).toBeNull();
    expect(parseDecimal('12a')).toBeNaN();
    expect(parseDecimal('1e3')).toBeNaN();
  });

  it('a saved budget goes to text and back unchanged', () => {
    const saved = venueTwo({ payments: [paymentDoc('p1', { amount: 575, paidAt: '2026-11-10', isDeposit: true })] });
    const fields = draftFields(draftFrom(saved, 'venue'), saved);
    expect(changedFields(fields, saved)).toEqual({});
    expect(fields.payments[0].paidAt).toBe('2026-11-10');
  });

  it('only changed fields, and blanks become null or 0 as the model says', () => {
    const saved = budgetDoc('b1', { staffPrice: 18, minAdults: 50, childPrice: 18 });
    const draft = { ...draftFrom(saved, 'venue'), staffPrice: '', minAdults: '', childPrice: '' };
    expect(changedFields(draftFields(draft, saved), saved)).toEqual({
      staffPrice: null,
      minAdults: null,
      childPrice: 0,
    });
  });

  it('a new draft starts received, per person, in the category given; new rows get their own ids', () => {
    const draft = draftFrom(undefined, 'photo');
    expect(draft).toMatchObject({ category: 'photo', status: 'received', pricingMode: 'perPerson', vendor: '' });
    expect(emptyPayment().id).not.toBe(emptyPayment().id);
    const fields = draftFields({ ...draft, payments: [{ ...emptyPayment(), description: 'Rest' }] }, undefined);
    expect(fields.payments[0]).toMatchObject({ amount: null, dueDate: null, paidAt: null });
  });
});
