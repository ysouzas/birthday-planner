# Layout, CSS and visual design

Layout and styling patterns for the phone-first Birthday Planner (iPhone in Safari or as a home-screen app, desktop
from 1024 px): viewport units and safe areas, media vs container queries, `:has()`, tables vs phone cards, sticky
headers, scrollable regions, truncation, text wrapping, fluid type, fonts, dark mode with our tokens and browser UI
theming. Read it before you write or review a template's classes, a rule in `src/styles.css` or `src/index.html`.
Every tip maps to a Tailwind v4.3 utility/variant and to the tokens in `src/styles.css` (`bg-canvas`, `bg-surface`,
`text-ink`, `text-muted`, `border-line`, `border-line-strong`, `accent`, `ok`/`warn`/`bad`/`info` + `-bg`, `pill-*`,
`card`). New shared CSS goes in `src/styles.css` as an `@utility` or in `@layer base`, never in a component.

## Viewport units and safe areas
- **Use:** `min-h-dvh` / `h-dvh` for full-height frames, `env(safe-area-inset-*)` with `viewport-fit=cover`.
- **Support:** small/large/dynamic viewport units: Baseline widely available since 2022-12-05 (Safari 15.4).
  Safe-area `env()`: not stated.
- **Do / Don't:**
  - Shell stays `flex min-h-dvh flex-col lg:flex-row`. Use `svh` (`max-h-[80svh]`) for things that must not resize
    while Safari's toolbar moves (a sheet, an empty state). In the home-screen app there is no toolbar, so all three
    units match there; the difference shows only in a Safari tab.
  - Never `w-screen` (100vw) for full width: it ignores the scrollbar and overflows. Use `w-full`.
  - Pad every edge-anchored bar by its inset with a floor: `pb-[max(env(safe-area-inset-bottom),0.5rem)]`,
    `pt-[max(env(safe-area-inset-top),1.5rem)]`. Add the side insets for landscape iPhones:
    `pl-[max(env(safe-area-inset-left),0.25rem)] pr-[max(env(safe-area-inset-right),0.25rem)]` on the tab bar.
  - A fixed bar hides the focused field behind it (WCAG 2.4.11): set `scroll-padding-bottom` on the scroller to at
    least the bar height plus its inset. On phones that is the root, so put it in `@layer base`:
    `html { scroll-padding-bottom: calc(4rem + env(safe-area-inset-bottom)); }` under `@media (width < 64rem)`
    (measure the real tab bar). Tailwind form on a scroll container: `scroll-pb-[calc(4rem+env(safe-area-inset-bottom))]`.
- **Fallback:** none needed.

## Page layout vs component layout (media vs container queries)
- **Use:** `lg:` (viewport, 1024 px, same as `core/viewport.ts`) for the page frame; `@container` for components
  that live in spaces of different widths.
- **Support:** container size queries: Baseline widely available since 2023-02-14 (Safari 16).
- **Do / Don't:**
  - Media queries for what a container cannot know: page frame (sidebar vs tab bar), input (`pointer-coarse:`),
    user settings (`motion-reduce:`, `contrast-more:`, `forced-colors:`).
  - Container queries for a component placed both full width on a phone and in a 300 px desktop aside (guest panel,
    budget detail): mark the wrapper `@container` and use `@sm:` (24rem), `@md:` (28rem), `@max-sm:` on children.
  - A container cannot query itself: the classes using `@sm:` go on descendants. A host element can be the
    container (`host: { class: '@container block' }`).
  - Name containers when they nest: `@container/panel` + `@sm/panel:flex-row`.
  - `container-type: inline-size` makes the element ignore its children's width: never put `@container` on a
    shrink-to-fit item (a `flex-none` aside without a width, an `inline-flex` pill). Never query height on it.
  - Keep `Viewport.desktop()` only for what CSS cannot do (side panel on desktop, own route on a phone).
- **Angular:**
  ```html
  <!-- guest-panel.ts: host: { class: '@container/panel block' } -->
  <div class="flex flex-col gap-2 @sm/panel:flex-row @sm/panel:items-center">...</div>
  ```

## Flex and grid habits
- **Use:** flex for one row/column, grid for 2D, subgrid to align card internals across siblings.
- **Support:** subgrid: Baseline widely available since 2023-09-15 (Safari 16).
- **Do / Don't:**
  - `gap-*` instead of child margins; `flex-wrap` on chip and pill rows (pt labels are longer).
  - `min-w-0` on any flex/grid item holding long text (names, device labels), or truncation never happens.
  - `ms-auto` to push one item to the end; `items-center-safe` / `justify-center-safe` so centred content is not
    clipped when the box is narrower than it.
  - Never `order-*`, `flex-row-reverse` or `grid-flow-dense` on interactive content: focus order follows the DOM.
  - KPI tiles whose labels wrap differently: parent `grid grid-rows-[auto_1fr]`, tile `row-span-2 grid
    grid-rows-subgrid` so numbers line up.
  - Responsive card grids: `grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]` on an element with a definite width.

## Parent and state styling with :has()
- **Use:** `has-[...]:` / `group-has-[...]:` / `not-has-[...]:` instead of mirroring DOM state in a signal.
- **Support:** `:has()`: Baseline widely available since 2023-12-19 (Safari 15.4). `:user-invalid`: widely
  available since 2023-11-02 (Safari 16.5).
- **Do / Don't:**
  - Use it for pure DOM state: checked radio in the segmented control, focus inside a row, an invalid field in a card.
    State the app already holds in a signal stays a `[class]` binding.
  - Scope to the nearest component (`card`, `label`), never `body:has()`.
  - Never nest `:has()` or put a pseudo-element inside it.
  - Validity styling with `:user-invalid` (after interaction), not `:invalid`. Parent emphasis is extra: each field
    still shows its own error text from the i18n table.
  - No fallback class or script: both features are widely available for our build target.
- **Angular:**
  ```html
  <label class="flex min-h-11 items-center rounded-lg border border-line px-3 has-[:checked]:border-ok has-[:checked]:bg-ok-bg has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
    <input type="radio" class="sr-only" name="rsvp" value="confirmed" [checked]="status() === 'confirmed'" (change)="set('confirmed')" />
    {{ t('confirmed') }}
  </label>
  <section class="card has-[:user-invalid]:border-bad">...</section>
  ```

## Responsive tables (desktop table, phone cards)
- **Use:** a real `<table>` (`thead`, `th scope`) on desktop; on phones the designed cards from the mockups.
- **Support:** sticky positioning and container queries: widely available (see sections below).
- **Do / Don't:**
  - Keep our split: `@if (desktop())` table, `@else` cards. Phone cards show different content than a row, so
    one markup restyled by CSS does not fit our screens.
  - Where one table must serve both (Compare), keep it a table inside a horizontal scroll region with the row
    names sticky (`sticky left-0 bg-surface`), not a CSS-stacked table.
  - If a table ever stacks by CSS, label cells from the i18n table: `[attr.data-label]="t('colRsvp')"` +
    `before:content-[attr(data-label)]`, `thead` `@max-lg:hidden`, and check VoiceOver still reads it as a table.
  - Long cell text stays on one line (see truncation); `th` headings may use `text-balance`.

## Sticky headers and side panels
- **Use:** `sticky top-0` / `lg:sticky lg:top-7` with an opaque token background.
- **Support:** `position: sticky`: not stated (long widely available). Scroll-state queries (`stuck`): limited,
  Chrome/Edge 144 only, unsupported in Safari and Firefox.
- **Do / Don't:**
  - Design the sticky element to look right always (`bg-surface` or `bg-canvas`, a `border-b border-line`), since
    the "stuck" variant will not run on the iPhone. Use the stuck styling only as an extra.
  - A sticky `thead` inside an `overflow-x-auto` wrapper sticks to that wrapper, not the page. Either give the
    wrapper a height (`max-h-[70dvh] overflow-auto`) or keep the header non-sticky.
  - Sticky cells: `border-separate border-spacing-0` on the table so borders move with the cell.
  - Set `scroll-pt-*` on the scroller to at least the sticky header height so focused rows stay visible.
  - If the stuck state ever changes height, put `[overflow-anchor:none]` on the sticky element's parent only.
  - Never `overflow-clip` on the direct container of a sticky element.

## Scrollable regions and scroll affordance
- **Use:** an `overflow-x-auto` region that is focusable and named, with an edge shadow that shows more content.
- **Support:** scroll-state queries: limited (Chrome/Edge 144, not Safari). Scroll-driven animations: Baseline
  newly available since 2026-10-27 (Safari 26). Background-attachment shadows: every browser, no script.
- **Do / Don't:**
  - Every horizontally scrolling region (Compare, guest table) gets `tabindex="0"`, `role="region"` and a name from
    i18n (`[attr.aria-labelledby]` or `[attr.aria-label]="t('...')"`), plus the focus ring classes.
  - iOS shows overlay scrollbars only while scrolling, so on the iPhone the hint is the only cue: ship the
    background-attachment version below as the base; it needs a solid background (`bg-surface` cards).
  - Shadows for tables and text (content stays legible to the edge); fades only for chip rows.
  - Content with its own opaque background (the sticky first column) covers the shadow on that side; that is fine.
  - `overscroll-contain` on nested scrollers (side panel, sheet) so the page does not scroll behind them.
  - Keep the default scrollbar width (no `scrollbar-width: thin/none`).
- **Angular:** utility in `src/styles.css`, tokens only:
  ```css
  @utility scroll-hint-x {
    --hint: color-mix(in oklab, var(--ink) 15%, transparent);
    background:
      linear-gradient(to right, var(--surface) 30%, transparent) left / 2.5rem 100% no-repeat local,
      linear-gradient(to left, var(--surface) 30%, transparent) right / 2.5rem 100% no-repeat local,
      radial-gradient(farthest-side at 0 50%, var(--hint), transparent) left / 0.75rem 100% no-repeat,
      radial-gradient(farthest-side at 100% 50%, var(--hint), transparent) right / 0.75rem 100% no-repeat,
      var(--surface);
  }
  ```
  ```html
  <div class="scroll-hint-x overflow-x-auto overscroll-x-contain focus-visible:outline-2 focus-visible:outline-accent"
       tabindex="0" role="region" aria-labelledby="compare-table-title">
  ```

## Single-line overflow and truncation
- **Use:** Tailwind `truncate` (nowrap + `overflow: hidden` + ellipsis) with the full text in the DOM.
- **Support:** container queries widely available; the fade / scroll-on-hover reveals need scroll-driven animations
  (newly available 2026-10-27, Safari 26) and container style queries (newly available 2026-05-19, Safari 18).
- **Do / Don't:**
  - Never shorten the string in TypeScript: the full text is the accessible name and what find and copy see.
  - The flex item that holds the text needs `min-w-0` (or is itself `truncate`).
  - In tables: `table-fixed` plus a width on the table, or cells grow instead of truncating.
  - An ancestor that clips (a scrolling chip row) cuts focus outlines: give the items `focus-visible:-outline-offset-2`.
  - Keep the end visible (file extension in Import): `<span class="flex"><span class="truncate">{{ base }}</span>{{ ext }}</span>`
    with no whitespace between them.
  - Touch has no hover: the full text must be reachable another way (the row opens the detail or panel, the selected
    item is never truncated). Hover/focus reveal is desktop polish only; never `title` alone.
  - Never truncate headings (`h1`, `h2`); let them wrap with `text-balance`.
  - Multi-line: `line-clamp-2` (Tailwind emits the `-webkit-line-clamp` triad, which is fine).
  - Short alternative label in narrow cells: both spans in markup, short one `aria-hidden="true" select-none`, the long
    one `sr-only` under `@max-3xs:`.

## Overflow clipping
- **Use:** `overflow-clip` to clip children to a rounded `card` without creating a scroll container.
- **Support:** `overflow: clip`: Baseline widely available since 2022-09-12 (Safari 16). `overflow-clip-margin`:
  limited, Firefox 148 only, unsupported in Safari, so we do not use it.
- **Do / Don't:**
  - `overflow-hidden` only where the box must be a scroll container (`truncate` needs it); otherwise `overflow-clip`.
  - Never use clipping to hide a layout bug (an inline `svg` gap: make it `block`).
  - Never `overflow-x-hidden`/`overflow-x-clip` on `html`/`body`: fix the element that is too wide.
  - `overflow-auto`, not `overflow-scroll`. On desktop scroll panels add `[scrollbar-gutter:stable]` (Baseline newly
    available 2024-12-11, Safari 18.2; ignored elsewhere, harmless).

## Text wrapping and line length
- **Use:** `text-balance` on short headings, `text-pretty` on explanatory paragraphs.
- **Support:** `text-wrap: balance`: Baseline newly available since 2024-05-13 (Safari 17.5). `text-wrap: pretty`:
  limited, Chrome/Edge 117 and Safari 26, unsupported in Firefox. Both are ignored where unsupported.
- **Do / Don't:**
  - Apply in `@layer base` to `h1, h2, h3, th` (balance) and to the hint paragraphs (`text-pretty` on the element).
    Never on `*`: both cost layout time; balance gives up after about 6-10 lines.
  - No `text-balance` on boxed elements (pills, chips, info banners): the box keeps its width and shows a gap.
  - Running text `max-w-prose` (about 65ch); `text-start`, no justify.
  - `wrap-break-word` on body text, `wrap-anywhere` only on long unbroken strings (emails, URLs, phone numbers):
    `anywhere` also lets cells shrink below a word.
  - No fixed `h-*` on elements with text: `min-h-11` keeps the touch size and lets text grow (WCAG 1.4.12).

## Fluid type
- **Use:** `clamp()` mixing `rem` and `vw` (or `cqi` inside a container), only for display numbers and titles.
- **Support:** container query units: widely available (Safari 16); `clamp()`: not stated.
- **Do / Don't:**
  - The type scale is stepped (`docs/ui.md`), written in `rem` so it follows the text size (see accessibility). Add
    fluid sizes only where a stepped size looks wrong, e.g. big totals 28-34 px:
    `font-display text-[clamp(1.75rem,1.25rem+2vw,2.125rem)]`.
  - Min and max in `rem`, max no more than 2.5 times the min (WCAG 1.4.4), never bare `vw`/`cqi` as a font size.
  - In a component container: `text-[clamp(1.5rem,8cqi,2.125rem)]` under an `@container` ancestor.

## Typography and font fallbacks
- **Use:** self-hosted Inter Variable and Space Grotesk via `@fontsource` (already `font-display: swap`, cached by the
  `fonts` asset group in `ngsw-config.json`), unitless line heights.
- **Support:** `font-size-adjust`: Baseline newly available since 2024-07-25 (Safari 17); ignored where unsupported.
- **Do / Don't:**
  - Line height unitless (`leading-tight`, `leading-[1.45]`), never in px.
  - Emphasis with weight (`font-semibold`), not caps; the small-caps table header style is a label, not emphasis.
  - Keep a system fallback stack after the web font (as `--font-sans` / `--font-display` do).
  - Optional: `font-size-adjust: from-font` in `@layer base` for the swap on first load. Per the spec it reads the
    first available font, so verify by blocking the font file in DevTools; the fonts are cached after first load, so
    this is low priority. Fine tuning with `@font-face` `size-adjust`/`ascent-override` needs measured metrics.
  - Money and counts in columns: `tabular-nums` so digits line up.

## Dark mode with tokens
- **Use:** tokens on `:root`, redefined in `@media (prefers-color-scheme: dark)`, `color-scheme: light dark` on
  `:root` (our current `src/styles.css`), plus `<meta name="color-scheme" content="light dark">` in `index.html`.
- **Support:** `color-scheme`: Baseline widely available since 2022-02-03 (Safari 13). `light-dark()`: Baseline
  newly available since 2024-05-13 (Safari 17.5). `light-dark()` image values: newly available 2026-09-14 (Safari 27).
- **Do / Don't:**
  - The meta tag sets the canvas before CSS loads (less white flash on a dark iPhone).
  - Components use token utilities only; they never need `dark:` because tokens flip. A new colour is a new token
    pair in `styles.css` and a row in `docs/ui.md`.
  - Keep the media-query switch as the base. `light-dark()` only inside `@supports (color: light-dark(white, black))`
    and only if a subtree needs its own `color-scheme`.
  - Icons follow the theme with `currentColor` SVG, not two images.
  - TypeScript that reads `prefers-color-scheme` must also listen to its `change` event (as `Viewport` does for
    width). No in-app theme switch.

## Colour, contrast and forced colours
- **Use:** status colour plus a word (pills), 4.5:1 text and 3:1 non-text contrast, `forced-colors:` fixes.
- **Support:** not stated.
- **Do / Don't:**
  - Never colour alone: a pill always carries its word; overdue/conflict also gets text or an icon with a name.
  - Check new token pairs for 4.5:1 (text) and 3:1 (input borders, checkbox outlines, focus ring, progress track vs
    fill) in both themes. Field borders (`border-line-field` on `bg-surface` and `bg-canvas`) need 3:1 too.
  - `contrast-more:border-muted` (or similar) to reinforce subtle borders for users who ask for more contrast.
  - Forced colours drop backgrounds and shadows: a selected segmented option filled only with `bg-ok-bg` loses its
    state. Add `forced-colors:outline-2` or a border, or a checkmark; progress fills need `forced-colors:border`.
  - Tints with `color-mix(in oklab, ...)` (Tailwind `/95` opacity already does this), never `in oklch` with neutrals.

## contrast-color()
- **Use:** not needed: every background token has a paired foreground (`on-accent`, `ok` on `ok-bg`...).
- **Support:** Baseline newly available since 2026-04-10 (Safari 26).
- **Do / Don't:** if a user-chosen colour ever appears, use `color: contrast-color(var(--x))` inside
  `@supports (color: contrast-color(red))` over a fixed token fallback. Never for `background-color`.

## Browser UI theming
- **Use:** `theme-color` metas per scheme, `color-scheme`, `accent-color`, `::selection`, `:user-invalid`.
- **Support:** `theme-color`: not stated. `accent-color`: limited (Safari 26.2). `scrollbar-color`: newly available
  since 2025-12-12 (Safari 26.2). All progressive, ignored where unsupported.
- **Do / Don't:**
  - Keep the two `theme-color` metas in `index.html` equal to the `--bg` token of each scheme; change them together.
  - Native checkboxes: `accent-ok` when checking sets a status (task done), `accent-ink` otherwise (see forms). Test
    the check mark contrast in Safari, which keeps a white/black mark instead of picking the best one.
  - `selection:bg-info-bg selection:text-info`, `caret-accent`, `placeholder:text-muted`.
  - `select-none` only on chrome (drag handles, redundant labels), never on content.
  - Textareas: `resize-y`, not `resize-none`. `field-sizing-content` (support not stated in these guides) only with
    a `rows` value that still works without it.
  - `scrollbar-color` with tokens if ever needed; never animate it (WebKit flicker).

## Feature queries
- **Use:** `supports-[prop:value]:` / `not-supports-[...]:` variants, or `@supports` in `styles.css`.
- **Support:** `@supports at-rule()`: limited (Chrome/Edge 148, Firefox 157), unsupported in Safari, so we never use it.
- **Do / Don't:**
  - Detect a property or value instead: `@supports (container-type: scroll-state)`, `@supports (font-size: 1cqi)`,
    `@supports selector(:has(*))`.
  - Style queries have no `@supports` test; use the always-true query
    `@container style(--a: 1) or (not (style(--a: 1)))` only if ever needed.
  - Do not wrap an at-rule in a test for itself: unknown at-rules are already ignored.
  - When TypeScript must detect (`CSS.supports('animation-timeline', 'scroll()')`), set a class through a host
    binding and branch in CSS; never write styles from script.

## Sources
- css/: css.md, css-layout.md, responsive-design.md, size-aware-styling.md, style-parent-with-has.md,
  content-based-styling.md, child-state-based-styling.md, fluid-scaling.md, overflow-clipping-control.md,
  atrule-support-conditionals.md
- ui-atoms/: responsive-table.md, state-aware-sticky-headers.md, single-line-overflow.md,
  scrollability-affordance-hints.md
- visual-design/: dark-mode.md, color.md, contrast-color.md, browser-ui-theming.md, typography.md,
  improve-text-layout-and-legibility.md, visually-stable-font-fallbacks.md
- user-experience/: form-factor-adaptation.md
