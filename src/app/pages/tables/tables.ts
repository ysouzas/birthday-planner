import { Component, computed, inject } from '@angular/core';

import { UnderConstruction } from '@components/under-construction/under-construction';
import { I18n } from '@core/i18n';

import { TABLES_TEXT } from './tables.i18n';

/** Placeholder until the real Tables screen lands (docs/ui.md). */
@Component({
  selector: 'app-tables',
  imports: [UnderConstruction],
  template: '<app-under-construction [heading]="t(\'title\')" [items]="items()" />',
})
export class Tables {
  protected readonly t = inject(I18n).for(TABLES_TEXT);
  protected readonly items = computed(() => [this.t('item1'), this.t('item2'), this.t('item3'), this.t('item4')]);
}
