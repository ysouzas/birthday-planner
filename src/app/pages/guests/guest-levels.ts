import { Component, inject, input } from '@angular/core';

import { I18n } from '@core/i18n';

import { LEVEL_CLASS } from './guest-view';
import { GUESTS_TEXT } from './guests.i18n';

import type { Affinity } from '@shared/guests';

/**
 * The affinity of a guest as chips: "Nível 1", "Nível 2", or one "Todos (dono da festa)" for a host and a host's
 * children. With `showEmpty`, a guest with no level says "Sem nível".
 */
@Component({
  selector: 'app-guest-levels',
  templateUrl: './guest-levels.html',
  host: { class: 'contents' },
})
export class GuestLevels {
  readonly affinity = input.required<Affinity>();
  readonly showEmpty = input(false);

  protected readonly t = inject(I18n).for(GUESTS_TEXT);
  protected readonly levelClass = LEVEL_CLASS;
}
