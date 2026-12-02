import { formatDay } from './budget-view';

import type { BUDGETS_TEXT } from './budgets.i18n';
import type { Translate } from '@core/i18n';
import type { BudgetWarning } from '@shared/budgets';

export type BudgetsTranslate = Translate<typeof BUDGETS_TEXT>;

/** The short pill text of a warning ("Abaixo do mínimo"). */
export function warningLabel(t: BudgetsTranslate, warning: BudgetWarning): string {
  return t(`warning_${warning.code}`);
}

/** The full sentence of a warning, with its number or date. */
export function warningDetail(t: BudgetsTranslate, warning: BudgetWarning, locale: string): string {
  switch (warning.code) {
    case 'belowMinimum':
      return t('warningLong_belowMinimum', { n: warning.minAdults });
    case 'belowTiers':
      return t('warningLong_belowTiers', { n: warning.firstTierFrom });
    case 'staffPriceMissing':
      return t('warningLong_staffPriceMissing', { n: warning.staff });
    case 'expired':
      return t('warningLong_expired', { date: formatDay(warning.validUntil, locale) });
  }
}
