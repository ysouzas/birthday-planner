import { Component, computed, inject, linkedSignal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';

import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { BudgetsState } from '@core/budgets-state';
import { I18n } from '@core/i18n';
import { listText } from '@core/list-format';
import { categoryRange, computeBudget, paymentSchedule } from '@shared/budgets';
import { BUDGET_CATEGORIES } from '@shared/models';

import { AdultsStepper } from './adults-stepper';
import { injectBudgetContext } from './budget-context';
import { BUDGET_COMPARE_TEXT } from './budget-compare.i18n';
import { STATUS_PILL } from './budget-view';
import { BUDGETS_TEXT } from './budgets.i18n';

import type { BudgetTotal } from '@shared/budgets';
import type { Headcount } from '@shared/guests';
import type { Budget, BudgetCategory, Id, Money } from '@shared/models';

/** Spec 7.2: up to 4 options side by side. */
export const MAX_COMPARED = 4;

interface Column {
  budget: Budget;
  name: string;
  result: BudgetTotal;
  deposit: Money | null;
  best: boolean;
  belowMinimum: boolean;
}

const isCategory = (value: string): value is BudgetCategory => BUDGET_CATEGORIES.some(category => category === value);

/**
 * Compare options (docs/ui.md): the open options of one category side by side at a simulated number of adults (never
 * saved): total (the lowest in ok), price per adult at the tier in use, child, minimum, extras, deposit, staff,
 * includes / leaves out and status, a below-minimum note, and "choose the cheapest". On a phone the table scrolls
 * inside its card, with the row names sticky.
 */
@Component({
  selector: 'app-budget-compare',
  imports: [AdultsStepper, PageHeadingDirective, RouterLink],
  templateUrl: './budget-compare.html',
  host: { class: 'flex w-full min-w-0 flex-col gap-3 lg:max-w-5xl' },
})
export class BudgetCompare {
  private readonly i18n = inject(I18n);
  private readonly state = inject(BudgetsState);
  protected readonly t = this.i18n.for(BUDGET_COMPARE_TEXT);
  protected readonly labels = this.i18n.for(BUDGETS_TEXT);
  protected readonly ctx = injectBudgetContext();

  private readonly param = toSignal(inject(ActivatedRoute).paramMap.pipe(map(params => params.get('category') ?? '')), {
    initialValue: '',
  });
  protected readonly category = computed(() => {
    const value = this.param();
    return isCategory(value) ? value : null;
  });

  protected readonly adults = linkedSignal(() => this.ctx.count().adults);
  private readonly simulated = computed((): Headcount => ({ ...this.ctx.count(), adults: this.adults() }));

  /** Open options of the category, cheapest first at the real list (columns do not jump while simulating). */
  private readonly options = computed(() => {
    const category = this.category();
    const count = this.ctx.count();
    return this.state
      .budgets()
      .filter(budget => budget.category === category && budget.status !== 'discarded')
      .map(budget => ({ budget, total: computeBudget(budget, count, this.ctx.today).total }))
      .sort((a, b) => a.total - b.total)
      .map(option => option.budget);
  });
  protected readonly optionCount = computed(() => this.options().length);

  protected readonly columns = computed((): Column[] => {
    const shown = this.options().slice(0, MAX_COMPARED);
    const count = this.simulated();
    const lowest = categoryRange(shown, count, this.ctx.today)?.min;
    return shown.map(budget => {
      const result = computeBudget(budget, count, this.ctx.today);
      const deposit = paymentSchedule(budget, result.total).payments.find(payment => payment.isDeposit);
      return {
        budget,
        name: this.labels('optionName', { vendor: budget.vendor, title: budget.title }),
        result,
        deposit: deposit?.resolvedAmount ?? null,
        best: result.total === lowest,
        belowMinimum: result.warnings.some(warning => warning.code === 'belowMinimum'),
      };
    });
  });

  protected readonly cheapest = computed(() => this.columns().find(column => column.best) ?? null);

  protected readonly belowMinimumNote = computed(() => {
    const names = this.columns()
      .filter(column => column.belowMinimum)
      .map(column => column.name);
    return names.length > 0 ? this.t('belowMinimum', { names: listText(this.i18n.locale(), names) }) : null;
  });

  protected readonly statusPill = STATUS_PILL;
  protected readonly maxCompared = MAX_COMPARED;
  protected readonly rowHeadClass =
    'sticky left-0 z-10 bg-surface py-2 pr-3 text-left align-top text-xs font-medium whitespace-nowrap text-muted';
  protected readonly cellClass = 'min-w-36 px-2 py-2 align-top';

  protected otherCounts(): string {
    const count = this.ctx.count();
    return this.t('adultsLabel', { children: count.payingChildren, infants: count.infants, staff: count.staff });
  }

  protected subtitle(): string {
    const category = this.category();
    const n = this.optionCount();
    const name = category ? this.labels(`category_${category}`) : '';
    return n === 1 ? this.t('subtitleOne', { category: name }) : this.t('subtitleMany', { category: name, n });
  }

  protected extras(budget: Budget): string {
    const included = budget.fixedItems.filter(item => item.included).map(item => item.description);
    return included.length > 0 ? listText(this.i18n.locale(), included) : this.t('none');
  }

  protected list(lines: readonly string[]): string {
    return lines.length > 0 ? listText(this.i18n.locale(), lines) : this.t('none');
  }

  protected choose(id: Id): void {
    void this.state.choose(id);
  }

  protected chooseCheapest(): void {
    const cheapest = this.cheapest();
    if (cheapest && cheapest.budget.status !== 'chosen') {
      void this.state.choose(cheapest.budget.id);
    }
  }
}
