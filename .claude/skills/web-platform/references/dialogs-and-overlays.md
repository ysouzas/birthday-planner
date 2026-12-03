# Dialogs, sheets, popovers and toasts

How to build anything that sits over the page in Birthday Planner: modal confirms, bottom sheets on the phone,
the desktop detail panel, the "Deleted · Undo" toast, small action panels and hints. Read it before adding an overlay
to a screen (together with `festa-screen`). The defaults stay: confirms are the inline `components/confirm-row`, the
desktop detail is an in-flow panel beside the list, and announcements go through an `sr-only` `role="status"`
paragraph. Reach for the patterns below only when a screen truly needs an overlay.

## Choose the overlay

| Need                                                      | Use                                                                       |
| --------------------------------------------------------- | ------------------------------------------------------------------------- |
| "Are you sure?" for one action in a list or form          | `app-confirm-row` inline under the action (docs/ui.md), not a dialog       |
| Blocking choice or short form that must finish first      | modal `<dialog>` opened with `showModal()`                                 |
| Phone: a picker or form that slides up                    | the same modal `<dialog>`, styled as a bottom sheet                        |
| Desktop: detail beside a list (guest panel, group panel)  | in-flow `<section aria-labelledby>` in the layout, not the top layer       |
| Result of an action, with Undo                            | toast in one named region in the shell                                     |
| A few extra actions behind one button                     | disclosure (button + `@if`), or a `popover` button group as enhancement    |
| Explaining a control                                      | visible helper text; no hover tooltip (the iPhone has no hover)            |

## Modal dialog

- **Use:** native `<dialog>` opened from script with `showModal()`: inert page, focus kept inside, top layer,
  `::backdrop`, Esc and focus return to the opener come for free.
- **Support:** not stated in the guides for `<dialog>`/`showModal()` themselves (the guides only give data for the
  newer attributes below).
- **Do / Don't:**
  - Name it: `aria-labelledby` on its heading (an `h1`: it is the first heading in the modal's scope).
  - `autofocus` on the first field, or on the safe button (Cancel / Keep) in a destructive confirm.
  - Add no `role="dialog"`, `aria-modal`, focus trap, `inert` toggling or Esc handler: the native modal does all of it.
  - Never open it with `show()` or the `open` attribute (that is not modal).
  - Close with buttons that call `close(value)`; read `returnValue` in `(close)` and reset it to `''`. `''` means
    "dismissed without choosing" (Esc and the back gesture set no value).
  - Scope any `display` rule to `dialog[open]`, never on `dialog` alone (it would show the closed dialog).
- **Angular:** the component owns the element and exposes `open()`; the parent calls it through a template ref, so
  there is no `open` input that can drift when the user presses Esc.

```ts
let nextId = 0;

@Component({ selector: 'app-choice-dialog', templateUrl: './choice-dialog.html' })
export class ChoiceDialog {
  readonly heading = input.required<string>();
  readonly chosen = output<string>();
  protected readonly titleId = `choice-dialog-${++nextId}`;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  open(): void {
    const element = this.dialog().nativeElement;
    if (element.open) {
      return;
    }
    element.showModal();
  }

  protected choose(value: string): void {
    this.dialog().nativeElement.close(value);
  }

  protected onClose(): void {
    const element = this.dialog().nativeElement;
    const value = element.returnValue;
    element.returnValue = ''; // browsers differ on clearing it: never let a stale choice leak
    if (value !== '') this.chosen.emit(value);
  }
}
```

```html
<dialog #dialog class="dialog-motion card max-w-md p-5 backdrop:bg-scrim" [attr.aria-labelledby]="titleId"
        (close)="onClose()">
  <h1 [id]="titleId" class="font-display text-lg font-bold">{{ heading() }}</h1>
  <ng-content />
  <div class="mt-4 flex gap-2">
    <button type="button" autofocus class="min-h-11 flex-1 ..." (click)="choose('cancel')">{{ common('cancel') }}</button>
    <button type="button" class="min-h-11 flex-1 ..." (click)="choose('confirm')">{{ t('confirm') }}</button>
  </div>
</dialog>
```

`bg-scrim` needs a new neutral `--scrim` token in `src/styles.css` (light and dark values, a row in `docs/ui.md`;
ask the owner before adding it): the backdrop is not a status, and `ink` flips to a light colour in dark mode. Plain `type="button"` + `close(value)` keeps the dialog
independent of Angular forms; use `<form method="dialog">` only in a component that does not import the forms
modules.

## Dismissal: Esc, back gesture, tap outside

- **Use:** a modal already closes on Esc and the platform back gesture (it behaves as `closedby="closerequest"`).
  `closedby="any"` adds tap-on-backdrop; `closedby="none"` leaves closing to the code.
- **Support:** `<dialog closedby>` Limited availability: Chrome 134 (Mar 2025), Edge 134 (Mar 2025), Firefox 141
  (Jul 2025). **Unsupported in Safari.** `requestClose()` is in the installed TypeScript DOM types; the guides give
  no separate support line for it.
- **Do / Don't:**
  - Always keep a visible close/cancel button: it is the only dismissal every user and browser has.
  - Dirty form: put the "discard changes?" guard in a `(cancel)` handler, not in `closedby="none"` alone, so it also
    works in Safari (where Esc fires `cancel` and then closes). Do not count on `preventDefault()` for repeated Esc
    presses without a user activation.
  - When the guard keeps the dialog open, show a visible message, reserve its space with `invisible`/`visible` (not
    `@if`/`hidden`), point the focused button's `aria-describedby` at it, and add the Discard button where the
    existing buttons do not move under the finger.
  - A child widget that uses Esc (a combobox) must stop the key itself so the dialog does not close with it.
  - Run critical logic in `(close)` / `(cancel)`, not in a click handler that runs before closing.
- **Fallback (Safari first):** tap-outside where `closedby` is missing. Test the pointer position, not
  `event.target` (the dialog is also the target for its own padding), and require both press and release outside so
  a text-selection drag that ends on the backdrop does not close it:

```ts
private readonly lightDismissByScript = !('closedBy' in HTMLDialogElement.prototype);
private pressedOutside = false;

protected onPointerDown(event: PointerEvent): void {
  this.pressedOutside = this.lightDismissByScript && this.isOutside(event);
}

protected onPointerUp(event: PointerEvent): void {
  if (this.pressedOutside && this.isOutside(event)) this.dialog().nativeElement.requestClose('');
}

private isOutside({ clientX, clientY }: PointerEvent): boolean {
  const box = this.dialog().nativeElement.getBoundingClientRect();
  return clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom;
}
```

Bind `(pointerdown)` and `(pointerup)` on the `<dialog>` and add `closedby="any"` for the browsers that know it.
`requestClose()` goes through `cancel`, so the dirty-form guard still runs. (The two guides disagree here:
`light-dismiss-a-dialog` checks `event.target === dialog` on `click`; `dialog.md` uses the press-and-release position
test above, which is the safer one.)

## Page scroll under a modal

- **Use:** `overscroll-behavior: contain` on `dialog:modal` and on `dialog::backdrop` together with
  `overflow: hidden` on the backdrop (it is not a scroll container otherwise).
- **Support:** `overscroll-behavior` (on non-scrollable containers) Limited availability: Chrome 144 (Jan 2026),
  Edge 144 (Jan 2026), Firefox 150 (Apr 2026). **Unsupported in Safari.**
- **Do / Don't:**
  - Put the two rules once in `src/styles.css` (`@layer base`), not per component.
  - Never lock the page with `overflow: hidden` or `position: fixed` on `html`/`body`: it removes the scrollbar,
    jumps the scroll position and breaks the sticky sync bar.
  - Do not feature-detect it with `@supports`: every browser parses it and reports `true`.
  - Long content scrolls inside the dialog (`max-h-[85dvh] overflow-y-auto overscroll-contain` on its body), which
    contains scroll everywhere, Safari included.
- **Fallback:** none needed. In Safari a swipe on the backdrop may still scroll the page behind, but the page stays
  inert and the dialog's own scroll is contained. Accept it.

```css
@layer base {
  dialog:modal { overscroll-behavior: contain; }
  dialog::backdrop { overflow: hidden; overscroll-behavior: contain; }
}
```

## Bottom sheet on the phone

- **Use:** the same modal `<dialog>`, pinned to the bottom under 1024 px and centred from `lg:`.
- **Support:** as the modal dialog above.
- **Do / Don't:**
  - Classes: `m-0 mt-auto w-full max-w-full rounded-t-2xl pb-[max(env(safe-area-inset-bottom),1rem)]
    lg:m-auto lg:max-w-md lg:rounded-2xl` so it clears the home indicator (the tab bar uses the same inset rule).
  - Height from `dvh`/`svh` (`max-h-[85dvh]`), never `vh`, so the iOS toolbar does not cut it.
  - A visible close button (44 px, `aria-label` from the i18n table) at the top; no swipe-to-dismiss gesture (it would
    need the scroll-snap drawer machinery, and its initial-position helper is unsupported in Safari).
  - One sheet at a time; never a toast inside or behind it (see Toast).

## Desktop side panel

- **Use:** an in-flow `<section aria-labelledby>` beside the list (as `app-guest-panel` and `group-panel` do), not
  the top layer. Visible close button; on close, focus goes back to the row that opened it; a floating panel must
  never hide the focused element (WCAG 2.4.11).

## Declarative open/close (`commandfor`, `popovertarget`)

- **Use:** `command="show-modal" | "close" | "request-close" | "toggle-popover"` with `commandfor="id"` on a
  `<button>` opens and closes dialogs and popovers without script; `popovertarget` does the same for popovers only.
- **Support:** Invoker commands Baseline Newly available since 2025-12-12: Chrome 135 (Apr 2025), Edge 135
  (Apr 2025), Firefox 144 (Oct 2025), Safari 26.2 (Dec 2025). Popover (incl. `popovertarget`) Newly available since
  2025-01-27: Chrome 116, Edge 116, Firefox 125, Safari 17 (Sep 2023), **Safari iOS 18.3 (Jan 2025)**.
- **Do / Don't:**
  - Default path in this app: an Angular `(click)` that calls `open()` / `showModal()` / `close()`. It works on every
    supported iPhone and is what the specs exercise.
  - Use invoker attributes only where a missing feature leaves a working UI (for example an extra close button whose
    twin already uses `(click)`). Never put both a command attribute and a `(click)` that does the same on one button,
    and never `popovertarget` together with `commandfor` (double toggle).
  - Any command button inside a `<form>` needs an explicit `type="button"`.
  - Static ids go as plain attributes; generated ids as `[attr.commandfor]="id"`.
  - Custom `--name` commands add nothing over component outputs here; skip them.
  - A button that opens a dialog gets `aria-haspopup="dialog"`; one that reveals content gets `aria-expanded` kept
    in a signal.

## Enter and exit animation

- **Use:** `@starting-style` for the entry state, `transition-behavior: allow-discrete` on `display` (and `overlay`)
  for the exit.
- **Support:** `@starting-style` Newly available since 2024-08-06 (Safari 17.5, May 2024). `transition-behavior`
  Newly available since 2024-08-06 (Safari 17.4, Mar 2024). Transitionable `display`: Limited, Chrome 117, Edge 117,
  Safari 18 (Sep 2024); unsupported in Firefox. `overlay`: Limited, Chrome 117, Edge 117; **unsupported in Firefox
  and Safari**.
- **Do / Don't:**
  - Write `transition-behavior: allow-discrete` as its own declaration after `transition` (Tailwind:
    `transition-discrete`), never inside the shorthand.
  - `@starting-style` goes inside/after the open-state rule; it defines the entry only, never the exit.
  - Movement (`translate`, `scale`) only inside `prefers-reduced-motion: no-preference`; with `reduce` keep a short
    fade. Keep it short (menus under 150 ms, sheets about 200 ms).
  - Tailwind v4.3 (installed) has `starting:`, `open:`, `backdrop:` and `transition-discrete`; for the shared sheet
    motion prefer one rule in `src/styles.css` over long class lists.
- **Fallback (Safari first):** entry works in Safari from CSS alone. Exit: without `overlay` the dialog leaves the
  top layer at once, so in Safari the close is instant. Accept that by default. If an exit really matters, set a
  `data-closing` attribute from the close method, wait for `getAnimations()` (with a 2 s cap) and then `close()`;
  only light dismiss cannot be intercepted that way.

```css
@layer components {
  .dialog-motion { opacity: 0; transition: opacity 200ms ease-out, display 200ms, overlay 200ms;
                   transition-behavior: allow-discrete; }
  .dialog-motion[open] { opacity: 1; @starting-style { opacity: 0; } }
  @media (prefers-reduced-motion: no-preference) {
    .dialog-motion { translate: 0 1rem; }
    .dialog-motion[open] { translate: 0 0; @starting-style { translate: 0 1rem; } }
  }
  @media (prefers-reduced-motion: reduce) { .dialog-motion { transition-duration: 100ms; } }
}
```

For elements Angular adds and removes with `@if` (toasts), the `@starting-style` entry works the same way; for the
exit use Angular's `animate.leave` (present in the installed `@angular/core` 22.3), which keeps the node until its
CSS transition ends.

## Toast "Deleted · Undo"

- **Use:** one toast region in the shell, fed by a `@Service()` holding a signal list; each toast is a `card` with
  the message, **Undo** and a close button. The spec asks for 10 s after a delete (docs/ui.md).
- **Support:** Popover as above (Safari iOS 18.3). `ariaNotify()` Newly available since 2026-09-14: Chrome 141
  (Sep 2025), Edge 141 (Oct 2025), Firefox 150 (Apr 2026), Safari 27 (Sep 2026). Not in the installed TypeScript DOM
  types.
- **Do / Don't:**
  - One container, always in the DOM from load, same place on every screen: `<section role="region"
    [attr.aria-label]="t('notifications')">` above the tab bar (bottom offset from the safe area), bottom-right on
    desktop.
  - The guide's `popover="manual"` exists to stay above other top-layer UI; since a toast must never show while a
    modal is open, a fixed region with a `z-` above the page is enough and works everywhere. Add
    `popover="manual"` + `showPopover()` only if a future overlay needs it, behind
    `'showPopover' in HTMLElement.prototype`.
  - Announce only the visible text, plus "Actions available" (i18n) when Undo is shown. Never move focus into the
    toast when it appears.
  - The 10 s timer pauses while focus is inside the toast or a pointer is over it, and restarts on leave.
  - Dismissing a focused toast moves focus to the next toast, else back to where the user was.
  - Undo must also exist elsewhere: the Trash screen restores deletes, so the toast is only a shortcut, and the
    information survives its disappearance.
  - While a modal dialog is open, queue toasts and show them after it closes; never put a toast inside a dialog.
  - Text must reflow at 200 % text size and at 320 px wide.
- **Fallback:** `ariaNotify` where present, else the region's `sr-only` `role="status" aria-live="polite"`
  paragraph the app already uses (polite, not the guide's `assertive`: an undo hint is not urgent).

```ts
interface AriaNotifier { ariaNotify(message: string): void; }
const canNotify = (doc: Document): doc is Document & AriaNotifier => 'ariaNotify' in doc;
```

## Small action panel (menu-like)

- **Use:** a disclosure first: a button with `aria-expanded` (signal) and the actions rendered with `@if` right
  after it. As an enhancement, a `popover="auto"` button group placed immediately after its trigger, opened with
  `popovertarget` (longer support than `commandfor`).
- **Support:** Popover as above. `focusgroup` (what gives a real menu its arrow keys for free): Limited, Chrome 150
  (Jun 2026), Edge 150 (Jul 2026); **unsupported in Firefox and Safari**. Anchor positioning: the guides disagree.
  `menu.md` says `position-area` is Baseline Newly available since 2026-01-13 (Chrome 129, Edge 129, Firefox 147,
  Safari 26); `viewport-aware-dropdowns.md` and `persistent-toast-notifications.md` say anchor positioning is Limited
  (Chrome 157, Edge 157, Safari 27; unsupported in Firefox). Treat it as not safe without `@supports`.
- **Do / Don't:**
  - It is a button group, not an ARIA menu: no `role="menu"`/`menuitem`, no `aria-haspopup="menu"`, unless the full
    arrow/Home/End/Esc keyboard contract is built.
  - Each action a `<button type="button">` of 44 px; Tab leaves the panel; Esc closes it and focus returns to the
    trigger (when an action inside hides the panel, focus the trigger yourself).
  - Gate `inset: auto`, `margin: 0`, `position-area` and `position-try-fallbacks: flip-block, flip-inline` inside
    `@supports (position-area: block-end)`; outside it keep a fixed bottom bar (on the phone a bottom sheet is the
    better pattern anyway). Never set `inset: auto` unconditionally (the panel ends up at 0,0).
  - Logical keywords only (`block-end`, `span-inline-end`), never mixed with physical ones.

## Tooltips

- **Use:** none by default: visible helper text or a tap-to-open hint (a disclosure). The iPhone has no hover.
- **Support:** anchored container queries (arrow that follows a flip): Limited, Chrome 143 (Dec 2025), Edge 143;
  **unsupported in Firefox and Safari**. Skip arrows.
- **Do / Don't:** a hint must not cover the focused control (WCAG 2.4.11); Tab does not close a `popover="auto"`,
  so close it when it stops being relevant.

## Not needed here

Reparenting an open dialog (`moveBefore()`: Limited, Chrome 133, Edge 133, Firefox 144; unsupported in Safari): keep
each dialog inside its owning component. A swipe drawer: the shell already has a tab bar and a sidebar.

## Testing (Vitest + jsdom 31)

jsdom's `HTMLDialogElement` has no `showModal()`, `close()` or `requestClose()`, so dialog specs define them on the
prototype in the spec setup (set/remove `open`, store `returnValue`, dispatch `close`) with `Object.defineProperty`,
then assert the open state, the emitted value, focus on the `autofocus` control and the i18n'd accessible name.

## Sources

ui-components/dialog.md, ui-behaviors/light-dismiss-a-dialog.md, ui-behaviors/platform-controls-dismiss-dialog.md,
ui-behaviors/prevent-page-scroll-under-modal-dialog.md, ui-behaviors/declarative-dialog-popover-control.md,
ui-behaviors/custom-button-actions.md, ui-behaviors/animate-to-from-top-layer.md,
ui-behaviors/animate-element-entry-exit.md, ui-behaviors/persistent-top-layer-ui.md,
ui-components/persistent-toast-notifications.md, ui-atoms/position-aware-tooltips.md,
ui-atoms/viewport-aware-dropdowns.md, ui-components/menu.md (skimmed), ui-components/navigation-drawer.md (skimmed).
