import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';

import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { I18n } from '@core/i18n';
import { BUDGET_CATEGORIES } from '@shared/models';

import { BUDGET_DETAIL_TEXT } from './budget-detail.i18n';
import { BudgetForm } from './budget-form';
import { BUDGET_FORM_TEXT } from './budget-form.i18n';

import type { BudgetCategory, Id } from '@shared/models';

const isCategory = (value: string | null): value is BudgetCategory =>
  BUDGET_CATEGORIES.some(category => category === value);

/** "+ New": the empty form, in the category the list asked for (`?category=`), venue otherwise. */
@Component({
  selector: 'app-budget-new',
  imports: [BudgetForm, PageHeadingDirective, RouterLink],
  templateUrl: './budget-new.html',
  host: { class: 'flex w-full min-w-0 flex-col gap-3' },
})
export class BudgetNew {
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.for(BUDGET_FORM_TEXT);
  protected readonly detail = this.i18n.for(BUDGET_DETAIL_TEXT);
  protected readonly category = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(
      map(params => {
        const asked = params.get('category');
        return isCategory(asked) ? asked : BUDGET_CATEGORIES[0];
      })
    ),
    { initialValue: BUDGET_CATEGORIES[0] }
  );

  protected open(id: Id): void {
    void this.router.navigate(['/budgets', id]);
  }

  protected back(): void {
    void this.router.navigateByUrl('/budgets');
  }
}
