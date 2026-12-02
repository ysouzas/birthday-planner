import { Component, effect, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterOutlet } from '@angular/router';

import { COMMON_TEXT } from '@core/common.i18n';
import { I18n } from '@core/i18n';

/** Root: keeps the document title in the device language and renders the current route. */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
export class App {
  constructor() {
    const t = inject(I18n).for(COMMON_TEXT);
    const title = inject(Title);
    effect(() => title.setTitle(t('appName')));
  }
}
