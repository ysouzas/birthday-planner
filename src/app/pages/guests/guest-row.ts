import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { StatusPill } from '@components/status-pill/status-pill';
import { I18n } from '@core/i18n';

import { LEVEL_CLASS, STATUS_TEXT, STATUS_TONE } from './guest-view';
import { GUESTS_TEXT } from './guests.i18n';

import type { GuestRow } from './guest-view';

/**
 * One person on a family card, as a link to their screen: name, level chips, the family or child line, the pending
 * marker and the pill.
 */
@Component({
  selector: 'app-guest-row',
  imports: [RouterLink, StatusPill],
  templateUrl: './guest-row.html',
  host: { class: 'block' },
})
export class GuestRowItem {
  readonly row = input.required<GuestRow>();

  protected readonly t = inject(I18n).for(GUESTS_TEXT);
  protected readonly levelClass = LEVEL_CLASS;
  /** The whole row opens the guest; children sit indented under their family's adults. */
  protected readonly linkClass = computed(
    () =>
      `flex min-h-11 items-center justify-between gap-2 rounded-lg py-2.5 focus-visible:outline-2 focus-visible:outline-accent ${this.row().indent ? 'pl-4.5' : ''}`
  );
  protected readonly statusText = (row: GuestRow): string => this.t(STATUS_TEXT[row.status]);
  protected readonly statusTone = (row: GuestRow) => STATUS_TONE[row.status];
}
