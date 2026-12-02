import { Component, computed, inject } from '@angular/core';

import { UnderConstruction } from '@components/under-construction/under-construction';
import { I18n } from '@core/i18n';

import { BUDGETS_TEXT } from './budgets.i18n';

/** Placeholder until the real Budgets screen lands (docs/ui.md). */
@Component({
  selector: 'app-budgets',
  imports: [UnderConstruction],
  template: '<app-under-construction [heading]="t(\'title\')" [items]="items()" />',
})
export class Budgets {
  protected readonly t = inject(I18n).for(BUDGETS_TEXT);
  protected readonly items = computed(() => [this.t('item1'), this.t('item2'), this.t('item3'), this.t('item4')]);
}
