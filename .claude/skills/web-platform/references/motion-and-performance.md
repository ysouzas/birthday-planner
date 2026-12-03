# Motion and performance

Adding motion (route transitions, entry/exit, expanding panels, swipe rows, spring easing) and keeping the app fast
(INP, long lists, scroll work, background sync, resource priority). Read it before adding any animation, before a
loop over many guests/docs, and before changing how `core/sync.ts` uses the network. Motion in this app is small and
functional (loaders, chevrons, short entries); nothing moves just to decorate.

# Part 1: Motion

## Reduced motion (applies to every section)
- **Use:** `prefers-reduced-motion` through Tailwind `motion-safe:` (opt in) or `motion-reduce:` (adjust).
- **Support:** not stated (long-standing in every browser).
- **Do / Don't:**
  - "No animation" under reduced motion: declare it only under `motion-safe:` (`motion-safe:animate-pulse`) instead
    of declaring and cancelling it. Existing `motion-reduce:animate-none` works; new code uses the opt-in form.
  - "Gentler" under reduced motion: keep the base, change only the parameter under `motion-reduce:`.
  - Drop spatial movement (translate, scale, rotate, slides); keep colour and opacity changes. No global
    near-zero duration: decide per rule.
  - With motion off the element still ends in its final state; `transitionend`/`animationend` never fire, so code
    waiting for them continues at once when `element.getAnimations()` is empty.
  - Anything moving on its own for over 5 s beside other content gets a pause button; nothing flashes more than
    three times a second, whatever the preference.

## Route transitions (router + View Transitions)
- **Use:** `withViewTransitions()` in `provideRouter`: the router runs activation inside `startViewTransition`.
- **Support:** View transitions: Newly available, Baseline since 2025-10-14. Chrome 111, Edge 111, Firefox 144,
  Safari 18 (Sep 2024). The router feature-detects (plain navigation where missing) and skips the transition when
  the browser plays its own (`hasUAVisualTransition`, e.g. iOS edge-swipe back).
- **Do / Don't:**
  - `skipInitialTransition: true`; short durations (about 200-300 ms): the snapshot is not interactive meanwhile.
  - Animate only `opacity` and `transform`/`translate`; non-linear easing for slides.
  - View transitions do not move focus: focus the new page heading (`tabindex="-1"`) after navigation.
  - Elements with running animations freeze in the snapshot: do not transition them.
- **Angular:**
  `provideRouter(routes, withViewTransitions({ skipInitialTransition: true, onViewTransitionCreated: tagDirection }))`
- **Fallback:** none needed; the DOM updates instantly.

## Directional transitions (forward / back)
- **Use:** transition types (`transition.types.add('forward')`) + `:active-view-transition-type()` in CSS.
- **Support:** Active view transition: Newly available, Baseline since 2026-01-13. Chrome 125, Edge 125,
  Firefox 147, Safari 18.2 (Dec 2024). Safari 18.0/18.1: transitions without types, so the default cross-fade.
- **Do / Don't:**
  - Direction from route depth: deeper = `forward` (list to detail), shallower = `backward`, same depth (tab to
    tab) = no type, plain cross-fade.
  - Slide rules only inside `@media (prefers-reduced-motion: no-preference)`: reduced motion keeps the cross-fade
    (opacity).
  - Desktop: the budgets list stays mounted beside its detail, so slide the whole page on phones only.
- **Angular:** in `core/` (`ViewTransitionInfo` gives the root snapshots):
  ```ts
  import type { ActivatedRouteSnapshot } from '@angular/router';
  import type { ViewTransitionInfo } from '@angular/router';

  /** URL segments from the root to the deepest active route. */
  function depth(root: ActivatedRouteSnapshot): number {
    let segments = 0;
    for (let route: ActivatedRouteSnapshot | null = root; route; route = route.firstChild) {
      segments += route.url.length;
    }
    return segments;
  }

  /** Tags the transition so CSS slides the right way; tab switches keep the cross-fade. */
  export function tagDirection({ transition, from, to }: ViewTransitionInfo): void {
    const delta = depth(to) - depth(from);
    if (delta === 0 || !('types' in transition)) {
      return;
    }
    transition.types.add(delta > 0 ? 'forward' : 'backward');
  }
  ```
  ```css
  @media (prefers-reduced-motion: no-preference) {
    ::view-transition-group(root) { animation-duration: 0.25s; animation-timing-function: ease-in-out; }
    html:active-view-transition-type(forward)::view-transition-old(root) { animation-name: slide-to-left; }
    html:active-view-transition-type(forward)::view-transition-new(root) { animation-name: slide-from-right; }
    /* backward: slide-to-right / slide-from-left; keyframes only use transform: translateX(±100%) */
  }
  ```
- **Fallback:** no types = cross-fade; no view transitions = instant.

## Naming shared elements and groups
- **Use:** `view-transition-name` to morph one element; `view-transition-class` + `::view-transition-group(.x)` to
  style many groups with one rule.
- **Support:** view-transition-class: Newly available, Baseline since 2025-10-14. Chrome 125, Edge 125, Firefox 144,
  Safari 18.2 (Dec 2024); ignored where unsupported.
- **Do / Don't:**
  - Exactly one element per name in the old and in the new state; a duplicate cancels the transition.
  - Name only what the eye follows: the tab bar/sidebar (stays still while the page slides) and at most a title or
    card that becomes the detail header (`w-fit` on text so it does not stretch).
  - List to detail: one fixed name, put by a class only on the tapped row and the detail header, cleared in
    `transition.finished`.
  - When only a few elements transition: `:root { view-transition-name: none }` and
    `::view-transition { pointer-events: none }` keep the rest interactive.
- **Angular:** fixed names as Tailwind arbitrary properties; a toggled name as a named `@utility` in
  `src/styles.css` (`[class.x]` cannot hold an arbitrary-value class):
  ```css
  @utility vt-guest-hero { view-transition-name: guest-hero; }
  ```
  ```html
  <nav class="[view-transition-name:app-nav]" ...>
  <a [routerLink]="['/guests', guest.id]" [class.vt-guest-hero]="guest.id === openingId()">
  ```
  Unique names for every row cannot be written with our token classes, so list add/remove uses the next section.

## Entry and exit (`@if`, `@for`, toasts, banners)
- **Use:** `@starting-style` (Tailwind `starting:`) for entry; `transition-behavior: allow-discrete` (Tailwind
  `transition-discrete`) for `display` toggles; Angular `animate.leave` for removal.
- **Support:** @starting-style: Newly available, Baseline since 2024-08-06. Chrome 117, Edge 117, Firefox 129,
  Safari 17.5 (May 2024). transition-behavior: Newly available, Baseline since 2024-08-06, Safari 17.4 (Mar 2024).
  Transitioning `display`: Limited availability, Chrome 117, Edge 117, Safari 18 (Sep 2024); unsupported in Firefox
  (parses `allow-discrete` but hides at once).
- **Do / Don't:**
  - Entry needs `@starting-style`: an element's first style is never transitioned otherwise. It only defines the
    start of an entry; an exit is a transition to the hidden state.
  - `allow-discrete` as its own declaration, never inside the `transition` shorthand.
  - Removal is instant: run the exit, then remove. Angular `animate.leave="<class>"` does that (an Angular API, not
    from the guides); otherwise await `getAnimations()` with a 2 s safety timeout.
  - `<dialog>` / `popover` also list `overlay` in the transition.
  - A live region announcing the change must already be in the page before its text changes.
- **Angular:**
  ```html
  @if (saved()) {
    <p class="card transition-[opacity,translate] duration-200 ease-out
       starting:opacity-0 motion-safe:starting:translate-y-2" animate.leave="fade-out">...</p>
  }
  ```
  `fade-out` is a short opacity keyframe animation in `src/styles.css` (fine under reduced motion). The visible
  banner carries no live role: the screen's always-present `role="status"` region announces it.
- **Fallback:** older Safari shows the element at once; for exits without `display` transitions, animate
  opacity on `[attr.data-closing]` first and set `hidden` after the animations settle.

## Animating to auto height (disclosures, "show more")
- **Use:** `interpolate-size: allow-keywords` on `:root`, transition `height` between `0` and `auto`;
  `calc-size()` for math on intrinsic sizes.
- **Support:** interpolate-size: Limited availability, Chrome 129, Edge 129; unsupported in Firefox and Safari.
  calc-size(): Limited availability, Chrome 129, Edge 129; unsupported in Firefox and Safari.
- **Do / Don't:**
  - Desktop-Chrome polish only: on the iPhone the panel snaps open, which must look fine by itself.
  - One end must be a length (`0` to `auto`); keyword to keyword does not animate. Before a `calc-size()` value,
    repeat a plain keyword for browsers that drop it.
  - Closed panel out of the tab order and accessibility tree (`[inert]`), trigger with `[attr.aria-expanded]`.
  - Opt in under `@media (prefers-reduced-motion: no-preference)`.
- **Angular:**
  ```html
  <button type="button" [attr.aria-expanded]="open()" (click)="open.set(!open())">...</button>
  <div class="overflow-hidden transition-[height] duration-300 ease-out" [class.h-0]="!open()"
       [class.h-auto]="open()" [inert]="!open()">...</div>
  ```
- **Fallback (Safari):** the instant jump. Where a collapse matters (a removed row), measure the height and run a
  Web Animations height animation on the `viewChild()` element (Web animations: Widely available, Safari 14).

## Swipe to remove (phone list)
- **Use:** CSS scroll snap on a per-row horizontal track (spacer | content | spacer, `mandatory`), plus an
  `IntersectionObserver` on the content to detect the commit; the browser's own scrolling does the gesture.
- **Support:** Scroll snap: Widely available, Safari 11. Intersection observer: Widely available, Safari 12.1,
  Safari iOS 12.2. Resize observer: Widely available, Safari 13.1, Safari iOS 13.4. scrollbar-width: Newly
  available since 2024-12-11, Safari 18.2. overscroll-behavior: the guide says Limited availability (Chrome 144,
  Edge 144, Firefox 150; unsupported in Safari) and that no fallback is needed here; check the back gesture on the
  iPhone. scroll-initial-target: Limited, Chrome 133, Edge 133; unsupported in Safari. Pointer events and
  `touch-action`: not stated (the guide uses neither).
- **Do / Don't:**
  - Native scrolling, not hand-made gesture tracking: momentum, snap-back and keyboard scrolling come free.
  - `scroll-snap-type: x mandatory` (never `proximity`), `overscroll-behavior-x: none` on the track.
  - The row becomes a track only once wired (an `is-initialized` class); until then it is a plain row.
  - Two thresholds: about 0.8 visible shows the "armed" icon; about 0.2 commits and starts the collapse mid-gesture.
  - Swiping is never the only way (WCAG 2.5.1): each row keeps a visible 44 px remove button named after the
    guest; once a row has a button, the track gets no `tabindex`.
  - Delete is soft (trash): offer Undo, write "Guest A removed" into a `role="status"` region already on screen,
    move focus to the next row's button, else the list heading. Reduced motion: a short collapse, no slide.
- **Fallback (Safari):** no `scroll-initial-target`, so after adding `is-initialized` set the track's `scrollLeft`
  to the content before attaching the commit observer (or the first scroll counts as a swipe), and re-apply it from
  a `ResizeObserver` (Safari resets snap position when the URL bar resizes). Safari passes leftover momentum to the
  next row if the node goes too early: keep the removed row `inert` and collapsed until the gesture settles (the
  guide waits 5 s), then let the store change re-render the list.

## Physics-based easing (springs, bounces)
- **Use:** `linear()` with many stops, kept once as a theme token (`--ease-spring` in `@theme` gives `ease-spring`).
- **Support:** linear() easing: Widely available, Baseline since 2023-12-11. Chrome 113, Edge 113, Firefox 112,
  Safari 17.2 (Dec 2023).
- **Do / Don't:** always set a duration; only `transform`/`scale`/`translate`/`opacity`, never a bounce on opacity
  (overshoot); small feedback only (a check or pill pop), pages keep plain ease curves; simplify the stops;
  `motion-safe:` only.
- **Fallback:** a plain `ease-out` declared before the `linear()` value.

# Part 2: Performance

## INP: break up long tasks
- **Use:** yield every ~50 ms inside long loops: `scheduler.yield()`, else `setTimeout(0)`.
- **Support:** Scheduler API: Limited availability, Chrome 129, Edge 129, Firefox 142; unsupported in Safari. On
  the iPhone the `setTimeout` path is the real one.
- **Do / Don't:**
  - Budget by time (`performance.now()` deadline), not item count. Feedback first (signal, spinner), heavy part after.
  - Batch DOM reads before writes; no layout read after a write in the same loop.
  - Under 50 ms run it straight; 50-250 ms slice it; over 250 ms a Web Worker
    (`new Worker(new URL('./x.worker', import.meta.url))`, allowed by `worker-src 'self'`).
  - Candidates: import parsing/validation, export building, applying a full sync answer. `autoSeat` runs in a
    `computed()` and cannot yield: keep it pure and fast, or move it to a worker if it outgrows the budget.
- **Angular:** one helper in `core/`:
  ```ts
  const SLICE_MS = 50;

  /** Lets input and paint run: scheduler.yield where it exists, a macrotask elsewhere (iOS Safari). */
  export function yieldToMain(): Promise<void> {
    if ('scheduler' in window && 'yield' in window.scheduler) {
      return window.scheduler.yield();
    }
    return new Promise(resolve => setTimeout(resolve, 0));
  }

  export async function forEachSliced<T>(items: readonly T[], work: (item: T) => void): Promise<void> {
    let deadline = performance.now() + SLICE_MS;
    for (const item of items) {
      work(item);
      if (performance.now() >= deadline) {
        await yieldToMain();
        deadline = performance.now() + SLICE_MS;
      }
    }
  }
  ```

## Scheduling by priority
- **Use:** `scheduler.postTask(fn, { priority: 'background' })`, `TaskController` to abort or re-prioritise.
- **Support:** Scheduler API as above (unsupported in Safari).
- **Do / Don't:** `postTask` orders when tasks start, `yield()` splits a running one (continuations keep the
  priority); with a controller's `signal` do not also pass `priority`. This app only needs "run later, off this
  turn": detect `postTask`, else `setTimeout(fn, 0)` after checking `signal.aborted`. Sync needs nothing more.

## Diagnosing slow interactions
- **Support:** Event timing performance entries: Newly available, Baseline since 2025-12-12. Chrome 76, Edge 79,
  Firefox 89, Safari 26.2 (Dec 2025). Long animation frames: Limited availability, Chrome 123, Edge 123;
  unsupported in Firefox and Safari.
- **Do / Don't:** split INP into input delay / processing / presentation delay before touching handler code;
  measure locally in Chrome DevTools with CPU throttling (the app sends no telemetry); high style time = broad
  selectors, high layout time = thrashing or a huge DOM.

## Long lists: `content-visibility`
- **Use:** `content-visibility: auto` + `contain-intrinsic-size: auto <length>` on heavy off-screen blocks;
  `content-visibility: hidden` for in-page panes switched by a segmented control.
- **Support:** content-visibility: Newly available, Baseline since 2025-09-15. Chrome 108, Edge 108, Firefox 130,
  Safari 26 (Sep 2025). Ignored where unsupported.
- **Do / Don't:**
  - Only where measured: a few hundred guests is a small page with negligible gain. Better targets: long desktop
    tables, long seating or affinity views. Never in the first viewport.
  - Always with `contain-intrinsic-size` (`auto` + a size from the row in `rem`/`lh`), or the scrollbar jumps.
  - Check keyboard order across off-screen rows. `hidden` panes leave the accessibility tree: add `[inert]` too,
    and keep only a handful (RAM).
- **Angular:**
  ```html
  <li class="min-h-11 [content-visibility:auto] [contain-intrinsic-size:auto_none_auto_3.5rem]">...</li>
  <section [class.pane-off]="tab() !== 'quotes'" [inert]="tab() !== 'quotes'">...</section>
  ```
  ```css
  @utility pane-off {
    display: none;
    @supports (content-visibility: hidden) { display: block; content-visibility: hidden; }
  }
  ```
- **Fallback:** `display: none` first, upgraded inside `@supports`, so older Safari never shows every pane.

## Deferring work until scrolling ends
- **Use:** the `scrollend` event for heavy work tied to scroll position.
- **Support:** scrollend: Newly available, Baseline since 2025-12-12. Chrome 114, Edge 114, Firefox 109,
  Safari 26.2 (Dec 2025).
- **Do / Don't:** keep `scroll` handlers trivial; layout reads and DOM updates go in `scrollend`.
- **Angular:** `host: { '(scrollend)': 'settled()', '(scroll)': 'scrolled()' }`; `scrolled()` restarts a 100 ms
  timer (cleared on destroy) only when `'onscrollend' in window` is false.
- **Fallback:** that debounced timer.

## Background work and sync
- **Use:** `priority: 'low'` on fetches nobody waits for; no work while hidden.
- **Support:** Fetch priority: Newly available, Baseline since 2024-10-29. Chrome 103, Edge 103, Firefox 132,
  Safari 17.2 (Dec 2023); ignored where unsupported. Page visibility state performance entries: Limited
  availability, Chrome 115, Edge 115; unsupported in Firefox and Safari.
- **Do / Don't:**
  - Low priority only for the 30 s poll pull, never for the first load, pull-to-refresh, "Refresh data" or pushing
    pending changes. HttpClient with `withFetch()` passes it on: `this.http.get<unknown>(route, { params,
    priority: 'low' })`.
  - Keep what `Sync` does: no polling while hidden, flush the queue on hide, resume on visible/online/focus,
    backoff with jitter, no `setInterval`.
  - Initial-visibility detection only matters for metrics; reading `document.visibilityState` at start (as
    `Connectivity` does) is right for pausing polls.
  - `IntersectionObserver` for app logic; `contentvisibilityautostatechange` only to pause rendering-heavy work in
    skipped blocks.

## Resource and image priority
- **Use:** `fetchpriority` on `<img>` / `<link rel="preload">`, `loading="lazy"` below the fold.
- **Support:** Fetch priority as above.
- **Do / Don't:**
  - Already right: self-hosted shell precached by the service worker (`ngsw-config.json`), lazy `loadComponent`
    routes, fonts in the bundled CSS, no LCP image. Keep `inlineCritical: false` in `angular.json` (CSP).
  - A new image: `width`/`height` always; `loading="lazy"` below the fold, never in the first viewport;
    `fetchpriority="high"` on at most one or two critical images, never with lazy; otherwise omit it.
  - Rarely used heavy code (import parsing, CSV export) behind a dynamic `import()` in its page.
  - `will-change` only on the element about to animate, never globally.

## Sources
ui-behaviors/motion.md, ui-behaviors/same-document-transitions.md, performance/faster-spa-view-transitions.md,
ui-behaviors/directional-navigation-transitions.md, ui-behaviors/group-element-transitions.md,
ui-behaviors/animate-element-entry-exit.md, css/animate-to-intrinsic-sizes.md, ui-behaviors/physics-based-easing.md,
ui-behaviors/swipe-to-remove.md, performance/performance.md, performance/break-up-long-tasks.md,
performance/schedule-tasks-by-priority.md, performance/identify-inp-causes.md,
performance/defer-rendering-heavy-content.md, performance/defer-work-until-scroll-ends.md,
performance/deprioritize-background-fetches.md, performance/detect-initial-visibility-state.md,
performance/efficient-background-processing.md, performance/optimize-preload-priority.md,
performance/optimize-image-priority.md
