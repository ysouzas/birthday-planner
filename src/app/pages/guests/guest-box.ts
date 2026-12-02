import { Component, inject, input } from '@angular/core';

import { I18n } from '@core/i18n';

import { BOX_CLASS } from './guest-view';
import { GUESTS_TEXT } from './guests.i18n';

/** The family box of a guest as a chip ("Família A"). With `showEmpty`, a guest in no box says "Sem família". */
@Component({
  selector: 'app-guest-box',
  templateUrl: './guest-box.html',
  host: { class: 'contents' },
})
export class GuestBox {
  readonly name = input.required<string | null>();
  readonly showEmpty = input(false);

  protected readonly t = inject(I18n).for(GUESTS_TEXT);
  protected readonly boxClass = BOX_CLASS;
}
