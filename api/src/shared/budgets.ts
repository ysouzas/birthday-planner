/**
 * Budget rules (docs/SPEC.md section 7.2): price tiers, the total of one option with VAT and staff, payments, the
 * party total over every category, choosing one option per category, and the budget patch whitelist.
 *
 * Money is computed unrounded and rounded to cents only in the answer.
 *
 * This file imports only shared code: it is compiled by both the API and the app (`@shared/budgets`).
 */
import type { Issue } from './errors.js';
import {
  accepted,
  docId,
  flag,
  freeText,
  integerIn,
  isActive,
  isoDate,
  listOf,
  money,
  nullable,
  numberIn,
  oneOf,
  optional,
  recordOf,
  rejected,
  requiredText,
  roundMoney,
  sanitizePatch,
  withDefault,
} from './guests.js';
import type { FieldReader, FieldReaders, Headcount, PatchResult } from './guests.js';
import { BUDGET_CATEGORIES, BUDGET_STATUSES, PRICING_MODES } from './models.js';
import type {
  BaseDoc,
  Budget,
  BudgetCategory,
  BudgetContact,
  FixedItem,
  Id,
  IsoDate,
  Money,
  Payment,
  PriceTier,
} from './models.js';

const PERCENT = 100;

// ---------------------------------------------------------------------------------------------------------------
// One option
// ---------------------------------------------------------------------------------------------------------------

export interface AdultPrice {
  adultPrice: Money;
  /** Fewer adults than the first tier: its price is used, and it may go up. */
  belowTiers: boolean;
}

const byFromAdults = (a: PriceTier, b: PriceTier): number => a.fromAdults - b.fromAdults;

/** The tiers in `fromAdults` order (a copy). */
export const sortTiers = (tiers: readonly PriceTier[]): PriceTier[] => [...tiers].sort(byFromAdults);

/**
 * Index, in sortTiers order, of the tier that prices `adults`: the highest with `fromAdults <= adults`, else the
 * first one. -1 without tiers.
 */
export function tierIndexFor(tiers: readonly PriceTier[], adults: number): number {
  const reached = sortTiers(tiers).filter(tier => tier.fromAdults <= adults).length - 1;
  return reached >= 0 ? reached : tiers.length > 0 ? 0 : -1;
}

/** Price of the highest tier with `fromAdults <= adults`; below the first tier, the first one (`belowTiers`). */
export function adultPriceFor(tiers: readonly PriceTier[], adults: number): AdultPrice {
  const sorted = sortTiers(tiers);
  const tier = sorted[tierIndexFor(sorted, adults)];
  if (!tier) {
    return { adultPrice: 0, belowTiers: false };
  }
  return { adultPrice: tier.adultPrice, belowTiers: adults < tier.fromAdults };
}

export const PER_PERSON_LINE_KINDS = ['adults', 'children', 'infants', 'staff'] as const;
export type PerPersonLineKind = (typeof PER_PERSON_LINE_KINDS)[number];

export type BudgetLine =
  | { kind: PerPersonLineKind; quantity: number; unitPrice: Money; amount: Money }
  | { kind: 'fixedAmount'; amount: Money }
  | { kind: 'item'; itemId: Id; description: string; amount: Money };

export type BudgetWarning =
  | { code: 'belowMinimum'; minAdults: number }
  | { code: 'belowTiers'; firstTierFrom: number }
  | { code: 'staffPriceMissing'; staff: number }
  | { code: 'expired'; validUntil: IsoDate };

export interface BudgetTotal {
  /** Price per adult at the current tier; null in fixed mode. */
  adultPrice: Money | null;
  lines: BudgetLine[];
  subtotal: Money;
  vat: Money;
  total: Money;
  warnings: BudgetWarning[];
}

interface PricedPart {
  adultPrice: Money | null;
  lines: BudgetLine[];
  warnings: BudgetWarning[];
}

function perPersonLine(kind: PerPersonLineKind, quantity: number, unitPrice: Money): BudgetLine[] {
  return quantity > 0 ? [{ kind, quantity, unitPrice, amount: quantity * unitPrice }] : [];
}

/** Staff never counts for the tier nor for the minimum; infants pay the kids menu unless `infantFree`. */
function perPersonPart(budget: Budget, count: Headcount): PricedPart {
  const { adultPrice, belowTiers } = adultPriceFor(budget.priceTiers, count.adults);
  const firstTierFrom = Math.min(...budget.priceTiers.map(tier => tier.fromAdults));
  const staffPriceMissing = budget.staffPrice === null && count.staff > 0;
  return {
    adultPrice,
    lines: [
      ...perPersonLine('adults', count.adults, adultPrice),
      ...perPersonLine('children', count.payingChildren, budget.childPrice),
      ...perPersonLine('infants', count.infants, budget.infantFree ? 0 : budget.childPrice),
      ...perPersonLine('staff', count.staff, budget.staffPrice ?? 0),
    ],
    warnings: [
      ...(belowTiers ? [{ code: 'belowTiers', firstTierFrom } as const] : []),
      ...(staffPriceMissing ? [{ code: 'staffPriceMissing', staff: count.staff } as const] : []),
    ],
  };
}

function fixedPart(budget: Budget): PricedPart {
  return { adultPrice: null, lines: [{ kind: 'fixedAmount', amount: budget.fixedAmount ?? 0 }], warnings: [] };
}

function includedItemLines(budget: Budget): BudgetLine[] {
  return budget.fixedItems
    .filter(item => item.included)
    .map(item => ({ kind: 'item', itemId: item.id, description: item.description, amount: item.amount }));
}

function belowMinimumWarning(budget: Budget, count: Headcount): BudgetWarning[] {
  return budget.minAdults !== null && count.adults < budget.minAdults
    ? [{ code: 'belowMinimum', minAdults: budget.minAdults }]
    : [];
}

function expiredWarning(budget: Budget, today: IsoDate): BudgetWarning[] {
  return budget.validUntil !== undefined && today > budget.validUntil
    ? [{ code: 'expired', validUntil: budget.validUntil }]
    : [];
}

const roundLine = (line: BudgetLine): BudgetLine => ({ ...line, amount: roundMoney(line.amount) });

/**
 * Total of one option for a headcount (the list's, or the simulator's). `today` (yyyy-MM-dd) decides `expired`.
 * subtotal = people (or the fixed amount) + included extras; vat = 0 when prices include it.
 */
export function computeBudget(budget: Budget, count: Headcount, today: IsoDate): BudgetTotal {
  const priced = budget.pricingMode === 'fixed' ? fixedPart(budget) : perPersonPart(budget, count);
  const lines = [...priced.lines, ...includedItemLines(budget)];
  const subtotal = lines.reduce((sum, line) => sum + line.amount, 0);
  const vat = budget.pricesIncludeVat ? 0 : (subtotal * budget.vatPercent) / PERCENT;
  return {
    adultPrice: priced.adultPrice,
    lines: lines.map(roundLine),
    subtotal: roundMoney(subtotal),
    vat: roundMoney(vat),
    total: roundMoney(subtotal + vat),
    warnings: [...belowMinimumWarning(budget, count), ...priced.warnings, ...expiredWarning(budget, today)],
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------------------------------------------

export interface ScheduledPayment extends Payment {
  /** `amount`, or for the "whatever is left" payment: total minus the other payments (never below 0). */
  resolvedAmount: Money;
  paid: boolean;
}

export interface PaymentSchedule {
  payments: ScheduledPayment[];
  paid: Money;
  remaining: Money;
  /** The unpaid payment with the earliest due date. */
  nextDue: ScheduledPayment | null;
}

/**
 * Payments of an option against its total. The first payment with `amount: null` takes what is left; a second
 * one would get 0.
 */
export function paymentSchedule(budget: Budget, total: Money): PaymentSchedule {
  const fixedSum = budget.payments.reduce((sum, payment) => sum + (payment.amount ?? 0), 0);
  const firstRemainder = budget.payments.find(payment => payment.amount === null);
  const payments = budget.payments.map((payment): ScheduledPayment => ({
    ...payment,
    resolvedAmount: roundMoney(payment.amount ?? (payment === firstRemainder ? Math.max(0, total - fixedSum) : 0)),
    paid: payment.paidAt !== null,
  }));
  const paid = payments.filter(payment => payment.paid).reduce((sum, payment) => sum + payment.resolvedAmount, 0);
  const nextDue =
    payments
      .filter(
        (payment): payment is ScheduledPayment & { dueDate: IsoDate } => !payment.paid && payment.dueDate !== null
      )
      .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0))[0] ?? null;
  return { payments, paid: roundMoney(paid), remaining: roundMoney(total - paid), nextDue };
}

// ---------------------------------------------------------------------------------------------------------------
// Party
// ---------------------------------------------------------------------------------------------------------------

export interface MoneyRange {
  min: Money;
  max: Money;
}

/** Options that still compete: active and not discarded. */
const isOpenOption = (budget: Budget): boolean => isActive(budget) && budget.status !== 'discarded';

/** Lowest and highest total among the open options given (one category); null when there is none. */
export function categoryRange(options: readonly Budget[], count: Headcount, today: IsoDate): MoneyRange | null {
  const totals = options.filter(isOpenOption).map(option => computeBudget(option, count, today).total);
  return totals.length > 0 ? { min: Math.min(...totals), max: Math.max(...totals) } : null;
}

export interface CategoryTotal {
  category: BudgetCategory;
  chosen: { budgetId: Id; total: Money; paid: Money } | null;
  /** The chosen total twice, or min..max of the open options when nothing is chosen. */
  range: MoneyRange;
}

export interface PartyTotals {
  /** Categories with at least one open option, in BUDGET_CATEGORIES order. */
  categories: CategoryTotal[];
  chosenTotal: Money;
  /** Chosen totals plus each undecided category's range. */
  range: MoneyRange;
  /** Paid on chosen options. */
  paid: Money;
  remaining: MoneyRange;
  /** planned − range (min = planned − range.max); null without a planned ceiling. */
  plannedGap: MoneyRange | null;
}

function categoryTotal(
  category: BudgetCategory,
  options: Budget[],
  count: Headcount,
  today: IsoDate
): CategoryTotal | null {
  const chosen = options.find(option => option.status === 'chosen');
  if (chosen) {
    const { total } = computeBudget(chosen, count, today);
    const { paid } = paymentSchedule(chosen, total);
    return { category, chosen: { budgetId: chosen.id, total, paid }, range: { min: total, max: total } };
  }
  const range = categoryRange(options, count, today);
  return range ? { category, chosen: null, range } : null;
}

/** The party total: chosen options plus a range for undecided categories, paid so far and the planned gap. */
export function partyTotals(
  budgets: readonly Budget[],
  count: Headcount,
  planned: Money | undefined,
  today: IsoDate
): PartyTotals {
  const open = budgets.filter(isOpenOption);
  const categories = BUDGET_CATEGORIES.flatMap(
    category =>
      categoryTotal(
        category,
        open.filter(option => option.category === category),
        count,
        today
      ) ?? []
  );
  const sum = (pick: (total: CategoryTotal) => number) =>
    roundMoney(categories.reduce((acc, total) => acc + pick(total), 0));
  const range = { min: sum(total => total.range.min), max: sum(total => total.range.max) };
  const paid = sum(total => total.chosen?.paid ?? 0);
  return {
    categories,
    chosenTotal: sum(total => total.chosen?.total ?? 0),
    range,
    paid,
    remaining: { min: roundMoney(range.min - paid), max: roundMoney(range.max - paid) },
    plannedGap:
      planned === undefined ? null : { min: roundMoney(planned - range.max), max: roundMoney(planned - range.min) },
  };
}

/** Choosing an option: it becomes `chosen`, the category's previous choice goes back to `received`. */
export function chooseBudget(budgets: readonly Budget[], id: Id): Budget[] {
  const target = budgets.find(budget => budget.id === id && isActive(budget));
  if (!target || target.status === 'chosen') {
    return [];
  }
  const demoted = budgets
    .filter(budget => isActive(budget) && budget.category === target.category && budget.status === 'chosen')
    .map((budget): Budget => ({ ...budget, status: 'received' }));
  return [{ ...target, status: 'chosen' }, ...demoted];
}

// ---------------------------------------------------------------------------------------------------------------
// Patch
// ---------------------------------------------------------------------------------------------------------------

export type BudgetFields = Omit<Budget, keyof BaseDoc>;

export const MAX_VENDOR = 80;
export const MAX_BUDGET_TITLE = 120;
export const MAX_DESCRIPTION = 120;
export const MAX_CONTACT_FIELD = 200;
export const MAX_LIST_ITEM = 200;
export const MAX_LIST_ITEMS = 50;
export const MAX_BUDGET_NOTES = 4000;
export const MAX_TIERS = 10;
export const MAX_FIXED_ITEMS = 30;
export const MAX_PAYMENTS = 20;
export const MAX_PEOPLE = 2000;
export const MAX_UNIT_PRICE = 10_000;
export const MAX_AMOUNT = 1_000_000;

const priceTierReader = recordOf<PriceTier>({
  fromAdults: integerIn(0, MAX_PEOPLE),
  adultPrice: money(MAX_UNIT_PRICE),
});

/** Tiers come back sorted by `fromAdults`; two tiers may not start at the same number. */
const priceTiersReader: FieldReader<PriceTier[]> = (value, field) => {
  const read = listOf(priceTierReader, MAX_TIERS)(value, field);
  if (!read.ok) {
    return read;
  }
  const sorted = [...read.value].sort(byFromAdults);
  return sorted.some((tier, index) => index > 0 && tier.fromAdults === sorted[index - 1].fromAdults)
    ? rejected([{ code: 'budget-tiers-repeated' }])
    : accepted(sorted);
};

const fixedItemReader = recordOf<FixedItem>({
  id: docId,
  description: requiredText(MAX_DESCRIPTION),
  amount: money(MAX_AMOUNT),
  optional: flag,
  included: flag,
});

const paymentReader = recordOf<Payment>({
  id: docId,
  description: requiredText(MAX_DESCRIPTION),
  amount: nullable(money(MAX_AMOUNT)),
  dueDate: nullable(isoDate),
  paidAt: nullable(isoDate),
  isDeposit: flag,
});

const contactText = withDefault(freeText(MAX_CONTACT_FIELD), '');
const contactReader = recordOf<BudgetContact>({
  name: contactText,
  phone: contactText,
  email: contactText,
  website: contactText,
  address: contactText,
});

/** A list of nested records whose `id`s may not repeat. */
const withDistinctIds =
  <V extends { id: Id }>(reader: FieldReader<V[]>): FieldReader<V[]> =>
  (value, field) => {
    const read = reader(value, field);
    return read.ok && new Set(read.value.map(item => item.id)).size !== read.value.length
      ? rejected([{ code: 'field-repeated', params: { field } }])
      : read;
  };

const textListReader = listOf(requiredText(MAX_LIST_ITEM), MAX_LIST_ITEMS);

export const BUDGET_FIELD_READERS: FieldReaders<BudgetFields> = {
  category: oneOf(BUDGET_CATEGORIES),
  vendor: requiredText(MAX_VENDOR),
  title: requiredText(MAX_BUDGET_TITLE),
  status: oneOf(BUDGET_STATUSES),
  pricingMode: oneOf(PRICING_MODES),
  priceTiers: priceTiersReader,
  childPrice: money(MAX_UNIT_PRICE),
  staffPrice: nullable(money(MAX_UNIT_PRICE)),
  infantFree: flag,
  minAdults: nullable(integerIn(0, MAX_PEOPLE)),
  fixedAmount: nullable(money(MAX_AMOUNT)),
  fixedItems: withDistinctIds(listOf(fixedItemReader, MAX_FIXED_ITEMS)),
  vatPercent: numberIn(0, PERCENT),
  pricesIncludeVat: flag,
  payments: withDistinctIds(listOf(paymentReader, MAX_PAYMENTS)),
  contact: contactReader,
  includes: textListReader,
  excludes: textListReader,
  notes: freeText(MAX_BUDGET_NOTES),
  validUntil: optional(isoDate),
};

/** A new option needs these; every other field can start from BUDGET_DEFAULTS. */
export const NEW_BUDGET_REQUIRED = ['category', 'vendor', 'title', 'status', 'pricingMode'] as const;

export const BUDGET_DEFAULTS: Omit<BudgetFields, (typeof NEW_BUDGET_REQUIRED)[number] | 'validUntil'> = {
  priceTiers: [],
  childPrice: 0,
  staffPrice: null,
  infantFree: true,
  minAdults: null,
  fixedAmount: null,
  fixedItems: [],
  vatPercent: 0,
  pricesIncludeVat: false,
  payments: [],
  contact: { name: '', phone: '', email: '', website: '', address: '' },
  includes: [],
  excludes: [],
  notes: '',
};

/** Whitelist, types and lengths of a budget patch. `chosen` only through chooseBudget (one per category). */
export function sanitizeBudgetPatch(input: unknown): PatchResult<BudgetFields> {
  const result = sanitizePatch(input, BUDGET_FIELD_READERS);
  const choose: Issue[] = result.patch.status === 'chosen' ? [{ code: 'budget-choose-required' }] : [];
  return { patch: result.patch, issues: [...result.issues, ...choose] };
}

/** Rules across fields of a budget as it will be saved (after the merge). */
export function budgetConsistencyIssues(budget: BudgetFields): Issue[] {
  if (budget.pricingMode === 'perPerson' && budget.priceTiers.length === 0) {
    return [{ code: 'budget-tier-required' }];
  }
  if (budget.pricingMode === 'fixed' && budget.fixedAmount === null) {
    return [{ code: 'budget-fixed-amount-required' }];
  }
  if (budget.payments.filter(payment => payment.amount === null).length > 1) {
    return [{ code: 'budget-remainder-repeated' }];
  }
  return [];
}
