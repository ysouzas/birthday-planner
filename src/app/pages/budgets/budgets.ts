import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { BudgetsState } from '@core/budgets-state';
import { EventState } from '@core/event-state';
import { I18n } from '@core/i18n';
import { computeBudget, partyTotals } from '@shared/budgets';
import { BUDGET_CATEGORIES } from '@shared/models';

import { injectBudgetContext } from './budget-context';
import { warningLabel } from './budget-labels';
import { mainWarning, STATUS_PILL } from './budget-view';
import { BUDGETS_TEXT } from './budgets.i18n';

import type { BudgetTotal, BudgetWarning, CategoryTotal, MoneyRange } from '@shared/budgets';
import type { Budget, BudgetCategory, BudgetStatus, Id } from '@shared/models';

type GroupStatus = 'chosen' | 'none' | 'empty';

interface OptionRow {
  budget: Budget;
  result: BudgetTotal;
  warning: BudgetWarning | null;
}

interface CategoryGroup {
  category: BudgetCategory;
  status: GroupStatus;
  rows: OptionRow[];
  /** Options still competing (not discarded). */
  openCount: number;
  range: MoneyRange | null;
}

const GROUP_PILL: Record<GroupStatus, string> = { chosen: 'pill-ok', none: 'pill-warn', empty: 'pill-neutral' };

/** Chosen first, then received, requested and discarded last; cheaper first inside each. */
const STATUS_RANK: Record<BudgetStatus, number> = { chosen: 0, received: 1, requested: 2, discarded: 3 };
const byRankThenTotal = (a: OptionRow, b: OptionRow): number =>
  STATUS_RANK[a.budget.status] - STATUS_RANK[b.budget.status] || a.result.total - b.result.total;

/** Below this many open options a category has nothing to compare. */
const MIN_TO_COMPARE = 2;

/**
 * Budgets (docs/SPEC.md 7.2 and 10, docs/ui.md "Budgets"): the party total (chosen options plus a range for
 * undecided categories, paid, still to pay, the ceiling) and one group per category with its options. Every number
 * comes from `@shared/budgets` over the current headcount. The detail and the new form open in the outlet: beside
 * the list from 1024 px, instead of it on a phone.
 */
@Component({
  selector: 'app-budgets',
  imports: [PageHeadingDirective, RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './budgets.html',
  host: { class: 'flex w-full min-w-0 flex-col gap-3 lg:flex-row lg:items-start lg:gap-6' },
})
export class Budgets {
  private readonly i18n = inject(I18n);
  private readonly state = inject(BudgetsState);
  private readonly event = inject(EventState);
  protected readonly t = this.i18n.for(BUDGETS_TEXT);
  protected readonly ctx = injectBudgetContext();

  /** A detail or the new form is open in the outlet. */
  protected readonly panelOpen = signal(false);

  protected readonly totals = computed(() =>
    partyTotals(this.state.budgets(), this.ctx.count(), this.event.event()?.plannedBudget, this.ctx.today)
  );

  protected readonly groups = computed((): CategoryGroup[] => {
    const count = this.ctx.count();
    const byCategory = new Map<BudgetCategory, CategoryTotal>(this.totals().categories.map(c => [c.category, c]));
    return BUDGET_CATEGORIES.flatMap(category => {
      const options = this.state.budgets().filter(budget => budget.category === category);
      if (options.length === 0) {
        return [];
      }
      const total = byCategory.get(category);
      const rows = options
        .map((budget): OptionRow => {
          const result = computeBudget(budget, count, this.ctx.today);
          return { budget, result, warning: mainWarning(result.warnings) };
        })
        .sort(byRankThenTotal);
      return [
        {
          category,
          status: total?.chosen ? 'chosen' : total ? 'none' : 'empty',
          rows,
          openCount: options.filter(budget => budget.status !== 'discarded').length,
          range: total?.range ?? null,
        },
      ];
    });
  });

  /** Categories without a single budget: one line of shortcuts to add the first. */
  protected readonly emptyCategories = computed(() => {
    const used = new Set(this.state.budgets().map(budget => budget.category));
    return BUDGET_CATEGORIES.filter(category => !used.has(category));
  });

  protected readonly explanation = computed(() => {
    const totals = this.totals();
    if (totals.categories.length === 0) {
      return [this.t('explainNothing')];
    }
    const chosen = totals.categories.some(c => c.chosen)
      ? [this.t('explainChosen', { amount: this.ctx.money(totals.chosenTotal) })]
      : [];
    const open = totals.categories.filter(c => !c.chosen).map(c => this.openSentence(c));
    return [...chosen, ...open];
  });

  protected readonly ceilingText = computed(() => {
    const planned = this.event.event()?.plannedBudget;
    const gap = this.totals().plannedGap;
    if (planned === undefined || !gap) {
      return this.t('noCeiling');
    }
    const ceiling = this.t('ceiling', { amount: this.ctx.money(planned) });
    const rest =
      gap.min < 0
        ? this.t('ceilingOver', { amount: this.ctx.money(-gap.min) })
        : this.t('ceilingLeft', { range: this.range(gap) });
    return `${ceiling} ${rest}`;
  });

  /** Says whether the ceiling may be passed, so the line can use the warning tone. */
  protected readonly overCeiling = computed(() => (this.totals().plannedGap?.min ?? 0) < 0);

  protected readonly statusPill = STATUS_PILL;
  protected readonly groupPill = GROUP_PILL;
  protected readonly minToCompare = MIN_TO_COMPARE;
  protected readonly sectionTitleClass = 'font-display text-[0.9375rem] font-bold';
  protected readonly rowLinkClass =
    'flex min-h-11 min-w-0 flex-1 items-center justify-between gap-3 rounded-lg py-2 focus-visible:outline-2 focus-visible:outline-accent';
  protected readonly smallButtonClass =
    'flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-surface px-3 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

  /** "€ 2.943 a € 3.865", or one value when both ends match. */
  protected range(range: MoneyRange): string {
    return range.min === range.max
      ? this.ctx.money(range.min)
      : this.t('rangeValue', { min: this.ctx.money(range.min), max: this.ctx.money(range.max) });
  }

  protected optionName(budget: Budget): string {
    return this.t('optionName', { vendor: budget.vendor, title: budget.title });
  }

  protected subtitle(budget: Budget): string {
    const status = this.t(`status_${budget.status}`);
    return budget.minAdults === null ? status : `${status} · ${this.t('minAdultsLine', { n: budget.minAdults })}`;
  }

  protected groupSummary(group: CategoryGroup): string {
    if (!group.range) {
      return this.t('noOpenOptions');
    }
    const adults = this.ctx.count().adults;
    return group.openCount === 1
      ? this.t('optionsOne', { range: this.range(group.range), adults })
      : this.t('optionsMany', {
          n: group.openCount,
          min: this.ctx.money(group.range.min),
          max: this.ctx.money(group.range.max),
          adults,
        });
  }

  protected warningText(warning: BudgetWarning): string {
    return warningLabel(this.t, warning);
  }

  /** "Choose" only for a quote that came back and is not the choice yet. */
  protected canChoose(budget: Budget): boolean {
    return budget.status === 'received';
  }

  protected choose(id: Id): void {
    void this.state.choose(id);
  }

  protected setPanelOpen(open: boolean): void {
    this.panelOpen.set(open);
  }

  private openSentence(total: CategoryTotal): string {
    const category = this.t(`category_${total.category}`);
    return total.range.min === total.range.max
      ? this.t('explainOpenSingle', { category, amount: this.ctx.money(total.range.min) })
      : this.t('explainOpen', {
          category,
          min: this.ctx.money(total.range.min),
          max: this.ctx.money(total.range.max),
        });
  }
}
