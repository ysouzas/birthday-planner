---
name: festa-screen
description: Recipe to build or change a screen of the Birthday Planner app (Angular 22): the lazy route under the shell, the standalone page component with signals and control flow, its *.i18n.ts table in pt and en, Tailwind token classes only (pills, card), phone layout with the tab bar and safe areas plus the desktop sidebar/table/side panel from 1024 px, the accessibility checklist, where the data comes from (state services over the IndexedDB copy, @shared rules for numbers) and the specs in tests/pages. Use whenever you create or change anything in src/app/pages, src/app/components or src/app/shell, add a route, add visible text, or are asked to build a screen such as Guests, Budgets, Compare, Tasks, Tables, Admin, Import a file, Access or Party settings.
---

# Build a screen

Sources, in this order: `docs/SPEC.md` (section 10 "Screens" plus the rules section the screen shows), `docs/ui.md`
(tokens, layout and the description of that screen), `CLAUDE.md`. Data and writes: the `festa-sync` skill. Numbers:
the `festa-rules` skill. Angular API doubts: the `angular-developer` skill. Which platform feature to use (dialog, popover, form controls,
live regions, layout, motion) and how far iOS Safari supports it: the `web-platform` skill. If the spec and `ui.md` disagree, the spec
wins; fix `ui.md` in the same change.

**Before coding, say in one line which UX principles apply** (e.g. "one main action, status pills, totals as
filters, 44 px targets") and which open question from SPEC section 16 the screen touches. Ask it before coding that
part.

## 1. Files

```
src/app/pages/<name>/<name>.ts        # component class (selector app-<name>), no "Component" suffix: Guests, BudgetDetail
src/app/pages/<name>/<name>.html      # template (templateUrl; lint limits inline templates)
src/app/pages/<name>/<name>.i18n.ts   # every visible text, pt + en
src/app/pages/<name>/<part>.ts        # pieces used only by this page (same folder)
src/app/components/<piece>/...        # pieces used by 2+ screens (sync-bar, status pill, stepper, segmented)
tests/pages/<name>.spec.ts            # specs, never next to the source
```

Kebab-case folders and files, PascalCase classes, `app-` selectors. Imports with `@core/*`, `@components/*`,
`@pages/*`, `@shared/*`; siblings relative. Separate `import type` lines.

## 2. Route (`src/app/app.routes.ts`)

Signed-in screens are lazy children of the shell; the access screens are outside it (no tab bar):

```ts
{
  path: '',
  loadComponent: () => import('./shell/shell').then(m => m.Shell),
  children: [
    { path: '', pathMatch: 'full', redirectTo: 'guests' },
    { path: 'guests', loadComponent: () => import('./pages/guests/guests').then(m => m.Guests) },
    { path: 'guests/:id', loadComponent: () => import('./pages/guests/guest-detail').then(m => m.GuestDetail) },
    // ...
  ],
},
{ path: 'access', loadComponent: () => import('./pages/access/access').then(m => m.Access) },
{ path: '**', redirectTo: '' },
```

- Routes are English, like folders, classes and code: `guests`, `budgets`, `tasks`, `tables`, `more`, `progress`,
  `access` (sub-screens follow: `guests/:id`, `guests/affinity`, `budgets/new`, `budgets/:id`,
  `budgets/compare/:category`, `more/import`, `more/settings`, `more/trash`; a fixed sub-path goes **before** the
  `:id` route of the same parent). Only the visible labels are translated, from the i18n tables. Route params read
  with `input()` (component input binding) or `ActivatedRoute` turned into a signal.
- Add the tab or sidebar entry in `shell/shell.ts` (`items`, label key in `core/common.i18n.ts`, SVG path) with
  `routerLink` + `routerLinkActive` + `ariaCurrentWhenActive="page"` (active tab `text-accent font-semibold`, active
  sidebar item `bg-ink text-canvas`).
- Admin-only screens: hide the entry for `user` and guard the route by role, but the real check is the API guard.

## 3. Component

```ts
import { Component, computed, inject, signal } from '@angular/core';

import { COMMON_TEXT } from '@core/common.i18n';
import { GuestsState } from '@core/guests-state';
import { I18n } from '@core/i18n';
import { headcount } from '@shared/guests';
import type { Id, Rsvp } from '@shared/models';

import { GUESTS_TEXT } from './guests.i18n';

type GuestFilter = 'all' | 'adults' | 'children' | 'noFamily';

/** Guest list with totals that filter, search, chips and families grouped. */
@Component({
  selector: 'app-guests',
  templateUrl: './guests.html',
})
export class Guests {
  private readonly i18n = inject(I18n);
  private readonly state = inject(GuestsState);
  protected readonly t = this.i18n.for(GUESTS_TEXT);
  protected readonly common = this.i18n.for(COMMON_TEXT);

  protected readonly filter = signal<GuestFilter>('all');
  protected readonly totals = computed(() => headcount(this.state.guests(), this.state.basis()));

  protected setRsvp(id: Id, rsvp: Rsvp): void {
    void this.state.setRsvp(id, rsvp); // queue + optimistic copy (festa-sync)
  }
}
```

- Standalone (default), `inject()`, state in `signal` / `computed` / `linkedSignal`; `input()` / `output()` /
  `model()` for components; no decorators `@Input` / `@Output`, no `ngOnChanges`, no manual subscriptions (use
  `toSignal` or `takeUntilDestroyed` when RxJS is unavoidable).
- Services are `@Service()` in `src/app/core/`. A page never creates its own HTTP calls.
- `protected` for what the template uses, `private readonly` for injected services.
- Forms: Signal Forms or reactive forms, validation messages from the i18n table, numbers accept `,` and `.`.

## 4. Where the data comes from

- **Read** from the state services (`GuestsState`, `BudgetsState`, `TasksState`, `TablesState`, `GroupsState`,
  `EventState`), which
  expose signals over the IndexedDB copy (deleted docs filtered out). The screen renders from the copy at once; no
  spinner when a copy exists. A cold start without a copy shows a skeleton, never a blank page.
- **Compute** every count, total, warning and seating in `computed()` with `api/src/shared/*` (`effectiveRsvp`,
  `headcount`, `computeBudget`, `partyTotals`, `autoSeat`, task sections). Never re-implement a rule or store a
  result.
- **Write** only through the state service methods (`store.mutate(kind, id, patch)`): changed fields only, client
  UUID for new docs. Never `fetch`/`HttpClient` from a page. Deletes show the "Deleted · Undo" toast.
- **Simulators** (budget detail, compare) are local signals initialised from the current headcount; they never write.
- Admin data (requests, devices, activity, trash, import/export) goes through `core/api-client` methods, online only,
  with a clear offline message.
- API errors: show the translated `code` (`core/api-error.i18n.ts`), never the English `error` text.

## 5. Texts (`<name>.i18n.ts`)

```ts
import type { Messages } from '@core/i18n';

export const GUESTS_TEXT = {
  // Each `pt` holds the Brazilian Portuguese twin of `en` (left out here: Markdown stays English).
  title: { pt: '…', en: 'Guests' },
  infantsNote: { pt: '…', en: '{n} babies up to 3 years old are free.' },
  search: { pt: '…', en: 'Search by name, restriction or family' },
} satisfies Messages;
```

- **Every** visible string, `aria-label`, `title`, placeholder and toast: pt (Brazilian Portuguese) and en, side by
  side. Shared ones (app name, tabs, Save, Cancel) in `core/common.i18n.ts`.
- Enum labels keyed by the enum value (`ageGroup_child`, `rsvp_declined`, `category_venue`), never shown raw.
- Plurals: separate keys (`guestOne` / `guestMany`) or a count-aware helper; never "guest(s)".
- Money, numbers and dates through `Intl` with `I18n.locale()`; money is EUR.
- Short sentences, buttons with a verb. No real names in examples.

## 6. Template and styling

- Control flow only: `@if`, `@for (x of xs(); track x.id)` with `@empty`, `@switch`. Signals read as calls.
- **Tailwind with tokens only:** `bg-canvas`, `bg-surface`, `text-ink`, `text-muted`, `border-line`, `text-accent`,
  `bg-ok-bg text-ok`... and the utilities `card`, `pill-ok`, `pill-warn`, `pill-bad`, `pill-info`, `pill-neutral`.
  Never a hex colour, never `style="..."` (bindings like `[style.width.%]` are fine), no component CSS files.
- Colour only for status: green ok, amber pending/warning, red declined/conflict/overdue. Accent only for the brand,
  the active tab and the main CTA.
- Titles `font-display text-[1.625rem] font-bold tracking-tight lg:text-[1.75rem]`; body `text-[0.9375rem]`; secondary
  `text-xs text-muted`. Sizes in rem (px / 16), never `text-[NNpx]`.
- Long class strings repeated in a loop go in a `protected readonly xClass` on the component (as `shell.ts` does).
- **SVG drawings** (the Affinity canvas, `pages/affinity/affinity-canvas`): colours through `fill-*` / `stroke-*`
  token classes (`fill-surface`, `stroke-ink`), geometry as attributes; a meaning carried by a line style (solid vs
  dashed) also has a legend in words. The `svg` is `role="img"` with an i18n `aria-label`, and an equivalent list
  view does everything the drawing does from the keyboard. The boxes are placed by `affinity-layout.ts` (automatic,
  deterministic, run in a Web Worker through `layout-runner.ts` and a `resource()`), never by hand. Pulling a line uses pointer events (`pointerdown` / `move` / `up` / `cancel`,
  `setPointerCapture`, `touch-action: none` through `touch-none`), a small threshold before a press counts as a
  pull, and writes nothing until the kind is chosen.

## 7. Phone and desktop

- Write phone first: one column inside the shell's `main` (already pads the side and top safe areas, plus `pb-28` for the
  tab bar). Anything fixed to the bottom (a save bar) sits above the tab bar and adds
  `pb-[max(env(safe-area-inset-bottom),0.5rem)]`.
- Desktop with `lg:` (≥ 1024 px, the shell shows the sidebar): lists become wide tables, the detail opens in a side
  panel next to the list (Guests), compare tables show every column.
- Wide tables on phones: horizontal scroll inside the card with the first column sticky, never page-level overflow.
- Check at 390 × 844, 402 × 874 (iPhone 16 Pro) and 1440 × 900, in light and dark.

## 8. Accessibility checklist

- [ ] Every tap target ≥ 44 × 44 px (`min-h-11`, `size-11`), including checkboxes, steppers and row actions.
- [ ] `<button type="button">` for actions, `<a routerLink>` for navigation; never a clickable `div`/`span`.
- [ ] Every input has a `<label for>` (or `aria-label` from i18n); errors linked with `aria-describedby`.
- [ ] One `h1 appPageHeading` per screen; sections `aria-labelledby` their heading; lists are `ul role="list"`;
      tables have `th scope`; the route has an i18n `title` key.
- [ ] Status is a word in a pill, never colour alone. Segmented controls are `radiogroup`/`radio` with
      `aria-checked`; filter tiles and chips are buttons with `aria-pressed`.
- [ ] Visible focus (`focus-visible:` outline in `accent`), logical tab order, no positive `tabindex`.
- [ ] Icons `aria-hidden="true"`; icon-only buttons have an `aria-label`.
- [ ] Live updates that matter (sync state, "Waiting for approval" turning into approved, toasts) in an
      always-present `role="status"` region (already polite: no extra `aria-live`), or the shared `core/announcer.ts`.
- [ ] Contrast ≥ 4.5:1 in both themes; inputs ≥ 16 px (global); `prefers-reduced-motion` respected.

## 9. Tests (`tests/pages/<name>.spec.ts`, Vitest + jsdom)

Pattern from `tests/pages/progress.spec.ts`:

```ts
function render(language: string): HTMLElement {
  useDeviceLanguage(language); // tests/helpers/language.ts
  const fixture = TestBed.createComponent(Guests);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}
```

Cover at least:

- the main texts in **pt and en** (`pt-PT` / `pt-BR` → Portuguese, `en-US` → English);
- the numbers the screen shows, from fixture data with placeholder names (`Guest A`, `Child B`, `Venue A`),
  matching the `festa-rules` worked examples where they apply;
- each user action calls the right state method with the right patch (state service faked with
  `TestBed.overrideProvider` or a provider with signals);
- empty, offline and error states; admin-only parts hidden for `user`.

Reusable components get their own spec in `tests/components/`. Flows across screens (access approval, offline sync,
conflict) are Playwright e2e when that suite exists.

## 10. Done when

- [ ] Route + nav entry, page files, `*.i18n.ts` with pt and en for every string.
- [ ] Data from state services, numbers from `@shared`, writes through the queue.
- [ ] Phone and desktop checked (light and dark); accessibility checklist ticked.
- [ ] Specs added; `npm run lint`, `npm run format:check`, `npm test`, `npm run build` green.
- [ ] `docs/ui.md` updated if the screen differs from its description; no real names anywhere in the diff.
