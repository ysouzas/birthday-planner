import { computed, inject } from '@angular/core';

import { EventState } from '@core/event-state';
import { GuestsState } from '@core/guests-state';
import { I18n } from '@core/i18n';
import { todayIso } from '@core/local-date';
import { headcount } from '@shared/guests';

import { formatMoney, formatMoneyExact } from './budget-view';

import type { Signal } from '@angular/core';
import type { Headcount } from '@shared/guests';
import type { HeadcountBasis, Money } from '@shared/models';

/** Until the event doc arrives, count confirmed and pending guests (the event's default). */
const DEFAULT_BASIS: HeadcountBasis = 'confirmedAndPending';

/** What every budget screen reads: the current headcount, today and money in the device language. */
export interface BudgetContext {
  /** The guest list counted on the event's basis (effective RSVP). */
  count: Signal<Headcount>;
  /** yyyy-MM-dd on this device, read once per screen. */
  today: string;
  money: (amount: Money) => string;
  moneyExact: (amount: Money) => string;
  locale: Signal<string>;
}

/** Call from a component's field initialisers (it injects). */
export function injectBudgetContext(): BudgetContext {
  const guests = inject(GuestsState);
  const event = inject(EventState);
  const i18n = inject(I18n);
  return {
    count: computed(() => headcount(guests.guests(), event.event()?.headcountBasis ?? DEFAULT_BASIS)),
    today: todayIso(),
    money: amount => formatMoney(amount, i18n.locale()),
    moneyExact: amount => formatMoneyExact(amount, i18n.locale()),
    locale: i18n.locale,
  };
}
