import { BUDGET_DEFAULTS } from '@shared/budgets';

import type { Budget, BudgetCategory, BudgetStatus, Id, IsoDate, PricingMode } from '@shared/models';

/**
 * The edit form's model: numbers stay text while typing (so "54,50" and "54.50" both work) and become numbers only
 * in `draftFields`. Validation is not here: the shared `sanitizeBudgetPatch` and `budgetConsistencyIssues` decide.
 */
export interface TierDraft {
  fromAdults: string;
  adultPrice: string;
}

export interface ItemDraft {
  id: Id;
  description: string;
  amount: string;
  optional: boolean;
  included: boolean;
}

export interface PaymentDraft {
  id: Id;
  description: string;
  /** Empty = "whatever is left". */
  amount: string;
  /** yyyy-MM-dd from the date field, empty = no date. */
  dueDate: string;
  isDeposit: boolean;
}

export interface BudgetDraft {
  vendor: string;
  title: string;
  category: BudgetCategory;
  status: BudgetStatus;
  pricingMode: PricingMode;
  priceTiers: TierDraft[];
  childPrice: string;
  infantFree: boolean;
  /** Empty = to be confirmed. */
  staffPrice: string;
  /** Empty = no minimum. */
  minAdults: string;
  fixedAmount: string;
  vatPercent: string;
  pricesIncludeVat: boolean;
  fixedItems: ItemDraft[];
  payments: PaymentDraft[];
  notes: string;
}

/** The fields the form edits; contact, lists and validity stay as they are. */
export type DraftFields = Pick<
  Budget,
  | 'vendor'
  | 'title'
  | 'category'
  | 'status'
  | 'pricingMode'
  | 'priceTiers'
  | 'childPrice'
  | 'infantFree'
  | 'staffPrice'
  | 'minAdults'
  | 'fixedAmount'
  | 'vatPercent'
  | 'pricesIncludeVat'
  | 'fixedItems'
  | 'payments'
  | 'notes'
>;

/** A new quote starts as received: most come in by e-mail before anyone types them. */
const NEW_STATUS: BudgetStatus = 'received';

const numberText = (value: number | null): string => (value === null ? '' : String(value));

export function draftFrom(budget: Budget | undefined, category: BudgetCategory): BudgetDraft {
  const source = budget ?? {
    ...BUDGET_DEFAULTS,
    vendor: '',
    title: '',
    category,
    status: NEW_STATUS,
    pricingMode: 'perPerson' as const,
  };
  return {
    vendor: source.vendor,
    title: source.title,
    category: source.category,
    status: source.status,
    pricingMode: source.pricingMode,
    priceTiers: source.priceTiers.map(tier => ({
      fromAdults: String(tier.fromAdults),
      adultPrice: String(tier.adultPrice),
    })),
    childPrice: String(source.childPrice),
    infantFree: source.infantFree,
    staffPrice: numberText(source.staffPrice),
    minAdults: numberText(source.minAdults),
    fixedAmount: numberText(source.fixedAmount),
    vatPercent: String(source.vatPercent),
    pricesIncludeVat: source.pricesIncludeVat,
    fixedItems: source.fixedItems.map(item => ({ ...item, amount: String(item.amount) })),
    payments: source.payments.map(payment => ({
      id: payment.id,
      description: payment.description,
      amount: numberText(payment.amount),
      dueDate: payment.dueDate ?? '',
      isDeposit: payment.isDeposit,
    })),
    notes: source.notes,
  };
}

/**
 * A typed number: "1.234,50", "1234.5" and "54,5" all read. Empty → null; anything else that is not a number →
 * NaN, which the shared readers refuse with the field's name.
 */
export function parseDecimal(text: string): number | null {
  const trimmed = text.trim().replace(/\s/g, '');
  if (trimmed === '') {
    return null;
  }
  const normal = trimmed.includes(',') ? trimmed.replace(/\./g, '').replace(',', '.') : trimmed;
  return /^-?\d*\.?\d+$/.test(normal) ? Number(normal) : NaN;
}

/** Required numbers: empty is not a value. */
const required = (text: string): number => parseDecimal(text) ?? NaN;
/** Numbers with a default: empty means 0. */
const orZero = (text: string): number => parseDecimal(text) ?? 0;

/** The draft as budget fields. `paidAt` is not edited here: it comes from the saved payment (marked in the detail). */
export function draftFields(draft: BudgetDraft, saved: Budget | undefined): DraftFields {
  const paidAt = new Map<Id, IsoDate | null>(saved?.payments.map(payment => [payment.id, payment.paidAt]) ?? []);
  return {
    vendor: draft.vendor,
    title: draft.title,
    category: draft.category,
    status: draft.status,
    pricingMode: draft.pricingMode,
    priceTiers: draft.priceTiers.map(tier => ({
      fromAdults: required(tier.fromAdults),
      adultPrice: required(tier.adultPrice),
    })),
    childPrice: orZero(draft.childPrice),
    infantFree: draft.infantFree,
    staffPrice: parseDecimal(draft.staffPrice),
    minAdults: parseDecimal(draft.minAdults),
    fixedAmount: parseDecimal(draft.fixedAmount),
    vatPercent: orZero(draft.vatPercent),
    pricesIncludeVat: draft.pricesIncludeVat,
    fixedItems: draft.fixedItems.map(item => ({ ...item, amount: required(item.amount) })),
    payments: draft.payments.map(payment => ({
      id: payment.id,
      description: payment.description,
      amount: parseDecimal(payment.amount),
      dueDate: payment.dueDate === '' ? null : payment.dueDate,
      paidAt: paidAt.get(payment.id) ?? null,
      isDeposit: payment.isDeposit,
    })),
    notes: draft.notes,
  };
}

/** JSON with sorted keys, so two equal values compare equal whatever order their keys came in. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
      : inner
  );
}

/** Only the fields that differ from the saved budget: a patch never resends what did not change. */
export function changedFields(fields: DraftFields, saved: Budget): Partial<DraftFields> {
  return Object.fromEntries(
    Object.entries(fields).filter(([key, value]) => canonical(value) !== canonical(saved[key as keyof DraftFields]))
  ) as Partial<DraftFields>;
}

export const emptyTier = (): TierDraft => ({ fromAdults: '', adultPrice: '' });

export const emptyItem = (): ItemDraft => ({
  id: crypto.randomUUID(),
  description: '',
  amount: '',
  optional: false,
  included: true,
});

export const emptyPayment = (): PaymentDraft => ({
  id: crypto.randomUUID(),
  description: '',
  amount: '',
  dueDate: '',
  isDeposit: false,
});
