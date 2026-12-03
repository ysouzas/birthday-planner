import { afterRenderEffect, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

import { NavigationFocus } from '@core/navigation-focus';

/**
 * The heading of a screen: after a navigation to another screen it takes the focus, so VoiceOver and the keyboard
 * start on the new screen instead of the top of the page (the tapped row or tab is often gone). `tabindex="-1"`
 * makes it focusable from script only; it never joins the tab order. `NavigationFocus` decides when, and which
 * heading when two are on screen. An `h2` is allowed for a detail that opens beside a list that stays mounted.
 */
@Directive({
  selector: 'h1[appPageHeading], h2[appPageHeading]',
  host: { tabindex: '-1', class: 'outline-none' },
})
export class PageHeadingDirective {
  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const navigation = inject(NavigationFocus);
    navigation.register(host);
    inject(DestroyRef).onDestroy(() => navigation.unregister(host));
    afterRenderEffect(() => {
      if (navigation.claim(host)) {
        host.focus();
      }
    });
  }
}
