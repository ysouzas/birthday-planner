import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { I18n } from '@core/i18n';

import { MORE_TEXT } from './more.i18n';

/** "Mais" (docs/ui.md "Mais › Admin"): for now the link to the app progress; the admin parts follow. */
@Component({
  selector: 'app-more',
  imports: [RouterLink],
  templateUrl: './more.html',
  host: { class: 'flex w-full flex-col gap-2.5 lg:max-w-2xl' },
})
export class More {
  protected readonly t = inject(I18n).for(MORE_TEXT);
}
