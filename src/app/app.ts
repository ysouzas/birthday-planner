import { Component, effect, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterOutlet } from '@angular/router';

import { Announcer } from '@core/announcer';
import { AppUpdate } from '@core/app-update';
import { COMMON_TEXT } from '@core/common.i18n';
import { HostsGroup } from '@core/hosts-group';
import { I18n } from '@core/i18n';

import { APP_TEXT } from './app.i18n';

/**
 * Root: keeps the document title in the device language, renders the current route with the shared polite announcer
 * under it, and covers it with the update screen while a new version installs. AppUpdate starts checking for new
 * versions here, and HostsGroup keeps the hosts' family box in place.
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

  constructor() {
    const common = inject(I18n).for(COMMON_TEXT);
    const title = inject(Title);
    effect(() => title.setTitle(common('appName')));
    this.update.start();
    inject(HostsGroup).start();
  }
}
