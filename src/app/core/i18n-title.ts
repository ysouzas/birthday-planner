import { effect, inject, Service, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { TitleStrategy } from '@angular/router';

import { COMMON_TEXT } from './common.i18n';
import { I18n } from './i18n';

import type { RouterStateSnapshot } from '@angular/router';

/** A route's `title`: the key of its screen name in `COMMON_TEXT`, so a missing one does not compile. */
export type TitleKey = keyof typeof COMMON_TEXT;

const isTitleKey = (key: string): key is TitleKey => Object.hasOwn(COMMON_TEXT, key);

/** Between the screen and the app name; the screen comes first, so the unique part is read first. */
const SEPARATOR = ' · ';

/**
 * Document title per screen, in the device language: "Guests · 1st birthday" (web-platform accessibility "Page
 * title and focus after a route change"). Routes carry an i18n key as `title`; the title is set again when the
 * language changes, and is the app name alone on a route without one.
 */
@Service()
export class I18nTitleStrategy extends TitleStrategy {
  private readonly t = inject(I18n).for(COMMON_TEXT);
  private readonly screen = signal<TitleKey | null>(null);

  constructor() {
    super();
    const title = inject(Title);
    effect(() => title.setTitle(this.compose(this.screen())));
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const key = this.buildTitle(snapshot);
    this.screen.set(key !== undefined && isTitleKey(key) ? key : null);
  }

  private compose(screen: TitleKey | null): string {
    const app = this.t('appName');
    return screen ? `${this.t(screen)}${SEPARATOR}${app}` : app;
  }
}
