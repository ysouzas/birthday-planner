import { Component, computed, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';

import { ConfirmRow } from '@components/confirm-row/confirm-row';
import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { BudgetsState } from '@core/budgets-state';
import { I18n } from '@core/i18n';
import { todayIso } from '@core/local-date';
import { computeBudget, paymentSchedule, sortTiers, tierIndexFor } from '@shared/budgets';

import { AdultsStepper } from './adults-stepper';
import { injectBudgetContext } from './budget-context';
import { BUDGET_DETAIL_TEXT } from './budget-detail.i18n';
import { BudgetForm } from './budget-form';
import { warningDetail } from './budget-labels';
import { formatDay, isWebAddress, STATUS_PILL } from './budget-view';
import { BUDGETS_TEXT } from './budgets.i18n';

import type { ElementRef } from '@angular/core';
import type { BudgetLine, BudgetWarning, ScheduledPayment } from '@shared/budgets';
import type { Headcount } from '@shared/guests';
import type { Budget, PriceTier } from '@shared/models';

interface TierRow {
  label: string;
  price: number;
  active: boolean;
}

/**
 * Budget detail (docs/ui.md): the simulator (adults only, never saved), the calculation line by line from
 * `computeBudget`, the tiers with the one in use, payments from `paymentSchedule` (mark paid writes a patch), what
 * is and is not included, the contact, and the actions: choose (demotes the previous choice), discard (asked first),
 * edit.
 */
@Component({
  selector: 'app-budget-detail',
  imports: [AdultsStepper, BudgetForm, ConfirmRow, PageHeadingDirective, RouterLink],
  templateUrl: './budget-detail.html',
  host: { class: 'flex w-full min-w-0 flex-col gap-3' },
})
export class BudgetDetail {
  private readonly i18n = inject(I18n);
  private readonly state = inject(BudgetsState);
  protected readonly t = this.i18n.for(BUDGET_DETAIL_TEXT);
  protected readonly labels = this.i18n.for(BUDGETS_TEXT);
  protected readonly ctx = injectBudgetContext();

  private readonly id = toSignal(inject(ActivatedRoute).paramMap.pipe(map(params => params.get('id') ?? '')), {
    initialValue: '',
  });
  protected readonly budget = computed(() => this.state.get(this.id()));

  /** The simulator: starts at the list's adults and follows it, until someone steps it. */
  protected readonly adults = linkedSignal(() => this.ctx.count().adults);
  protected readonly simulated = computed((): Headcount => ({ ...this.ctx.count(), adults: this.adults() }));

  /** False only on a cold start, before the copy on this device is read. */
  protected readonly loaded = this.state.loaded;
  protected readonly editing = signal(false);
  private readonly discardButton = viewChild<ElementRef<HTMLButtonElement>>('discardButton');
  protected readonly confirmingDiscard = signal(false);

  /** With the real list: what the status pills and payments are about. */
  protected readonly current = computed(() => {
    const budget = this.budget();
    return budget && computeBudget(budget, this.ctx.count(), this.ctx.today);
  });
  /** With the simulator: the calculation card. */
  protected readonly calc = computed(() => {
    const budget = this.budget();
    return budget && computeBudget(budget, this.simulated(), this.ctx.today);
  });
  protected readonly schedule = computed(() => {
    const budget = this.budget();
    const current = this.current();
    return budget && current ? paymentSchedule(budget, current.total) : undefined;
  });
  protected readonly tiers = computed((): TierRow[] => {
    const budget = this.budget();
    if (!budget || budget.pricingMode !== 'perPerson') {
      return [];
    }
    const sorted = sortTiers(budget.priceTiers);
    const active = tierIndexFor(sorted, this.adults());
    return sorted.map((tier, index) => ({
      label: this.tierLabel(tier, sorted[index + 1], index),
      price: tier.adultPrice,
      active: index === active,
    }));
  });
  protected readonly tierNote = computed(() => {
    const calc = this.calc();
    const active = this.tiers().find(tier => tier.active);
    if (!calc || calc.adultPrice === null || !active) {
      return null;
    }
    const price = this.ctx.moneyExact(calc.adultPrice);
    return calc.warnings.some(warning => warning.code === 'belowTiers')
      ? this.t('tierBelow', { price })
      : this.t('tierInUse', { tier: active.label, price });
  });

  protected readonly statusPill = STATUS_PILL;
  protected readonly sectionTitleClass = 'font-display text-[0.9375rem] font-bold';
  protected readonly lineClass = 'flex items-baseline justify-between gap-3 py-1.5 text-sm';
  protected readonly buttonClass =
    'flex min-h-11 flex-1 items-center justify-center rounded-lg border border-line-strong bg-surface px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

  protected warningText(warning: BudgetWarning): string {
    return warningDetail(this.labels, warning, this.ctx.locale());
  }

  protected lineLabel(line: BudgetLine, budget: Budget): string {
    switch (line.kind) {
      case 'adults':
        return this.perPerson(line.quantity, line.unitPrice, 'lineAdultsOne', 'lineAdults');
      case 'children':
        return this.perPerson(line.quantity, line.unitPrice, 'lineChildrenOne', 'lineChildren');
      case 'infants':
        return budget.infantFree
          ? this.t('lineInfantsFree', { n: line.quantity })
          : this.perPerson(line.quantity, line.unitPrice, 'lineInfantsOne', 'lineInfants');
      case 'staff':
        return budget.staffPrice === null
          ? this.t('lineStaffUnknown', { n: line.quantity })
          : this.t('lineStaff', { n: line.quantity, price: this.ctx.moneyExact(line.unitPrice) });
      case 'fixedAmount':
        return this.t('lineFixed');
      case 'item':
        return line.description;
    }
  }

  protected otherCounts(): string {
    const count = this.ctx.count();
    return this.labels('otherCounts', {
      children: count.payingChildren,
      infants: count.infants,
      staff: count.staff,
    });
  }

  protected due(payment: ScheduledPayment): string {
    return payment.dueDate ? this.t('dueOn', { date: this.day(payment.dueDate) }) : this.t('noDueDate');
  }

  protected day(date: string): string {
    return formatDay(date, this.ctx.locale());
  }

  protected webAddress(value: string): boolean {
    return isWebAddress(value);
  }

  /** `tel:` keeps only what a dialler reads. */
  protected telHref(phone: string): string {
    return `tel:${phone.replace(/[^\d+]/g, '')}`;
  }

  protected choose(budget: Budget): void {
    void this.state.choose(budget.id);
  }

  protected discard(budget: Budget): void {
    this.confirmingDiscard.set(false);
    void this.state.discard(budget.id);
  }

  /** Back to the button that asked, so keyboard and screen reader users keep their place. */
  protected cancelDiscard(): void {
    this.confirmingDiscard.set(false);
    this.discardButton()?.nativeElement.focus();
  }

  protected restore(budget: Budget): void {
    void this.state.patch(budget.id, { status: 'received' });
  }

  protected togglePaid(budget: Budget, payment: ScheduledPayment): void {
    void this.state.setPaymentPaid(budget.id, payment.id, payment.paid ? null : todayIso());
  }

  private perPerson(
    n: number,
    price: number,
    one: 'lineAdultsOne' | 'lineChildrenOne' | 'lineInfantsOne',
    many: 'lineAdults' | 'lineChildren' | 'lineInfants'
  ): string {
    const unit = this.ctx.moneyExact(price);
    return n === 1 ? this.t(one, { price: unit }) : this.t(many, { n, price: unit });
  }

  private tierLabel(tier: PriceTier, next: PriceTier | undefined, index: number): string {
    if (!next) {
      return index === 0 && tier.fromAdults === 0 ? this.t('tierAny') : this.t('tierFrom', { from: tier.fromAdults });
    }
    const to = next.fromAdults - 1;
    return index === 0 && tier.fromAdults === 0
      ? this.t('tierUpTo', { to })
      : this.t('tierBetween', { from: tier.fromAdults, to });
  }
}
