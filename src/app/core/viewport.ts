import { DestroyRef, inject, Service, signal } from '@angular/core';

/** Same breakpoint as Tailwind's `lg:` (docs/ui.md "Layout"): the sidebar, wide tables and side panels. */
export const DESKTOP_QUERY = '(min-width: 1024px)';

/**
 * Whether the window is desktop sized, as a signal that follows resizes. For what CSS alone cannot do: a screen that
 * opens a side panel on desktop and navigates to its own page on a phone.
 */
@Service()
export class Viewport {
  private readonly desktopState = signal(false);
  readonly desktop = this.desktopState.asReadonly();

  constructor() {
    const query = window.matchMedia(DESKTOP_QUERY);
    this.desktopState.set(query.matches);
    const follow = (event: MediaQueryListEvent): void => this.desktopState.set(event.matches);
    const listening = new AbortController();
    query.addEventListener('change', follow, { signal: listening.signal });
    inject(DestroyRef).onDestroy(() => listening.abort());
  }
}
