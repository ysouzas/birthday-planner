import type { BudgetWarning } from '@shared/budgets';
import type { BudgetStatus, IsoDate, Money } from '@shared/models';

/** Money is always EUR (docs/ui.md "Language and theme"); the event has no currency of its own. */
export const CURRENCY = 'EUR';

/** Pill per status: colour only where it means something (chosen = ok); the rest stays neutral or info. */
export const STATUS_PILL: Record<BudgetStatus, string> = {
  requested: 'pill-neutral',
  received: 'pill-info',
  chosen: 'pill-ok',
  discarded: 'pill-neutral',
};

/** Which warning the list shows when an option has several: the one that changes the price most. */
const WARNING_PRIORITY: readonly BudgetWarning['code'][] = [
  'belowMinimum',
  'expired',
  'staffPriceMissing',
  'belowTiers',
];

export function mainWarning(warnings: readonly BudgetWarning[]): BudgetWarning | null {
  return [...warnings].sort((a, b) => WARNING_PRIORITY.indexOf(a.code) - WARNING_PRIORITY.indexOf(b.code))[0] ?? null;
}

const PAD = 2;
const pad = (n: number): string => String(n).padStart(PAD, '0');

/** Today on this device's calendar, yyyy-MM-dd (decides "expired" and the day a payment is marked paid). */
export function todayIso(now: Date = new Date()): IsoDate {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(locale: string, cents: boolean): Intl.NumberFormat {
  const key = `${locale}:${cents}`;
  let found = formatters.get(key);
  if (!found) {
    const digits = cents ? 2 : 0;
    found = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: CURRENCY,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    formatters.set(key, found);
  }
  return found;
}

/** `€ 3.167,10`, or `€ 180` when there are no cents. */
export function formatMoney(amount: Money, locale: string): string {
  return formatter(locale, !Number.isInteger(amount)).format(amount);
}

/** Always with cents, for calculation lines. */
export function formatMoneyExact(amount: Money, locale: string): string {
  return formatter(locale, true).format(amount);
}

/** A yyyy-MM-dd day as "2 dez. 2026" / "2 Dec 2026", without time zone shifts. */
export function formatDay(day: IsoDate, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`)
  );
}

/** Only http(s) addresses become links; anything else stays text. */
export const isWebAddress = (value: string): boolean => /^https?:\/\//i.test(value.trim());
