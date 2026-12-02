import { Component, inject, input } from '@angular/core';

import { COMMON_TEXT } from '@core/common.i18n';
import { I18n } from '@core/i18n';

/** Stand-in for a screen not built yet: its title and what it will show. Replaced by the real screen. */
@Component({
  selector: 'app-under-construction',
  templateUrl: './under-construction.html',
  host: { class: 'flex w-full flex-col gap-3 lg:max-w-2xl' },
})
export class UnderConstruction {
  /** The screen title, as in the mockup. */
  readonly heading = input.required<string>();
  /** What the screen will show, one short line each. */
  readonly items = input.required<readonly string[]>();

  protected readonly common = inject(I18n).for(COMMON_TEXT);
}
