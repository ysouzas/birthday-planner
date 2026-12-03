# Forms and inputs

How to build the app's forms (guest, budget, task, access, settings): when to show errors, how to link and announce
them, which keyboard hints iOS needs, and how far to style native controls (checkboxes, switches, selects, textareas,
steppers). Read it before adding or changing a field, a validation message or a control in `src/app/pages`. Our forms
use Angular Signal Forms (`form()`, `validate()`, `submit()`, `[formField]`) with `novalidate`, so the "touched" state
of a field plays the role that `:user-invalid` plays in plain HTML.

## Form structure
- **Use:** a real `<form (submit)="save($event)" novalidate>` with labelled native controls and one `<button type="submit">`.
- **Support:** HTML, Baseline widely available.
- **Do / Don't:**
  - Every helper button (add tier, remove row, cancel, show/hide) is `type="button"`; only the primary action is `type="submit"`.
  - Group related controls in `<fieldset>` with `<legend>` as its first child (price tiers, parents); no fieldset without a legend.
  - Visible `<label>` above text inputs, selects and textareas; checkbox/radio label text right after the box. Never a placeholder as the only label, and no `aria-label` where a visible label fits.
  - Label-to-field gap smaller than the gap between fields (`gap-1`/`gap-1.5` inside, `gap-3`/`gap-4` between).
  - Submit stays enabled so a tap shows every error; disable it only while a valid submit is in flight (`[disabled]="busy()"`, as access and budget forms do).
  - Submit text says the action ("Save", "Request access"); never reorder fields visually away from DOM/Tab order.
- **Choosing a control:** 1 yes/no → checkbox; 2-5 exclusive options → visible choices (our `segmented` radiogroup);
  6+ or tight space → `<select>`; many/dynamic → `<input list>` + `<datalist>`; multi-choice → checkboxes.
- **Auto-save forms** (the guest form saves on `change`, per the spec) always show the visible "saves when you leave
  the field" hint (`savesOnLeave`), so a change never saves silently.

## Validation timing (validate after interaction)
- **Use:** Signal Forms state: show a field's error only when `touched()` and `invalid()`; `submit()` marks every field
  touched, so a submit attempt shows all errors at once. This is the same timing as CSS `:user-invalid`.
- **Support:** `:user-valid` / `:user-invalid`: Baseline widely available since 2023-11-02 (Chrome 119, Edge 119,
  Firefox 88, Safari 16.5). Signal Forms timing needs no browser support.
- **Do / Don't:**
  - Errors appear on blur (touched) or submit, never on each keystroke; an error disappears as soon as the value is fixed (`invalid()` turns false while typing).
  - Keep one source of truth: the signal state drives the message, `aria-invalid` and the red border (`aria-invalid:border-bad`). Do not add a second `:user-invalid` style on the same fields.
  - Place format hints above the input when an autofill/keyboard popup could cover them below; keep rule lists visible until valid.
  - Client checks are for UX only: the API validates again and its error codes are shown per field (see `access.ts` `fieldError`).
- **Angular:**
  ```ts
  protected readonly titleError = computed(() => {
    const state = this.taskForm.title();
    return state.touched() && state.invalid() ? this.t('titleRequired') : null;
  });
  ```
- **Fallback:** none needed. On a plain native field without Signal Forms, style with `:user-invalid` (wrapped in `:is()`
  if combined with other selectors so one unknown selector does not drop the rule).

## Required-field feedback and error text
- **Use:** mark required fields in the label, show a worded error under the field, link it only while shown.
- **Support:** HTML/ARIA, widely available.
- **Do / Don't:**
  - Show the required mark in the label as `<span aria-hidden="true">*</span>` and explain it once above the form (text from the i18n table); the programmatic part is `required`/`aria-required` or the validator.
  - The error is never colour-only: either start every message with an icon that has a text alternative ("Error", from i18n) or word every message as an error ("Enter a name."). Pick one style per form. Say how to fix it when known.
  - Put the error id in `aria-describedby` only while the error is rendered, after any hint id. A reference to a hidden message is read from page load.
  - `aria-invalid`: always bound, `true` while the error shows and `false` otherwise (Firefox and Safari expose an empty `required` field as invalid from load, so "unset" is not neutral).
- **Angular:**
  ```html
  <input [id]="id('group')" [formField]="form.group"
    [attr.aria-invalid]="groupError() !== null"
    [attr.aria-describedby]="groupError() ? id('group-hint') + ' ' + id('group-error') : id('group-hint')" />
  @if (groupError(); as message) {
    <p [id]="id('group-error')" class="text-xs text-bad">{{ message }}</p>
  }
  ```

## Announcing errors and focus after a failed submit
- **Use:** after a failed submit, move focus to the first invalid field (or to the issues summary on the long budget
  form); for errors that appear on blur/change, one polite page-level live region, filled a moment later.
- **Support:** ARIA live regions and `focus()`, widely available.
- **Do / Don't:**
  - With `novalidate` the browser does not move focus: the submit handler must. Focus reaching the field reads its label, value and linked error.
  - Field errors are plain text linked by `aria-describedby`, not live regions: a region that is inserted or shown (rather than changed) is not announced reliably. Announce through one shared polite announcer (`core`, one element in the shell) that receives "label: message" ~500 ms after blur so it does not talk over the next field, and is cleared when the field is fixed.
  - The budget form's summary (`role="alert"` list naming each field) is the right pattern for a long form; give each item a link/button that focuses its field.
  - Announce a successful async save through `role="status"` (the sync bar already does).
- **Angular:** keep element refs with `viewChild()` and pick the first invalid one from the signal state.
  ```ts
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private readonly deviceInput = viewChild<ElementRef<HTMLInputElement>>('deviceInput');

  private focusFirstInvalid(): void {
    const fields = [
      { state: this.accessForm.name(), ref: this.nameInput() },
      { state: this.accessForm.deviceLabel(), ref: this.deviceInput() },
    ];
    fields.find(field => field.state.invalid())?.ref?.nativeElement.focus();
  }
  ```
  Call it after `submit()` resolves with the form still invalid (wait for render with `afterNextRender` if the error
  element is created by that change).

## Keyboard and autofill hints on iOS
- **Use:** `autocomplete`, `inputmode`, `enterkeyhint`, `autocapitalize`, `autocorrect`, `spellcheck`.
- **Support:** not stated in the guides (all are long-standing attributes on iOS Safari).
- **Do / Don't:**
  - `autocomplete` with the real token when the browser can help (`name` on the access form); `off` for fields about other people (guest name, phone, dietary), vendor data and amounts, so the owner's own details are not offered.
  - `inputmode="numeric"` for counts (adults, from-adults, minimum), `decimal` for money and VAT, `tel` with `type="tel"` for phones. Keep `type="text"` for these: no `type="number"` for codes or values where spinners, scroll-wheel changes or lost leading zeros hurt.
  - `enterkeyhint`: `next` on all but the last field, `done`/`go`/`send` on the last one (access and task forms already do).
  - On identifiers (device label, admin key, codes, search): `autocapitalize="none"` (or `off`), `autocorrect="off"`, `spellcheck="false"`. Leave the defaults on prose (notes, dietary, task title); `autocapitalize="words"` on person names.
  - One field per value (a phone in one input), never split boxes that auto-advance focus.
  - Never block paste (secrets come from a password manager). Secret fields are `type="password"`; their `autocomplete` token is a security decision (`current-password` lets the owner's password manager fill the admin key, `off` keeps it out of browser storage): run `security-audit` before changing one.
- **Fallback:** unknown attributes are ignored; nothing else needed.

## IME-safe Enter submit
- **Use:** only custom `keydown` Enter handlers need care; native implicit submit from an `<input>` in a `<form>` is already IME-safe.
- **Support:** `KeyboardEvent.isComposing`: limited availability; Chrome 56, Edge 79, Firefox 31; **unsupported in Safari**
  (WebKit bug 165004 delivers `compositionend` before the confirming Enter `keydown`).
- **Do / Don't:**
  - Prefer the native path: a `<form>` with a submit button and no Enter handler at all.
  - In a custom handler (a textarea that sends on Enter, an inline rename, a chooser input) call `preventDefault()` first, then return when `isComposing` is true **or** `keyCode === 229` (the Safari-safe check, nested under the Enter test), then `form.requestSubmit()` (runs validation and the `submit` handler, unlike `submit()`).
  - Shift+Enter keeps the newline in textareas; Cmd/Ctrl+Enter shortcuts need no IME check.
  - Always keep a visible submit button; shortcuts are extras.
- **Angular:**
  ```ts
  protected sendOnEnter(event: KeyboardEvent, form: HTMLFormElement): void {
    if (event.shiftKey) {
      return;
    }
    event.preventDefault();
    // Safari reports isComposing=false on the IME-confirming Enter; keyCode 229 still marks it.
    if (event.isComposing || event.keyCode === IME_PROCESS_KEY) {
      return;
    }
    form.requestSubmit();
  }
  ```
  `<form #f (submit)="save($event)"><textarea (keydown.enter)="sendOnEnter($event, f)"></textarea>…</form>`
  (`IME_PROCESS_KEY = 229` as a named constant; `keyCode` is deprecated but is the documented Safari fix.)
- **Fallback:** the `keyCode` check is the fallback; the guide's alternative is a 50 ms window around `compositionend` using `event.timeStamp`.

## Autofill styling
- **Use:** `:autofill` to add a non-colour cue to fields the browser filled.
- **Support:** limited availability; Chrome 110, Edge 110, Safari 15; unsupported in Firefox (matches only username/password there, bug 1923525).
  Older Chrome/Safari know only `:-webkit-autofill`: write `:is(:autofill, :-webkit-autofill)`.
- **Do / Don't:**
  - Keep the browser's autofill background and text colour (users read it as "filled for you").
  - If a cue is added, use a token ring that does not move layout: `box-shadow: inset 0 0 0 2px var(--line-strong)` in `styles.css` `@layer base`; never change `border-width` or `padding`.
  - Keep the focus outline; it must still differ from the autofill cue in more than colour.
- **Relevance:** low; only the access form's name field is meant for autofill. No JavaScript fallback.

## Brand colour on native controls (accent-color)
- **Use:** `accent-color` (Tailwind `accent-ink` / `accent-ok`) on checkboxes, radios, `range` and `progress`.
- **Support:** limited availability; Chrome 93, Edge 93, Firefox 92, Safari 26.2 (Dec 2025) per the guides
  (`brand-consistent-forms`, `checkbox`, `switch`, `slider` all agree).
- **Do / Don't:**
  - Use only token colours; they have light/dark values and `:root` sets `color-scheme: light dark`.
  - Give the accent at least 3:1 against the surface; test checked boxes in Safari in both themes: Safari keeps a white mark in light mode and a black one in dark mode and shifts the accent behind it, which can lose contrast (WebKit bug 244233; Android Chrome bug 343503163).
  - It tints only checkbox, radio, range and progress; inputs, selects and buttons are styled with token utilities.
  - One token per meaning across screens, because colour means status only: `accent-ok` when checking a box sets a status (a task done), `accent-ink` for every neutral choice. Not `accent-accent` (the brand colour is not a status).
- **Fallback:** older Safari shows its default blue control, still fully usable. Do not rebuild checkboxes with hidden inputs just for colour.

## Checkboxes
- **Use:** native `<input type="checkbox">` inside or tied to a `<label>`, `accent-color` for colour.
- **Support:** `accent-color` as above; CSS masks (only for a fully custom box): Baseline widely available since 2023-12-07 (Safari 15.4).
- **Do / Don't:**
  - Hit target: the label is the target, `min-h-11` (44 px) with `flex items-center gap-2.5`; the box stays `size-5` in relative units.
  - Keep a visible `focus-visible` outline (`focus-visible:outline-2 focus-visible:outline-accent`), at least 3:1; never remove it.
  - Disabled: lower opacity and `cursor-not-allowed`, plus text that says why when it matters.
  - "Select all" mixed state: set the `indeterminate` property from TS (no HTML attribute exists), e.g. `[indeterminate]="someChecked()"`; native boxes style it automatically.
  - Only if a design needs a custom shape: `appearance-none` on the input itself (it stays the interactive element), token colours, a mask icon from a `data:` SVG in `styles.css`, `forced-colors` handled, transitions under `motion-safe:`.

## Switches
- **Use:** `<input type="checkbox" switch>` for an on/off setting that applies at once.
- **Support:** limited availability; **Safari 17.4** only; unsupported in Chrome, Edge and Firefox.
- **Do / Don't:**
  - Good fit for the iPhone: Safari draws a native switch and exposes it as a switch; desktop browsers show a normal checkbox, which is an acceptable degradation (same value, same `change` event, read `.checked`).
  - Static attribute in the template (`<input type="checkbox" switch …>`); bind with `[attr.switch]="''"` only if it must be dynamic.
  - Colour with `accent-color` (token), visible `focus-visible` outline at least 3:1, label wraps or `for`/`id`, 44 px row.
  - Use a checkbox (not a switch) inside forms that are saved with a submit button.
- **Fallback:** the plain checkbox described above; nothing to load.

## Selects
- **Use:** the native `<select>` styled with token utilities (border, radius, `min-h-11`, `bg-surface`, `text-ink`); keep the iOS wheel picker.
- **Support:** `:user-invalid` on selects: widely available (Safari 16.5). Customizable select (`appearance: base-select`,
  `::picker(select)`, `<selectedcontent>`): limited availability; Chrome 135, Edge 135, Safari 27 (Sep 2026); unsupported in Firefox.
- **Do / Don't:**
  - Do not opt into `base-select` here: it replaces the iOS native picker with a web menu, is unsupported in Firefox and new in Safari, and our selects are plain text lists.
  - A required choice starts with `<option value="">` + instruction text (from i18n); show its error after a change or submit, like any field.
  - Option text must make sense alone (old engines drop markup inside options).
  - Every select has a label (`sr-only` only when a visible legend already names the group, as in the parents fieldset).
  - Changing a select never triggers navigation or a destructive action.
- **Fallback:** n/a (native select everywhere).

## Auto-growing textareas (field-sizing)
- **Use:** `field-sizing: content` (Tailwind `field-sizing-content`) on notes textareas, with a fixed width and min/max height.
- **Support:** Baseline newly available since 2026-06-16; Chrome 123, Edge 123, Firefox 152, Safari 26.2. Below our
  "widely available" line, so treat it as progressive enhancement.
- **Do / Don't:**
  - Keep `w-full` so the width never jumps when a placeholder is replaced; set `min-h-[3lh]` and `max-h-[10lh]` (it scrolls past the max).
  - Explicit `height`/`width` override it; flex/grid stretch can stop it shrinking (`self-start` if needed).
  - Keep `rows` on the element: browsers without `field-sizing` ignore the property and use `rows`, which is the Safari-safe path.
  - Do not disable resizing (`resize-none`) unless the field grows by itself.
  - Optional for inputs/selects (needs `min-w-[15ch]` and `max-w-[50ch]`); not needed in our full-width layouts.
- **Angular:** `<textarea rows="3" class="… w-full field-sizing-content min-h-[3lh] max-h-[10lh]" [formField]="form.notes"></textarea>`
- **Fallback:** fixed height with scrolling (default behaviour). The guide's mirrored-grid script is not worth its cost here.

## Numeric steppers and sliders
- **Use:** two 44 px `type="button"` buttons around a `type="text" inputmode="numeric"` input (the `adults-stepper` pattern); `<input type="range">` only when an approximate value is fine.
- **Support:** steppers: plain HTML. Range colour via `accent-color` as above.
- **Do / Don't:**
  - Wrap the stepper in `role="group"` with an i18n `aria-label`; buttons carry i18n labels ("one adult less/more") and `disabled` at the bounds.
  - Clamp typed values in TS; the live region with the new value stays polite.
  - A range needs a visible label, `min`/`max`/`step`, the formatted value in normal DOM text and `aria-valuetext` when it has a unit; style track/thumb only through vendor pseudo-elements in separate rule blocks (one unknown vendor selector drops the whole list).
- **Fallback:** n/a.

## Typography and hit areas
- Inputs, selects and textareas: at least 16 px (`font-size: max(16px, 1rem)` in `styles.css`), so iOS never zooms. The
  guide's variant `font: inherit; font-size: max(1rem, 1em)` also scales inside larger text.
- Controls at least 44 px (`min-h-11`); the guide asks for 48 px (52 px on coarse pointers): use `min-h-12` on the
  phone-first forms where space allows (the access form does).
- Single-column forms on the phone; two columns only from `sm:` for short paired fields (prices, dates).
- Logical properties (`ps-`, `pe-`, `ms-`) for spacing next to labels and icons.

## Sources
- forms/forms.md
- forms/validate-input-after-interaction.md
- forms/required-field-feedback.md
- forms/ime-safe-enter-submit.md
- forms/autofill-highlight-inputs.md
- forms/brand-consistent-forms.md
- forms/branded-select-styling.md
- forms/select-menu-interaction.md
- forms/form-fields-automatically-fit-contents.md
- forms/switch.md
- forms/slider.md
- ui-components/checkbox.md
- accessibility/accessible-error-announcement.md
