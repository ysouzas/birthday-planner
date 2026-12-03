# Accessibility

Read before building or reviewing any template in `src/app`: landmarks and names, titles and focus on route change,
live regions, form errors, focus after delete/undo, segmented controls and tabs, progress, motion, forced colours,
OS text size and zoom, CSS-generated text, searchable hidden content. Adds to `docs/ui.md` "Touch, focus and
accessibility". Test with VoiceOver on iOS Safari (home-screen app) and with a keyboard on desktop.

## Landmarks, headings and lists
- **Use:** native `<header>`, `<nav>`, `<main>`, `<aside>`, `<footer>`, `<h1>`-`<h6>`, `<ul>`/`<ol>`, `<table>`.
- **Support:** Baseline widely available (not stated in the guide; plain HTML).
- **Do / Don't:**
  - One `<main>` (the shell's `<main id="content">`). Every `<nav>` gets a distinct `aria-label` that does **not**
    contain the word "navigation" (it is read as "Main navigation, navigation").
  - Do not give every `<section>` a name: a named section becomes a `region` landmark, and too many of them dilute
    landmarks. `aria-labelledby` on a section is fine when it is a real, separately useful area.
  - One `<h1>` per screen, levels in order (no `h1` → `h3`). An `<h1>` inside a modal dialog is allowed.
  - Never put a heading inside `<summary>` (some browsers expose summary as a button and drop the heading). A
    disclosure that must be a heading is `<h2><button type="button" aria-expanded>` (as Tasks' "Done · 4").
  - **Safari:** `<ul>`/`<ol>` outside `<nav>` lose list semantics under `list-style: none` (Tailwind preflight sets
    it on every list) or `display: flex/grid`. Add `role="list"` to every styled `<ul>`/`<ol>` whose count matters
    (guests, tasks, trash). No list markup around radios or checkboxes.
  - A skip link helps only where repeated links come first: the desktop sidebar precedes `<main>`; the phone tab bar
    comes after it. One skip link to `#content` at the very top, visible on focus, is enough.
- **Angular:**
  ```html
  <a href="#content" class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 ...">{{ t('skip') }}</a>
  <ul role="list" class="card divide-y divide-line">...</ul>
  ```
- **Fallback:** none needed.

## Page title and focus after a route change
- **Use:** a unique `<title>` per screen ("Guests · 1st birthday") updated on every navigation, and focus moved to
  the new screen's `<h1 tabindex="-1">`.
- **Support:** not stated (plain DOM).
- **Do / Don't:**
  - Front-load the unique part: `Guests · 1st birthday`, not `1st birthday · Guests`. Never an empty title, never
    the same title on every screen.
  - Titles are visible text, so they come from the i18n tables: put an i18n key in the route's `title` (or `data`)
    and resolve it in a custom `TitleStrategy` that reads `I18n`.
  - Target the heading with `tabindex="-1"` (not the whole `<main>`): screen magnifiers follow it and Tab continues
    from there. Never a positive `tabindex`.
  - Do not move focus on the first load or when only query params change (filters); only on a new screen.
- **Angular:** a small directive on each page's `<h1>` focuses its own host, so no DOM query is needed. A core
  service records whether a navigation (not the first load) happened.
  ```ts
  @Directive({ selector: 'h1[appPageHeading]', host: { tabindex: '-1', class: 'outline-none' } })
  export class PageHeading {
    constructor() {
      const host = inject<ElementRef<HTMLElement>>(ElementRef);
      const nav = inject(NavigationFocus); // true after a NavigationEnd that was not the first
      afterNextRender(() => { if (nav.shouldFocus()) host.nativeElement.focus(); });
    }
  }
  ```
  `access-wait.ts` already focuses its heading through `viewChild()` when its state changes; same idea.
- **Fallback:** none needed.

## Accessible names and descriptions
- **Use:** `<label for>`, `<caption>`, `<legend>`, visible text, then `aria-labelledby`, then `aria-label`.
- **Support:** not stated (plain HTML/ARIA); `aria-description` support is not stated either.
- **Do / Don't:**
  - Icon-only buttons need an `aria-label` from the i18n table; the icon `<svg aria-hidden="true">`. A `title`
    tooltip is not a name (hover only), and neither is a `placeholder`.
  - The accessible name must contain the visible text exactly ("Delete" → "Delete Guest A", never "Remove Guest A").
  - Repeated buttons in one view ("Edit", "Delete" on every row) must differ by name: visually hidden text
    (`Delete <span class="sr-only">{{ guest.name }}</span>`) or `aria-describedby` pointing at the row title.
  - Do not repeat state that ARIA already exposes (`aria-expanded`, `aria-pressed`, `aria-checked`) in the label,
    and do not put `aria-label` on a plain `div`/`span` without a role (it is ignored).
  - Hints go in `aria-describedby` (place the hint above the input), not inside the label.
  - `aria-hidden="true"` never on anything focusable or on its parent.
- **Fallback:** none needed.

## Live regions and status messages
- **Use:** one polite region (`role="status"`) per area, always in the DOM, text swapped by a signal; `role="alert"`
  only for critical, time-sensitive problems.
- **Support:** not stated (ARIA live regions; VoiceOver on iOS honours them).
- **Do / Don't:**
  - Urgency: critical (data loss, refused change, access revoked) → `role="alert"`; standard ("Saved", "Restored
    Guest A", "Offline, 3 changes waiting") → `role="status"`; passive (character count) → no live region.
  - The region must exist before its text changes: render it unconditionally, never inside an `@if` that appears
    with the message (a region that is shown rather than changed is not announced reliably).
  - `role="status"` already implies `aria-live="polite"`: write only the role.
  - Do not announce interstitial states ("Loading…", "Syncing") unless they mean something; the sync bar already
    skips the routine poll. Use a progress element for loading instead.
  - Debounce regions that can change many times a second (search result counts, the adults stepper while held).
  - Delay an announcement ~500 ms when focus is moving at the same moment (closing a confirm row, a sheet), so the
    focus announcement does not swallow it. Do not write to a region inside content that is about to become inert.
  - Clear then set (as `trash.ts` does) so the same text twice is announced twice.
- **Angular:**
  ```html
  <p class="sr-only" role="status">{{ announcement() }}</p>
  ```
  ```ts
  this.announcement.set('');
  if (await this.state.restore(id)) this.announcement.set(this.t('restored', { label }));
  ```
- **Fallback:** none needed.

## Form errors that are announced at the right time
- **Use:** `:user-invalid` for the visual state, `aria-invalid` + `aria-describedby` set from the same moment, one
  polite announcer, focus on the first invalid field after a failed submit.
- **Support:** `:user-valid` / `:user-invalid`: Baseline widely available since 2023-11-02; Chrome 119, Edge 119,
  Firefox 88, Safari 16.5.
- **Do / Don't:**
  - Start every field at `aria-invalid="false"`, not unset: Firefox and Safari expose an empty `required` field as
    invalid from page load, which VoiceOver reads before the user typed anything.
  - Add the error's id to `aria-describedby` only while the error is shown; text referenced by `aria-describedby`
    is read even when hidden.
  - Inline field errors are plain text, not live regions (several would fire at once and interrupt). On submit,
    focus the first invalid field (its description is then read); on blur, announce "Name: <error>" once through
    the page's polite region after ~500 ms. `role="alert"` is for a form-level failure from the API only.
  - A long form may use an error summary (heading + one link per invalid field) and focus it instead.
  - Keep `required` (not `aria-required`) and do not add "required" to descriptions.
  - Our forms validate in signals, not native constraints, so the signal that shows the error is the one that sets
    `[attr.aria-invalid]` and the `aria-describedby` id: they can never disagree.
- **Angular:**
  ```html
  <input [id]="id('name')" required [attr.aria-invalid]="error('name') !== null"
         [attr.aria-describedby]="error('name') ? id('name-error') : null" />
  @if (error('name'); as message) { <p [id]="id('name-error')" class="text-xs text-bad">{{ message }}</p> }
  ```
- **Fallback:** where `:user-invalid` is missing (not an issue on our targets) the signal-driven state already works.

## Focus after delete, undo, confirm and overlays
- **Use:** move focus to something that still exists; native `<dialog>.showModal()` for modals; `inert` on outside
  content for custom overlays.
- **Support:** not stated in these guides (see the dialogs reference file).
- **Do / Don't:**
  - After a delete, focus the next row (or the previous one, or the list heading when the list is empty), and
    announce "Guest A moved to the trash" politely. Never leave focus on a removed node (it falls to `<body>`).
  - After undo/restore, focus the restored row or keep focus on the trigger and announce the result.
  - Inline confirms: focus the confirm row when it opens (`confirm-row.ts` does) and return focus to the trigger on
    cancel or Escape (`trash.ts` `cancelEmpty` does).
  - Modal: `showModal()` makes the rest inert, so no focus trap; return focus to the opener on close. Custom
    overlay (the updating screen in `app.html`): `role="dialog"`/`alertdialog`, focus moves into it, the rest `inert`.
  - `disabled` removes a button from the tab order; use `aria-disabled="true"` (and ignore clicks) where users must
    still land on it and learn why (e.g. a disabled "Save" while offline).
  - Never act on focus alone (no auto-submit or navigation on focus/blur).
- **Fallback:** none needed on our targets.

## Segmented controls, radio groups and tabs (keyboard)
- **Use:** our `app-segmented` (`role="radiogroup"` + `role="radio"` buttons, roving `tabindex`, arrows move and
  choose). For a real tab widget: `<button role="tab">` in a `tablist` with the same roving pattern.
- **Support:** `focusgroup` (native roving focus): limited availability, Chrome 150, Edge 150; unsupported in Firefox
  and Safari. `hidden="until-found"`: limited, Chrome 102, Edge 102, Firefox 148; unsupported in Safari.
- **Do / Don't:**
  - Keep the hand-written roving `tabindex`: `focusgroup` does nothing on iOS Safari. Reach the option buttons
    with `viewChildren('option')` (a `#option` ref on each button) to move focus, not by walking the DOM.
  - Selection follows focus by default (as `app-segmented` and native radios do). Use activation on Enter/Space only
    when choosing is costly (fetch, URL change, big layout shift).
  - Add Home/End (first/last) to `move()`; `preventDefault()` only for keys handled so Tab keeps working.
  - Focus entering the group lands on the selected item (we already give only it `tabIndex = 0`).
  - **Never** use `tablist`/`tab` for page navigation: the shell's tab bar and sidebar are links in a `<nav>` with
    `aria-current="page"`, which is correct.
  - Tabs: name the tablist; `aria-selected` on the tab; panels `role="tabpanel"` with `aria-labelledby` the tab and
    `tabindex="0"` if they hold nothing focusable; no `aria-controls` (no screen reader uses it); render the initial
    selected state in the template.
  - Show the selected segment/tab with a shape too, not only colour, and without changing its size (no
    `font-weight`/padding swap that shifts neighbours). Style it from the ARIA attribute (`aria-checked:` /
    `aria-selected:` Tailwind variants) so visual and accessible state cannot diverge.
- **Fallback:** Safari is the fallback case: roving `tabindex` + `keydown`, panels with plain `hidden` / `@if`.

## Progress bars and loading
- **Use:** native `<progress value max>` with a label; for a busy screen, an indeterminate `<progress aria-label>`
  or an `aria-hidden` spinner next to visible text.
- **Support:** not stated for `<progress>` (widely available HTML). `accent-color`: limited availability, Chrome 93,
  Edge 93, Firefox 92, Safari 26.2. Registered custom properties (`@property`): Baseline newly available since
  2024-07-09, Safari 16.4.
- **Do / Don't:**
  - Every progress bar has a name: `aria-labelledby` the heading.
  - Build bars with `<progress [value] [max]>`: value and range are exposed natively and the fill is pure CSS.
  - Custom styling needs `appearance-none`; style the fill with `::-webkit-progress-value` (Safari/Chrome) and
    `::-moz-progress-bar` in **separate** rules (grouping them invalidates both). `border-radius` / `background`
    on the element silently drop the default look, so go fully custom or only use `accent-color`.
  - Never focus a `<progress>` and never put fallback text inside it. Announce completion via the polite region.
  - Avoid `aria-busy`; hide not-yet-ready content with `hidden` instead.
  - Under reduced motion, slow an indeterminate bar or spinner down (e.g. 6-10 s per turn) rather than stopping it,
    so it still reads as "working".
- **Angular:**
  ```html
  <progress class="h-2 w-full appearance-none overflow-clip rounded bg-line [&::-webkit-progress-bar]:bg-transparent
    [&::-webkit-progress-value]:bg-ok-fill [&::-moz-progress-bar]:bg-ok-fill"
    [value]="doneCount" [max]="steps.length" aria-labelledby="progress-title"></progress>
  ```
- **Fallback:** without `accent-color` the platform colour shows; the fully custom styling works on Safari.

## Reduced motion, contrast, forced colours
- **Reduced motion** (support not stated): declare transitions/animations under `motion-safe:` (details in the
  motion reference); slow activity indicators instead of removing them.
- **Use:** `:focus-visible` outlines, borders for shape, system colours under `forced-colors: active`.
- **Support:** not stated for `forced-colors`/`prefers-contrast` in these guides. `scrollbar-color`: Baseline newly
  available since 2025-12-12, Safari 26.2.
- **Do / Don't:**
  - Focus: `focus-visible:outline-2 focus-visible:outline-offset-2` (outline, not `ring-*`). Tailwind `ring-*`,
    `shadow-*` and backgrounds are box-shadow/background, which forced-colours mode removes. Custom rings need
    3:1 against what is next to them.
  - A selected state drawn only with background, `shadow-*` or `ring-*` disappears in forced colours: give it a
    border too (a `border-transparent` one is enough; forced colours paints it) or a `forced-colors:outline` on
    `aria-checked="true"` / `aria-selected="true"`.
  - Tab underlines: a border on a pseudo-element, never `box-shadow` or a background.
  - Icons: `<svg>` with `stroke-current`/`fill-current` keep working; CSS-mask icons need `forced-color-adjust: none`.
  - Gradients and background-only shapes (progress fill, RSVP bar, spinner trail) vanish in forced colours: give
    them a border or draw them with `CanvasText`/`Canvas` behind `forced-colors:`.
  - Text 4.5:1, UI shapes and focus 3:1 in both themes; check every new token pair. Colour never alone (status pills
    carry text).
  - Only if we ever style scrollbars: give `prefers-contrast: more` a stark thumb/track, never transition
    `scrollbar-color` (WebKit flicker bug).
- **Fallback:** where `forced-colors` is unsupported, nothing changes.

## OS text size (Dynamic Type) and zoom
- **Use:** `<meta name="text-scale" content="scale">` with `rem`-based type, and never block zoom.
- **Support:** `<meta name="text-scale">`: limited availability, Chrome 146, Edge 146; **unsupported in Firefox and
  Safari**. Unsupported browsers keep the default 16 px base, "and the user can still utilize standard manual page
  zoom or pinch-to-zoom".
- **Do / Don't:**
  - Size text in `rem` (Tailwind `text-xs`...`text-2xl`, or `text-[0.9375rem]` for 15 px) and unitless line
    heights. Arbitrary px sizes (`text-[15px]`) never follow a text-scale setting: convert them when touching a
    screen.
  - Never set `font-size` on `html`/`:root` (ours does not); never combine the meta with
    `env(preferred-text-scale)` (double scaling). Fluid type mixes `rem` with `vw` (`clamp(2rem, 1.25rem + 2vw,
    4rem)`), never `vw` alone.
  - Text containers grow: no fixed `h-*`/`max-h-*` on text, no `whitespace-nowrap` on sentences (pills are short
    labels and may keep it; truncated names need the full text reachable). Use `min-h-11`, not `h-11`.
  - Test at 200 % text and at 320 CSS px width: no clipping, overlap or two-way scrolling.
  - **iOS Safari:** the meta is ignored and there is no standard Dynamic Type path, so pinch-zoom is the only way an
    iPhone user can enlarge text (WCAG 1.4.4, resize to 200 %).
  - **Never block zoom:** no `maximum-scale` / `user-scalable=no` in the viewport meta and no script that cancels
    pinch gestures. `touch-action: manipulation` (removes only double-tap zoom) and 16 px inputs (no focus zoom) are
    the right tools against accidental zoom.
- **Fallback:** Safari: rem sizes + pinch-zoom.

## Text generated by CSS
- **Use:** keep meaningful text in the DOM; CSS `content` only for decoration, with alt text syntax.
- **Support:** alt text for generated content: Baseline newly available since 2024-07-09; Chrome 77, Edge 79,
  Firefox 128, Safari 17.4.
- **Do / Don't:**
  - Never put labels, state or instructions in `content` (WCAG F87).
  - Decorative glyphs (separators "·", arrows) as `content: "·" / ""`, preceded by a plain `content: "·"` line for
    older engines. An image in `content` is presentational already: no `/ ""`.
  - Do not repeat DOM text in the alt (`Save` + `/ "Save"` reads "Save save"); do not describe emoji with their own
    name.
  - Prefer a token utility in `styles.css` over Tailwind arbitrary `before:content-[...]` for the two-line fallback.
  - Text the app generates (seating result, import report): show it as normal DOM text and announce a one-line
    summary ("12 tables, 3 guests without a seat") through the polite region, not the whole result.
- **Fallback:** the single-value `content` line first; older browsers read the glyph.

## Content that is hidden but searchable
- **Use:** `<details>`/`<summary>` (with `name` for one-open-at-a-time); `hidden="until-found"` + `beforematch` when
  the trigger lives elsewhere.
- **Support:** `<details>`: Baseline widely available since 2020-01-15; Safari 6. `hidden="until-found"`: limited,
  Chrome 102, Edge 102, Firefox 148; unsupported in Safari.
- **Do / Don't:**
  - Content removed by `@if` (collapsed "Done" tasks, closed panels) cannot be found with find-in-page; that is fine
    on the phone, worth fixing only for long desktop lists.
  - `<details>` is searchable everywhere, but never put a heading in `<summary>`: keep our heading + button
    disclosure where the trigger must be a heading.
  - With `hidden="until-found"`: listen to `beforematch` to set `aria-expanded`/the signal; no `display`/`visibility`
    and no padding/border/background on that element (put them on a child); never for secrets; not a replacement
    for `sr-only`.
  - Setting `el.hidden = 'until-found'` in Safari just sets plain `hidden` (no detection needed).
- **Fallback:** the guide's fallback is to show all such content where `onbeforematch` is missing, i.e. always on iOS.
  For us, prefer keeping it collapsed on Safari (plain `hidden`) and treat until-found as a desktop enhancement.

## Testing
- Keyboard only on desktop (Tab, Shift+Tab, arrows, Home/End, Enter, Space, Esc): everything reachable, no trap.
- VoiceOver on iOS Safari (the installed app): rotor landmarks/headings, announcements, focus after each action.
- Lighthouse in Chrome DevTools catches missing names and contrast; a full score is not proof.

## Sources
- accessibility/accessibility.md
- accessibility/accessible-error-announcement.md
- accessibility/respect-os-text-scale.md
- accessibility/accessible-generated-content.md
- ui-components/tabs.md
- ui-components/progress.md
- ui-components/spinner.md
- ui-components/toolbar.md
- ui-behaviors/search-hidden-content.md
- visual-design/adapt-scrollbar-to-contrast-preferences.md
