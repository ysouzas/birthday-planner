import { Component, computed, inject, input } from '@angular/core';

import { StatusPill } from '@components/status-pill/status-pill';
import { I18n } from '@core/i18n';

import { LEVEL_CLASS, STATUS_TEXT, STATUS_TONE } from './guest-view';
import { GUESTS_TEXT } from './guests.i18n';

import type { GuestRow } from './guest-view';

/** One person on a family card: name, level chips, the family or child line, the pending marker and the pill. */
@Component({
  selector: 'app-guest-row',
  imports: [StatusPill],
  templateUrl: './guest-row.html',
  host: {
    '[class]': 'hostClass()',
    '[attr.data-guest]': 'row().guest.id',
    '[attr.data-indent]': 'row().indent',
  },
})
export class GuestRowItem {
  readonly row = input.required<GuestRow>();

  protected readonly t = inject(I18n).for(GUESTS_TEXT);
  protected readonly levelClass = LEVEL_CLASS;
  /** Children sit indented under their family's adults. */
  protected readonly hostClass = computed(
    () => `flex min-h-11 items-center justify-between gap-2 py-2.5 ${this.row().indent ? 'pl-4.5' : ''}`
  );
  protected readonly statusText = (row: GuestRow): string => this.t(STATUS_TEXT[row.status]);
  protected readonly statusTone = (row: GuestRow) => STATUS_TONE[row.status];
}
