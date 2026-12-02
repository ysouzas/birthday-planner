import { describe, expect, it } from 'vitest';

import {
  adultPriceFor,
  BUDGET_DEFAULTS,
  budgetConsistencyIssues,
  categoryRange,
  chooseBudget,
  computeBudget,
  partyTotals,
  paymentSchedule,
  sanitizeBudgetPatch,
  sortTiers,
  tierIndexFor,
} from '../../src/shared/budgets.js';
import type { Headcount } from '../../src/shared/guests.js';
import type { Budget, Payment } from '../../src/shared/models.js';

const TODAY = '2026-12-02';
/** The real list today: 46 adults, 13 paying children, 3 infants, 2 staff. */
const LIST: Headcount = { adults: 46, payingChildren: 13, infants: 3, staff: 2 };

function budget(id: string, fields: Partial<Budget> = {}): Budget {
  return {
    id,
    eventId: 'party-1',
    updatedAt: '2026-11-01T10:00:00.000Z',
    updatedBy: 'Tester',
    category: 'venue',
    vendor: 'Venue A',
    title: 'Option I',
    status: 'received',
    pricingMode: 'perPerson',
    ...BUDGET_DEFAULTS,
    ...fields,
  };
}

/** Worked example A: venue option I, one tier from 50 adults. */
const optionOne = (fields: Partial<Budget> = {}) =>
  budget('b-venue-a-1', {
    priceTiers: [{ fromAdults: 50, adultPrice: 54 }],
    childPrice: 18,
    staffPrice: 18,
    infantFree: true,
    vatPercent: 15,
    pricesIncludeVat: false,
    minAdults: 50,
    ...fields,
  });

const fixed = (id: string, amount: number, fields: Partial<Budget> = {}) =>
  budget(id, { pricingMode: 'fixed', fixedAmount: amount, pricesIncludeVat: true, ...fields });

const payment = (id: string, fields: Partial<Payment> = {}): Payment => ({
  id,
  description: 'Payment',
  amount: null,
  dueDate: null,
  paidAt: null,
  isDeposit: false,
  ...fields,
});

describe('adultPriceFor', () => {
  const tiers = [
    { fromAdults: 80, adultPrice: 50 },
    { fromAdults: 0, adultPrice: 62 },
    { fromAdults: 50, adultPrice: 56 },
  ];

  it('picks the highest tier reached (tiers in any order)', () => {
    expect(adultPriceFor(tiers, 10)).toEqual({ adultPrice: 62, belowTiers: false });
    expect(adultPriceFor(tiers, 50)).toEqual({ adultPrice: 56, belowTiers: false });
    expect(adultPriceFor(tiers, 79)).toEqual({ adultPrice: 56, belowTiers: false });
    expect(adultPriceFor(tiers, 120)).toEqual({ adultPrice: 50, belowTiers: false });
  });

  it('below the first tier uses it and says so', () => {
    expect(adultPriceFor([{ fromAdults: 50, adultPrice: 54 }], 46)).toEqual({ adultPrice: 54, belowTiers: true });
  });

  it('no tiers: price 0', () => {
    expect(adultPriceFor([], 10)).toEqual({ adultPrice: 0, belowTiers: false });
  });
});

describe('tierIndexFor', () => {
  const tiers = [
    { fromAdults: 80, adultPrice: 50 },
    { fromAdults: 10, adultPrice: 62 },
    { fromAdults: 50, adultPrice: 56 },
  ];

  it('points at the tier in use, in fromAdults order', () => {
    expect(sortTiers(tiers).map(tier => tier.fromAdults)).toEqual([10, 50, 80]);
    expect(tierIndexFor(tiers, 46)).toBe(0);
    expect(tierIndexFor(tiers, 50)).toBe(1);
    expect(tierIndexFor(tiers, 200)).toBe(2);
  });

  it('below the first tier: the first one; no tiers: -1', () => {
    expect(tierIndexFor(tiers, 3)).toBe(0);
    expect(tierIndexFor([], 3)).toBe(-1);
  });
});

describe('computeBudget: worked examples', () => {
  it('A: real option I → 3167.10, below minimum and below tiers', () => {
    const result = computeBudget(optionOne(), LIST, TODAY);
    expect(result.lines).toEqual([
      { kind: 'adults', quantity: 46, unitPrice: 54, amount: 2484 },
      { kind: 'children', quantity: 13, unitPrice: 18, amount: 234 },
      { kind: 'infants', quantity: 3, unitPrice: 0, amount: 0 },
      { kind: 'staff', quantity: 2, unitPrice: 18, amount: 36 },
    ]);
    expect(result).toMatchObject({ adultPrice: 54, subtotal: 2754, vat: 413.1, total: 3167.1 });
    expect(result.warnings).toEqual([
      { code: 'belowMinimum', minAdults: 50 },
      { code: 'belowTiers', firstTierFrom: 50 },
    ]);
  });

  it('B: example tier below 50 at 62 → 3590.30, below minimum only', () => {
    const result = computeBudget(
      optionOne({
        priceTiers: [
          { fromAdults: 0, adultPrice: 62 },
          { fromAdults: 50, adultPrice: 56 },
        ],
      }),
      LIST,
      TODAY
    );
    expect(result).toMatchObject({ subtotal: 3122, vat: 468.3, total: 3590.3 });
    expect(result.warnings).toEqual([{ code: 'belowMinimum', minAdults: 50 }]);
  });

  it('mockup option I with a 60 tier below 50 → 3484.50', () => {
    const tiers = [
      { fromAdults: 0, adultPrice: 60 },
      { fromAdults: 50, adultPrice: 54 },
    ];
    expect(computeBudget(optionOne({ priceTiers: tiers }), LIST, TODAY).total).toBe(3484.5);
  });

  it('detail mockup without staff at 62 → 3548.90', () => {
    const tiers = [
      { fromAdults: 0, adultPrice: 62 },
      { fromAdults: 50, adultPrice: 56 },
    ];
    expect(computeBudget(optionOne({ priceTiers: tiers }), { ...LIST, staff: 0 }, TODAY).total).toBe(3548.9);
  });
});

describe('computeBudget: rules', () => {
  it('inside the tiers: no tier or minimum warning', () => {
    const result = computeBudget(optionOne(), { ...LIST, adults: 55 }, TODAY);
    expect(result.adultPrice).toBe(54);
    expect(result.warnings).toEqual([]);
  });

  it('staff never counts for the minimum nor the tier', () => {
    const result = computeBudget(optionOne(), { ...LIST, adults: 46, staff: 10 }, TODAY);
    expect(result.adultPrice).toBe(54);
    expect(result.warnings.map(w => w.code)).toEqual(['belowMinimum', 'belowTiers']);
  });

  it('VAT included: no VAT added', () => {
    const result = computeBudget(optionOne({ pricesIncludeVat: true }), LIST, TODAY);
    expect(result).toMatchObject({ subtotal: 2754, vat: 0, total: 2754 });
  });

  it('extras count only when included', () => {
    const extra = { id: 'x1', description: 'Extra hour', amount: 150, optional: true, included: false };
    expect(computeBudget(optionOne({ fixedItems: [extra] }), LIST, TODAY).total).toBe(3167.1);
    const withExtra = computeBudget(optionOne({ fixedItems: [{ ...extra, included: true }] }), LIST, TODAY);
    expect(withExtra).toMatchObject({ subtotal: 2904, vat: 435.6, total: 3339.6 });
    expect(withExtra.lines.at(-1)).toEqual({ kind: 'item', itemId: 'x1', description: 'Extra hour', amount: 150 });
  });

  it('infants pay the kids menu unless infantFree', () => {
    const result = computeBudget(optionOne({ infantFree: false }), LIST, TODAY);
    expect(result.subtotal).toBe(2754 + 3 * 18);
  });

  it('staff price to be confirmed: 0 and a warning', () => {
    const result = computeBudget(optionOne({ staffPrice: null }), { ...LIST, adults: 50 }, TODAY);
    expect(result.subtotal).toBe(50 * 54 + 234);
    expect(result.warnings).toEqual([{ code: 'staffPriceMissing', staff: 2 }]);
    expect(computeBudget(optionOne({ staffPrice: null }), { ...LIST, adults: 50, staff: 0 }, TODAY).warnings).toEqual(
      []
    );
  });

  it('fixed mode: amount + included extras, VAT on top', () => {
    const item = { id: 'x1', description: 'Candles', amount: 20, optional: false, included: true };
    const result = computeBudget(
      fixed('b-cake', 180, { vatPercent: 23, pricesIncludeVat: false, fixedItems: [item] }),
      LIST,
      TODAY
    );
    expect(result.adultPrice).toBeNull();
    expect(result.lines[0]).toEqual({ kind: 'fixedAmount', amount: 180 });
    expect(result).toMatchObject({ subtotal: 200, vat: 46, total: 246 });
  });

  it('expired only after validUntil', () => {
    expect(computeBudget(optionOne({ validUntil: '2026-12-02' }), { ...LIST, adults: 60 }, TODAY).warnings).toEqual([]);
    expect(computeBudget(optionOne({ validUntil: '2026-12-01' }), { ...LIST, adults: 60 }, TODAY).warnings).toEqual([
      { code: 'expired', validUntil: '2026-12-01' },
    ]);
  });

  it('rounds only at the end', () => {
    const result = computeBudget(
      budget('b', { priceTiers: [{ fromAdults: 0, adultPrice: 0.1 }], vatPercent: 0 }),
      { adults: 3, payingChildren: 0, infants: 0, staff: 0 },
      TODAY
    );
    expect(result.total).toBe(0.3);
  });
});

describe('paymentSchedule', () => {
  it('the null payment takes what is left; paid, remaining and next due', () => {
    const plan = optionOne({
      payments: [
        payment('p1', { description: 'Deposit', amount: 575, paidAt: '2026-11-20', isDeposit: true }),
        payment('p2', { description: 'Rest', dueDate: '2027-01-10' }),
        payment('p3', { description: 'Extra', amount: 0, dueDate: '2027-01-12' }),
      ],
    });
    const schedule = paymentSchedule(plan, 3167.1);
    expect(schedule.payments.map(p => [p.id, p.resolvedAmount, p.paid])).toEqual([
      ['p1', 575, true],
      ['p2', 2592.1, false],
      ['p3', 0, false],
    ]);
    expect(schedule).toMatchObject({ paid: 575, remaining: 2592.1 });
    expect(schedule.nextDue?.id).toBe('p2');
  });

  it('nothing due when everything is paid or undated', () => {
    const plan = optionOne({ payments: [payment('p1', { amount: 100, paidAt: '2026-11-20' }), payment('p2')] });
    expect(paymentSchedule(plan, 300)).toMatchObject({ paid: 100, remaining: 200, nextDue: null });
  });
});

describe('party totals', () => {
  const cake = fixed('b-cake', 180, {
    category: 'cake',
    status: 'chosen',
    payments: [payment('p1', { amount: 50, paidAt: '2026-11-10' })],
  });
  const venueLow = fixed('b-v1', 2763);
  const venueHigh = fixed('b-v2', 3685);
  const venueDiscarded = fixed('b-v3', 1000, { status: 'discarded' });
  const venueDeleted = fixed('b-v4', 10, { deletedAt: '2026-11-11T10:00:00.000Z' });
  const all = [cake, venueLow, venueHigh, venueDiscarded, venueDeleted];

  it('mockup: cake chosen 180 + venue 2763..3685 → 2943 to 3865, ceiling 5500', () => {
    const totals = partyTotals(all, LIST, 5500, TODAY);
    expect(totals.categories.map(c => [c.category, c.chosen?.budgetId ?? null, c.range])).toEqual([
      ['venue', null, { min: 2763, max: 3685 }],
      ['cake', 'b-cake', { min: 180, max: 180 }],
    ]);
    expect(totals).toMatchObject({
      chosenTotal: 180,
      range: { min: 2943, max: 3865 },
      paid: 50,
      remaining: { min: 2893, max: 3815 },
      plannedGap: { min: 1635, max: 2557 },
    });
  });

  it('no planned ceiling: no gap', () => {
    expect(partyTotals(all, LIST, undefined, TODAY).plannedGap).toBeNull();
  });

  it('category range leaves discarded and deleted options out', () => {
    expect(categoryRange([venueLow, venueHigh, venueDiscarded, venueDeleted], LIST, TODAY)).toEqual({
      min: 2763,
      max: 3685,
    });
    expect(categoryRange([venueDiscarded], LIST, TODAY)).toBeNull();
  });
});

describe('chooseBudget', () => {
  it('choosing demotes the previous choice of the same category only', () => {
    const previous = fixed('b-v1', 1, { status: 'chosen' });
    const next = fixed('b-v2', 2, { status: 'discarded' });
    const otherCategory = fixed('b-cake', 3, { category: 'cake', status: 'chosen' });
    expect(chooseBudget([previous, next, otherCategory], 'b-v2').map(b => [b.id, b.status])).toEqual([
      ['b-v2', 'chosen'],
      ['b-v1', 'received'],
    ]);
  });

  it('nothing to change for an unknown or already chosen option', () => {
    const chosen = fixed('b-v1', 1, { status: 'chosen' });
    expect(chooseBudget([chosen], 'b-v1')).toEqual([]);
    expect(chooseBudget([chosen], 'nope')).toEqual([]);
  });
});

describe('budget patch', () => {
  it('sorts tiers, fills contact blanks and drops unknown fields', () => {
    const { patch, issues } = sanitizeBudgetPatch({
      priceTiers: [
        { fromAdults: 50, adultPrice: 56 },
        { fromAdults: 0, adultPrice: 62.005 },
      ],
      contact: { name: ' Venue A ' },
      updatedBy: 'Someone',
      validUntil: null,
    });
    expect(issues).toEqual([]);
    expect(patch).toEqual({
      priceTiers: [
        { fromAdults: 0, adultPrice: 62.01 },
        { fromAdults: 50, adultPrice: 56 },
      ],
      contact: { name: 'Venue A', phone: '', email: '', website: '', address: '' },
      validUntil: undefined,
    });
  });

  it('reports nested fields by path', () => {
    const { issues } = sanitizeBudgetPatch({
      vatPercent: 120,
      payments: [{ id: 'p1', description: 'Deposit', amount: -1, dueDate: '2026-02-30', paidAt: null, isDeposit: 1 }],
      priceTiers: [
        { fromAdults: 10, adultPrice: 1 },
        { fromAdults: 10, adultPrice: 2 },
      ],
    });
    expect(issues).toEqual([
      { code: 'budget-tiers-repeated' },
      { code: 'field-invalid', params: { field: 'vatPercent' } },
      { code: 'field-invalid', params: { field: 'payments[0].amount' } },
      { code: 'field-invalid', params: { field: 'payments[0].dueDate' } },
      { code: 'field-invalid', params: { field: 'payments[0].isDeposit' } },
    ]);
  });

  it('refuses repeated payment ids and status chosen', () => {
    const twice = [payment('p1', { amount: 1 }), payment('p1', { amount: 2 })];
    expect(sanitizeBudgetPatch({ payments: twice, status: 'chosen' }).issues).toEqual([
      { code: 'field-repeated', params: { field: 'payments' } },
      { code: 'budget-choose-required' },
    ]);
  });

  it('checks rules across fields', () => {
    expect(budgetConsistencyIssues(budget('b'))).toEqual([{ code: 'budget-tier-required' }]);
    expect(budgetConsistencyIssues(budget('b', { pricingMode: 'fixed' }))).toEqual([
      { code: 'budget-fixed-amount-required' },
    ]);
    expect(budgetConsistencyIssues(fixed('b', 1, { payments: [payment('a'), payment('b')] }))).toEqual([
      { code: 'budget-remainder-repeated' },
    ]);
    expect(budgetConsistencyIssues(optionOne())).toEqual([]);
  });
});
