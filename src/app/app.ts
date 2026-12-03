import { afterRenderEffect, Component, inject, viewChild } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { Announcer } from '@core/announcer';
import { AppUpdate } from '@core/app-update';
import { HostsGroup } from '@core/hosts-group';
import { I18n } from '@core/i18n';

import { APP_TEXT } from './app.i18n';

import type { ElementRef } from '@angular/core';

/**
 * Root: renders the current route with the shared polite announcer under it, and covers it with the update screen
 * while a new version installs. AppUpdate starts checking for new versions here, and HostsGroup keeps the hosts'
 * family box in place. The document title comes from the routes (`core/i18n-title.ts`).
 */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html',
})
export class App {
  protected readonly update = inject(AppUpdate);
  protected readonly announcer = inject(Announcer);
  protected readonly t = inject(I18n).for(APP_TEXT);
  private readonly updateTitle = viewChild<ElementRef<HTMLElement>>('updateTitle');

  constructor() {
    this.update.start();
    inject(HostsGroup).start();
    // The update screen is an alertdialog over an inert app: its title takes the focus, so it is read out at once.
    afterRenderEffect(() => this.updateTitle()?.nativeElement.focus());
  }
}
