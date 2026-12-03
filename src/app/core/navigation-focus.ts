import { inject, Service, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';

import { filter } from 'rxjs';

/** The screen part of a URL: query params (filters) and the fragment do not make a new screen. */
const screenOf = (url: string): string => url.split(/[?#]/, 1)[0];

/**
 * Decides when the heading of a new screen takes the focus (web-platform accessibility "Page title and focus after
 * a route change"). The first load keeps the browser's focus; every later navigation to another screen asks for it
 * once. Headings (`components/page-heading`) register here; the newest one still on screen takes the request, so a
 * detail opened beside a list that stays mounted (Budgets) wins over the list's heading, and the list's heading
 * gets it back when the detail closes.
 */
@Service()
export class NavigationFocus {
  private readonly router = inject(Router);
  /** Counts the screen changes after the first load; a heading answers the newest one. */
  private readonly requested = signal(0);
  private answered = 0;
  private readonly headings: HTMLElement[] = [];
  /** The screen shown last; undefined until the first navigation ends. */
  private screen: string | undefined = this.router.navigated ? screenOf(this.router.url) : undefined;

  constructor() {
    this.router.events
      .pipe(
        filter(event => event instanceof NavigationEnd),
        takeUntilDestroyed()
      )
      .subscribe(event => this.ended(event.urlAfterRedirects));
  }

  /** A heading on screen, newest last. */
  register(heading: HTMLElement): void {
    this.headings.push(heading);
  }

  unregister(heading: HTMLElement): void {
    const index = this.headings.indexOf(heading);
    if (index >= 0) {
      this.headings.splice(index, 1);
    }
  }

  /**
   * True once per screen change, for the newest registered heading: it should focus itself. Reads a signal, so a
   * heading calling it from an effect is asked again on the next screen change.
   */
  claim(heading: HTMLElement): boolean {
    const request = this.requested();
    if (request === this.answered || this.headings.at(-1) !== heading) {
      return false;
    }
    this.answered = request;
    return true;
  }

  private ended(url: string): void {
    const screen = screenOf(url);
    const changed = this.screen !== undefined && screen !== this.screen;
    this.screen = screen;
    if (changed) {
      this.requested.update(count => count + 1);
    }
  }
}
