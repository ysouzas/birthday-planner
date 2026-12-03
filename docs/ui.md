# UI

Design tokens, layout, i18n and what each screen shows. `CLAUDE.md` keeps the non-negotiable rules and points here;
the product rules behind each number are in [`SPEC.md`](SPEC.md) sections 7, 10, 17, 18 and 20. Recipe to build a
screen: the `festa-screen` skill.

Design source: the screen mockups agreed with the owner (phone at 390 px wide, desktop at 1440 × 900). They contain
real names, so they stay out of the repo until an anonymized copy exists (`docs/mockups.html`). Every name below is a
placeholder.

## Principles

- **Mobile first** (iPhone 16 Pro, 402 × 874 pt), then desktop from 1024 px.
- **Colour means status only:** green = confirmed / chosen / paid / synced, amber = pending / warning / offline, red =
  declined / conflict / overdue. Everything else is neutral (ink, muted, lines). The accent (raspberry) is for the
  brand, the active tab and the main call to action, never for a status.
- One main action per screen, with a verb ("Ask for access", "Approve", "Choose", "Import 4 items").
- Short sentences. Explain consequences next to the action ("The simulator saves nothing.", "Nothing is saved until
  you confirm.").
- Numbers are recomputed from the local copy with `api/src/shared/*`; a screen never stores a total.

## Tokens (`src/styles.css`)

Variables on `:root`, redefined under `@media (prefers-color-scheme: dark)`, exposed to Tailwind by `@theme inline`.
Use the utility names, never the hex values, in components.

| Utility colour    | Use                                         | Light     | Dark      |
| ----------------- | ------------------------------------------- | --------- | --------- |
| `canvas`          | page background                             | `#f4f6f8` | `#10151b` |
| `surface`         | cards, bars, panels                         | `#ffffff` | `#192029` |
| `ink`             | main text, active sidebar item              | `#17212b` | `#e7ecf1` |
| `muted`           | secondary text, inactive tabs               | `#5b6773` | `#93a0ad` |
| `line`            | card borders, list dividers, progress track | `#dce2e8` | `#2a3541` |
| `line-strong`     | secondary buttons, chip outlines            | `#c5ced7` | `#3a4856` |
| `line-field`      | fields, checkbox boxes, pending chip        | `#7d8a97` | `#6b7886` |
| `divider`         | quieter dividers inside a card              | `#e8ecf0` | `#232d38` |
| `accent`          | brand, active tab, main CTA                 | `#c2255c` | `#f06595` |
| `on-accent`       | text on `accent`                            | `#ffffff` | `#192029` |
| `ok`              | confirmed, chosen, paid, synced (text)      | `#17794d` | `#5fd39b` |
| `ok-bg`           | background of `ok` pills and banners        | `#dcf2e6` | `#16382a` |
| `ok-fill`         | filled bars and done boxes                  | `#2bb673` | `#3dc98a` |
| `warn`            | pending, warnings, offline (text)           | `#8a5700` | `#f3c262` |
| `warn-bg`         | background of `warn` pills and banners      | `#fceecb` | `#3d2f10` |
| `warn-fill`       | filled bars                                 | `#f0a81e` | `#f2b33d` |
| `bad`             | declined, conflict, overdue, delete (text)  | `#b03030` | `#ff8d8d` |
| `bad-bg`          | background of `bad` pills and banners       | `#fadddd` | `#432122` |
| `bad-fill`        | filled bars                                 | `#e5594f` | `#f26b6b` |
| `info`            | family boxes, neutral highlights (text)     | `#2f4396` | `#9db0f5` |
| `info-bg`         | background of `info` pills and boxes        | `#e5eafb` | `#1e2a4a` |
| `neutral-pill`    | neutral pills ("To do", "Requested")        | `#44505c` | `#b3bec9` |
| `neutral-pill-bg` | background of neutral pills                 | `#e8ecf0` | `#232d38` |

`src/styles.css` is the source of these values; if they ever differ, it wins and this table is fixed. The
`theme-color` metas in `index.html` use `canvas` of each theme.

Fonts: `font-sans` = Inter (variable), `font-display` = Space Grotesk 500/700 for titles and big numbers. Both are
self-hosted through `@fontsource` (offline, CSP `font-src 'self'`).

Type scale used by the mockups, in `rem` so it follows the browser's text size (px at the default 16 px root in
brackets): page title `font-display text-[1.625rem] font-bold tracking-tight` [26 px] (`lg:text-[1.75rem]` [28 px]),
section title `text-[0.9375rem] font-semibold` [15 px], body `text-[0.9375rem]` [15 px], field labels and small text
`text-[0.8125rem]` [13 px], tab labels `text-[0.6875rem]` [11 px], secondary `text-xs text-muted` [12 px], big totals
`font-display` 1.75-2.125rem [28-34 px]. Never an arbitrary `text-[NNpx]`: write `px / 16` in rem.

Wrapping: `h1`, `h2`, `h3` and `th` are balanced globally (`text-wrap: balance` in `styles.css` `@layer base`); the
longer hint and footnote paragraphs add `text-pretty`. Neither goes on pills, chips or banners.

## Building blocks

- **Pills** (`@utility` in `styles.css`): `pill-ok`, `pill-warn`, `pill-bad`, `pill-info`, `pill-neutral`, on top of
  `pill` (rounded-full, `text-xs`, `font-medium`, no wrap). Status words always go in a pill: "Confirmed",
  "Pending", "Not coming", "Chosen", "Received", "Requested", "Below minimum", "Synced", "Offline", "Family A".
  A pill is never the only carrier of meaning: the word is there, not just the colour.
- **Card** (`card`): `rounded-xl border border-line bg-surface px-3.5 py-3`. Lists inside a card use
  `divide-y divide-line`.
- **Segmented control** (Confirm / Pending / Not coming; Assigned seats / Free seating; Drawing / List; Merge /
  Replace): a
  `radiogroup` with one `radio` per option, the selected one filled with its status colour; always
  `components/segmented` (only the chosen option is a tab stop; arrows, Home and End move and choose).
- **Stat tiles** (totals on Guests, Paid / Still to pay on Budgets): label + big number; on Guests each tile
  is a filter button (`aria-pressed`).
- **Chips** (filters: All, Adults, Children, No family): toggle buttons, combined by "any".
- **Stepper** (simulator `− 46 +`): two 44 px buttons around a numeric input with `inputmode="numeric"`; the
  value is announced politely once it has settled for about 500 ms (`core/debounced.ts`), like the Guests search
  count, so typing "46" is read once.
- **Sync bar** (`components/sync-bar`): top of every signed-in screen, see Offline below.
- **Toast** "Deleted · Undo" for 10 s after a delete (`core/toasts.ts`, `components/toast-region`): one region in
  the shell, always in the page (`role="region"`, "Notifications"), above the phone tab bar (safe-area offset) and
  bottom-right from `lg:`. Each toast is a `card` with the message, the action and a 44 px close button. It never
  takes the focus: the shared announcer reads "message. Undo available."; the 10 s stop while the focus or a pointer
  is on it and start again when it leaves. Closing the focused toast moves the focus to the next one, else back to
  where it was. Entry with `starting:` (slide only under `motion-safe:`), exit through `animate.leave`.

## Layout

- **Shell** (`src/app/shell`): `flex min-h-dvh flex-col lg:flex-row`.
- **Phone (< 1024 px):** one column, side padding `max(env(safe-area-inset-left/right), 1rem)` (the insets matter in
  landscape), top padding `max(env(safe-area-inset-top), 1.5rem)`, bottom padding `pb-28` so nothing hides behind the
  bar, and `scroll-padding-bottom` on `html` (bar height plus its inset) so a focused field never stops behind it. A
  fixed **tab bar** at the bottom (`bg-surface/95 backdrop-blur`, top border) with bottom padding
  `max(env(safe-area-inset-bottom), 0.5rem)` to clear the home indicator and side padding
  `max(env(safe-area-inset-left/right), 0.25rem)`. The access screen pads its sides the same way. Five tabs,
  icon (22 px, `currentColor`) + label (`text-[0.6875rem]`, 11 px): **Guests · Budgets · Tasks · Tables · More**. Active tab in
  `accent` and semibold, the rest `muted`. "More" opens Admin, Party settings and Backup. Routes: `/guests`
  (where the app opens), `/budgets`, `/tasks`, `/tables`, `/more`; `/progress` (build progress) is linked from
  More. The active item has `aria-current="page"`.
- **Desktop (≥ 1024 px, `lg:`):** a left **sidebar** (`w-56`, `bg-surface`, right border) with the app name and the
  same sections (Admin instead of More); the active item is `bg-ink text-canvas`. Content `px-7 py-7`. Lists become
  wide tables and the detail opens in a panel beside the list (Guests desktop: table + guest panel).
- `index.html` has `viewport-fit=cover`, `theme-color` per scheme, `color-scheme` (light dark, so the canvas is
  right before the CSS loads) and the Apple web-app metas.

## Touch, focus and accessibility

- Every tap target is at least **44 × 44 px** (`min-h-11`, `size-11`); rows in lists are `min-h-11`.
- Inputs, selects and textareas use at least 16 px (set globally in `styles.css`) so iOS never zooms.
- Real elements: `<button type="button">` for actions, `<a routerLink>` for navigation, `<label for>` for every
  field. Lint enforces `button-has-type`, `label-has-associated-control`, `click-events-have-key-events`,
  `interactive-supports-focus` and no positive `tabindex`.
- Visible focus on everything focusable (`focus-visible:outline-2 focus-visible:outline-accent`). Inside a clipped
  group the outline is inset (`focus-visible:-outline-offset-2`).
- **Screen changes:** after a navigation to another screen (not the first load, not a query-param or fragment-only
  change such as a filter) focus moves to the new screen's heading: every page `h1` (and the budget detail / new
  budget `h2`, which open beside the list that stays mounted) carries `appPageHeading` (`components/page-heading`,
  `tabindex="-1"`, driven by `core/navigation-focus.ts`; the newest heading on screen wins).
- **Focus after delete, close and restore** (`core/list-focus.ts`): after a delete the next row takes the focus,
  else the previous one, else the screen's title (Guests desktop table, Tasks, Affinity list; the drawing itself on
  the Affinity canvas). Closing a side panel or an inline form gives the focus back to the row that opened it ("Add"
  after a new task). Trash: after Restore or Empty the title (`tabindex="-1"`) keeps the focus and the result is read
  by the shared announcer. A button busy with its action stays focusable with `aria-disabled` (also in
  `components/confirm-row`) instead of `disabled`, which would drop the focus to the top of the page.
- **Skip link:** the shell's first focusable element, "Skip to content", hidden until focused (`not-focus:sr-only`),
  moves the focus to `main#content` (`tabindex="-1"`) past the desktop sidebar.
- **Update screen** (`app.html`, a non-dismissable `alertdialog` while a new version installs): the routed screen
  sits in a `display: contents` wrapper that is `inert` meanwhile, and the screen's title (`tabindex="-1"`) takes the
  focus.
- **Document title** per screen, the unique part first: "Guests · 1st birthday". Each route's `title` is a
  `COMMON_TEXT` key (`satisfies TitleKey`); `core/i18n-title.ts` (a `TitleStrategy`) translates it and sets it again
  when the device language changes.
- Horizontal scrollers (Compare, the desktop guest table) are `tabindex="0" role="region"` with a name from i18n,
  the focus ring and the `scroll-hint-x` edge shadow (`styles.css`), the only scroll cue on iOS.
- Every landmark and region named: `nav` with `aria-label`, sections with `aria-labelledby`, progress bars with
  `role="progressbar"`, `aria-value*` and a name (`aria-labelledby` their heading), icons `aria-hidden="true"`.
- Every `<ul>` carries `role="list"`: Tailwind's reset (`list-style: none`) and `display: flex` make Safari drop the
  list semantics otherwise.
- Live regions: an always-present element with `role="status"` alone (it is already polite; no extra `aria-live`).
  Never `empty:hidden` (`display: none` takes it out of the accessibility tree, so its text appears rather than
  changes): while empty it is `empty:sr-only`. A view that replaces the whole screen with its message (Access: request
  declined or expired) reads it through the shared announcer instead. A "Loading…" placeholder that appears inside an `@if` is plain text (no `role="status"`, no `aria-busy`). No
  `aria-label` on a plain `span`: show the number `aria-hidden="true"` and put the words in an `sr-only` span.
- Text contrast at least 4.5:1 in both themes (the tokens are chosen for it); check new token pairs. Field borders,
  checkbox boxes and the dashed pending chip use `border-line-field`: at least 3:1 on `surface` and `canvas` in both
  themes (WCAG 1.4.11).
- Respect `prefers-reduced-motion` for any animation: movement that is decoration is declared only under
  `motion-safe:` (`motion-safe:animate-pulse` on skeletons); rotations of chevrons are cancelled; opacity and colour
  fades (button press) stay; the update spinner keeps turning, slower (`motion-reduce:[animation-duration:8s]`), so the
  screen still looks busy.
- **Forced colours** (Windows High Contrast) drop backgrounds, shadows and rings. A selected, pressed or checked state
  drawn with them also gets `forced-colors:outline-2 forced-colors:-outline-offset-2` (segmented, chips, stat tiles,
  the picked family, the kept conflict version); a filled bar gets `forced-colors:border` on its track
  and `forced-colors:forced-color-adjust-none forced-colors:bg-[color:CanvasText]` on its fills. System colours only,
  never a hex.
- **Field errors** are plain text under the field (no live region), linked by `aria-describedby` only while shown and
  after any hint id; `aria-invalid` is always bound (`false` until refused). A field refused on change or blur is read
  out once, about 500 ms later, by the shared polite announcer (`core/announcer.ts`: one `role="status"` element in
  the root, for the shell and the access screen alike), as "label: message". `role="alert"` is kept for form-level
  and API failures. Required fields carry `<span aria-hidden="true">*</span>` in the label, explained once above the
  form ("Fields marked * are required."). The forms use `novalidate`, so after a refused submit the screen moves
  focus itself, once the errors are rendered: to the first invalid field (Access, Task, Party settings, New guest), or
  on the long budget form to the issues summary (`tabindex="-1"`, named by its title, not an alert since focus reads
  it), where each issue is a button that focuses its field.

## Language and theme

- Language always follows the device (`core/i18n.ts`): any `pt*` → Brazilian Portuguese, anything else → English.
  It also follows a change while the app is open (`languagechange`). There is **no in-app switch**.
- Theme always follows the device (`prefers-color-scheme`), no in-app switch.
- Every visible text, `aria-label`, `title` and placeholder lives in the screen's `*.i18n.ts` table, typed
  `satisfies Messages` with **pt and en side by side**, so a missing translation does not compile. Shared texts
  (app name, navigation, generic states) are in `core/common.i18n.ts`. Placeholders use `{name}`:
  `t('stepsDone', { done, total })`.
- API errors are shown from their `code` (`core/api-error.i18n.ts`), never from the English `error` text.
- Numbers, money and dates with `Intl` and `I18n.locale()` (`pt-BR` or `en-GB`): `€ 3.167,10` / `€3,167.10`. Money
  is always EUR.
- Labels of enums (age group, status, category) come from i18n tables keyed by the enum value, never from the data.

## Screens

Names, numbers and vendors below are placeholders. Quoted texts are the English UI; the Portuguese twin is in the same
`*.i18n.ts` table.

### Access (phone 390 × 844)

App icon "1", app name, one sentence ("To get in, ask for access. Whoever runs the app approves your device."),
fields **Your name** and **Device name** (prefilled from the User-Agent), the main button **Ask for access**, a
discreet link **I am the administrator** (only while bootstrap is open; opens a field for the admin key) and an iPhone
hint: install first (Share › Add to Home Screen), then ask.

### Waiting for approval

Title "Show this code", one sentence ("Read the code out to whoever runs the app..."), the code very large in
`font-display` as `XXXX-XXXX`, a `pill-warn` "Waiting for approval", the person and device ("Guest B · iPhone"),
"The code is valid for 15 minutes" and **Cancel request**. The screen changes by itself on approval; rejected or
expired shows the reason and **Ask again**.

### Guests (phone 390 wide; desktop 1440 × 900)

- Title and **+ Guest** (main action; the sync bar comes from the shell). Stat tiles that filter
  (`components/kpi-tile`): Guests, Adults, Children, Confirmed, Pending, Not coming, the same six on desktop;
  tapping one shows only what it counts, tapping it again shows everyone. The RSVP bar (`ok-fill` / `warn-fill` /
  `bad-fill`) and a note from `headcount`: "3 babies up to 3 years old are free. 13 children pay the kids menu. 2
  crew members are not counted here."
- Search "Search by name, restriction or family" (name, dietary, notes, the family box name, accents ignored), chips
  (`components/filter-chip`) All · Adults · Children · No family, combined with "any". "No family" leaves out
  the hosts' families (they are close to everyone). A link **Affinity** ("Families and lines for the tables") opens
  `/guests/affinity`.
- The list groups a **family** (`families()`: couple + children, and an adult child with her partner and children
  under her parents) in one card: each row links to the guest and has the name, a "Host" pill for a host,
  the family box pill ("Family A"; "No family" in a muted pill), a line such as "Couple with Guest B · 2
  children" (once, on the first adult shown), "Child · only comes with a parent", "Baby · up to 3 years old", "Child ·
  the parents are not coming", "Couple with Guest C · Parents: Guest A" for an adult child, the effective status pill
  (`components/status-pill`) and "waiting to send" while a change waits. The crew is a small section apart
  ("Crew" pill), hidden while a filter is on.
- Desktop: a wide table (Name, Type, RSVP, Family, Household, Phone), crew rows typed "Crew"; the name
  selects the guest into a side panel (300 px) next to the table, which says "Pick someone in the table" until then.
- Guest detail (phone: `/guests/:id`, own screen with a way back; desktop: the side panel): name, effective status,
  segmented RSVP **Confirm / Pending / Not coming** with the parents' note for children, children (adults), table
  (pinned or automatic), then every field editable and saved when you leave it: name, age group, partner, parents (up
  to 2, for anyone but the crew; never the partner or an own child), "Party host" (adults), **Family (affinity)**
  (a select: "No family" and the boxes), phone (a `tel:` link only when it looks like a phone), dietary, notes;
  **Delete guest** asks first. Under the family select: the families it is linked to ("Linked to: Family B
  (friends)…", "Linked to every family" for the hosts' box, "No line to other families yet…") and, when the unit has
  others, "Applies to the whole family: …": the couple, children and an adult child share the box, so choosing it on
  one sets all of them; pairing or adding a parent moves the others into the edited person's box. With no box yet:
  "No family yet: create one in Guests › Affinity.". The host mark is shared by the couple.
- Empty: "No guests yet" with **+ Guest**; before the first copy: "Loading…" with placeholders.

### Affinity

Route `/guests/affinity` (`pages/affinity`), reached from Guests (and from Tables, "Put them in families").
Back link to Guests, title "Affinity", one sentence ("Each box is a family. Link the families that know each other:
the tables bring together who has the most lines."), **+ Family** (creates "Family N" and opens it), segmented
**Drawing | List**, and "N people in no family.".

- **Drawing** (`affinity-canvas`, SVG, `role="img"` with a label that counts boxes and lines and points to the
  list): each box is a `card`-like rect with the name (cut at 22 characters on the canvas only) and its people; the
  hosts' box carries "linked to all" and is **always green** (`fill-ok-bg stroke-ok`; in the list a `bg-ok-bg` card
  with a `pill-ok` mark; the legend says "in green"), and its panel has no delete. **Nobody places a box**: `affinity-layout.ts` arranges them (in a Web Worker, `layout-runner.ts`: tens of ms for 30 families; the drawing keeps the last layout until the new one lands, and lays out in place where no worker can start) in three bands (the hosts' box centred on top; the linked families, settled from a few starting grids and keeping the try whose lines cross the fewest boxes and lines; the families without lines in a grid underneath), lines faint (`stroke-muted`) until a box is picked (its lines `stroke-ink`, the others fade) (linked boxes close,
  none overlapping, deterministic), the drawing keeps the screen width (one canvas unit = one CSS pixel, at least two
  boxes across, a phone scales that down a little) and grows downwards as families are added; a saved `position` is
  ignored. Lines run from the edge of one box to the edge of the other: **thick = Family**, **solid = Friends**, **dashed = Acquaintances**,
  in `stroke-ink`, never by colour alone; a legend in words under it. Tap (or click) a box to open it. Press a box
  and pull (touch or mouse, pointer events, 6 px before it counts as a pull): a dotted line follows the pointer, the
  box under it is outlined, and letting go on another box opens a chooser right there (Family / Friends / Acquaintances, Unlink
  when already linked, Cancel). It takes the focus (the current kind, else the first), Esc closes it from anywhere,
  and the focus then goes back to where it was, else to the drawing (`tabindex="-1"`; the boxes take none). Let go
  anywhere else and nothing happens. Box outlines are `stroke-line-field` (a control boundary, 3:1). The selected box
  has a thick outline; the box a line starts from is filled.
- **List:** one card per box with its units and its lines ("Family B (friends)"), the same panel for editing: the
  keyboard and screen-reader way to do everything the drawing does.
- **Panel** (`group-panel`; phone: under the drawing, desktop: a side panel): name (saved on leave, 1 to 60
  characters, otherwise an error under the field, read out once), the hosts note, **People** (each family unit with **Remove**), **Add
  someone (their family comes along)** (a select of the units in no box), **Lines** (each line with a kind select Family / Friends /
  Acquaintances and **Unlink**), **Link to…** (then "Tap the other family on the drawing, or pick it here." with a
  select; once the other box is picked, "How do Family A and Family B know each other?" with **Family** / **Friends** / **Acquaintances** and
  **Cancel**; disabled when it is linked to every other box), and **Delete family** asked first ("Its people end up
  in no family and its lines go. It stays in the trash for 7 days.").
- Empty: "No family yet." with how to start. Desktop: drawing and panel side by side.

### More › Admin

Route `/more` (`pages/more`); the desktop sidebar calls it "Admin" on an admin device. Header: "More" and a
`pill-info` with the signed-in person and role ("Guest A · Admin"). Admin sections, in this order (state in
`core/admin-state.ts`, online only; the API checks the role on every call):

- **Access requests:** name, device, "2 minutes ago", the code in large type, "Check that the code is the same one
  shown on the person’s device.", **Approve as user** (ok tone), **Decline**, and a secondary **Approve as
  admin** that asks first. Fetched every 5 s while visible (paused when hidden); empty: "No requests right now."; the
  count is announced in a polite live region.
- **Data** (`pages/more/data-tools`): **Import a file** (link to `/more/import`), **Export a backup**
  (`GET /api/export` as `party-backup-YYYY-MM-DD.json`, in two taps: the first fetches it, then a **Save backup**
  row hands it over from its own tap, with focus moved to it; share sheet on a touch device, download elsewhere. iOS
  opens the sheet only with no network call between the tap and `share()`; a cancelled sheet keeps the file) and
  **Guests as CSV** (built on the device by `core/guests-csv.ts`: `;`, UTF-8 BOM, effective RSVP, the family
  box name, cells starting with `= + - @`, tab or CR prefixed with `'`). The result goes to a polite live region.
- **Devices:** name · device, role · "seen just now / yesterday", `pill-ok` "This device"; **Make admin / user**
  and **Revoke**, each asked first. `last-admin` refusals shown translated; revoking this device signs it out.
- **Activity:** behind **Show activity**, the last 50 lines (action, who, when, `pill-ok` Done / `pill-bad`
  Refused · status).
- **Party** (every device): **Trash** with its count (`GET /api/trash` when More opens) and, for admins,
  **Party settings**.

Everyone sees **App** (an "App progress" link to `/progress`) and **This device**: **Check for updates**
(`AppUpdate.check()`, the result in a live region), **Refresh data** and **Sign out of this device** (asked first).
**Refresh data** (`pages/more/refresh-data` over `core/data-refresh.ts`, SPEC section 8): hint "Drops this device’s
copy and downloads everything again. Your access stays the same."; asked first (ok tone: nothing changes on the
server). While it runs the button reads "Refreshing…" and a polite live region says "Sending this device’s changes…",
then "Downloading all the data…"; it ends with "Done: the data was downloaded again." (`ok`) or, in `warn`, "2 changes
have not been sent yet, so nothing was dropped…", no internet, or a failed download (nothing dropped in each case).
Offline the button is disabled and its hint says why ("No internet: data is only refreshed online, and nothing is
dropped while offline."). Confirmations are an inline row (`components/confirm-row`) under the action:
it takes focus, Escape cancels, focus goes back to the button. Desktop: the page is `max-w-2xl`.

### Offline and conflict

- Sync bar in `warn`: "Offline". A card "No connection. You can keep editing. Changes stay saved on this device and
  go up when the internet is back.", "3 changes waiting", "Last synced 12 min ago".
- **Queue:** each pending change ("Guest A · Confirmed · waiting to send").
- **Conflict card** after reconnecting, one per field: "Guest D · dietary needs", "Someone else changed the same field
  while you were offline.", **Your version** vs **Version by Guest A**, buttons **Keep mine**
  / **Use the other version**. Footnote: different fields merge by themselves.

### Budgets

- Title + **+ New**. A total card: "Expected party total € 2,943 to € 3,865", the explanation ("Chosen cake +
  venue between ... Ceiling: € 5,500."), tiles **Paid** and **Still to pay**.
- One group per category ("Venue and catering", "Cake and sweets", "Photography"): a status pill (Not chosen / Chosen),
  "3 options · from € 2,763 to € 3,685 with 46 adults", then each option (vendor · title, status line such as
  "Received · minimum 50 adults", total, warning pill "Below minimum", **Choose**), and **Compare the 3**. An empty
  category says "No budgets yet. Add the first one to compare."

### Budget detail

Vendor, title · category, status pill and warning pills. Then, top to bottom:

1. **Simulate guests:** stepper for adults with "13 children pay · 3 babies free" and "The simulator saves
   nothing."
2. **Calculation**, line by line: "46 adults × € 62.00", "13 children × € 18.00", staff, "Included extras", "VAT 15%",
   **Total**, and a note on the tier in use.
3. **Tiers by adults** (editable): "Up to 49 adults", "50 to 79 adults", "80 or more"; minimum and kids menu note.
4. **Payments:** "Deposit on award · € 575 · pending", "Balance · whatever is left", mark as paid.
5. **Includes / Does not include** lists, **Contact** (from the budget, placeholders in fixtures), notes.
6. **Choose this option** (main) and **Discard**.

### Compare

Title "Compare options", category · number of options, the stepper ("Number of adults (13 children pay, 3 babies
free, 2 staff)", "Saves nothing."), then a table with one column per option (up to 4, horizontally scrollable on
phones with the first column sticky): Total (lowest highlighted in `ok`), Per adult, Child, Minimum, Duration, Extra
hour, Deposit, Staff, Menu, Includes, Leaves out, Status. Under it: which options are below the minimum, **Choose the
cheapest**, **Discard**, and a note on which values are examples.

### Tasks

Title + **+ Task** (opens the inline form), progress "2 of 9 done · 7 left" with an `ok-fill` bar, then the
sections of SPEC 7.3 that have items: **Overdue** (`pill-bad` "3 days ago"), **This week** (`pill-warn` "in 5
days"), **Later** (neutral "in 44 days"), **No due date** (neutral "no date") and **Done** collapsed, muted and
struck through. Relative days come from `Intl.RelativeTimeFormat` ("yesterday", "tomorrow"). Each row: a 44 px
checkbox that patches `done`, the title (tap: inline edit with title, due date, notes, linked budget category and
**Delete task**, asked first), the assignee and the due pill. An empty list offers **Add suggestions** (spec 7.3, due
dates from the party date) once the device has synced. The five sections follow SPEC 7.3 (open question there).

### Tables

Title + `pill-info` **Automatic**. A warning card while the capacity is not confirmed with the venue, with
**Confirmed** (admins only). The layout and the seats per table are event settings: a user device sees them disabled,
with "Only an administrator changes the layout and the seats.". Segmented **How people sit at the venue: Assigned seats | Free seating** (free seating shows only people and
chairs) and one sentence ("People are
seated on their own and move when someone confirms or drops out. Tap a person only to pin them."). Summary
"38 seated · 21 without a table", "Estimate: 7 tables of 10 for 59 people". Then the blocks: **Hosts** (Hosts table), **Families** (always shown, with
**Create a table**, no level to pick), **No family** (tables where nobody is in a box) and **Staff** (Staff table).
Each table shows its occupancy ("9 of 10", over capacity in `bad` with "One person over capacity."), the families
people **in one box per family** (a bordered box with the family name on top and its people inside, in seat order; the people in no family last, in a "No family" box; a table where nobody is in a family, like the crew's, stays a plain list) (infants marked "baby", pinned ones "pinned", "no link" for
someone with no box or line in common with anyone else at the table, plus a `warn` line "Guest G: no family or
line in common with anyone else at this table."). A **No family** card lists the people in no box ("People in no
family fill the seats left over.") with a link **Put them in families** to Affinity. Footnote: each family sits together,
near the families linked to it; the crew without a box sits together at the staff table.
The view is `autoSeat` in a `computed` (`pages/tables/seating-view.ts` only groups and names it). Pins: tap a person's
chip, choose a table and **Pin** (`tableId` + `tableLocked: true`; a table the algorithm opened is stored first), or
**Unpin** (both fields cleared). Pending people are dashed chips; a table is `ok` when it fits, `warn` while someone
has to confirm, `bad` over capacity. Desktop: tables in a 2-3 column grid.

### Import a file

Route `/more/import` (admin; `core/import-state.ts`). "Only you, as an admin, can import". **Choose a .json
file** (refused unread over 2 MB, the API's body limit) or paste the text. The device checks the file first with the
shared `validateImport` and lists the issues by path, translated ("The file has problems: nothing was imported"); only
a clean file goes to the API as a dry run. **What comes in**: tiles New / Updated / Unchanged (and To the
trash with replace), what the file holds (guests, staff, budgets, tasks, tables), the event change, and a
warning card for what was fixed on the way in. Segmented **Merge with what exists | Replace everything** ("Merge
updates by id and keeps the rest. Replace sends what exists to the trash for 7 days."; changing the mode asks
the dry run again), the main button **Import 4 items** (created + updated; replace asks first), then "Imported: 4
items. Syncing…" and a sync. A 400 `import-invalid` shows the API's issues; a 429 shows the translated rate
limit with **Try again**. "Nothing is saved until you confirm. The app keeps no PDFs or original .md files, only the
JSON data." The file content lives in memory only: never logged or stored.

### Trash

Route `/more/trash` (every device; `core/trash-state.ts`). What was deleted in the last 7 days, newest first: label,
kind pill, "Deleted by Guest A · 2 hours ago", "goes in 3 days" and **Restore** (then a sync; an entry already
gone shows `trash-not-found` and the list reloads). Admins also get **Empty the trash**, asked first.

### Party settings

Route `/more/settings` (admins only; the API refuses any event change from a user device with `event-admin-only`):
**The party** (name, date, venue note), **Budget** (ceiling `plannedBudget`, empty = none), **Headcount** (segmented
headcount basis) and **Tables** (segmented layout "Assigned seats | Free seating"; for assigned seats also seats per table, seats confirmed, the
maximum tables and how people with no line to anyone are placed: "Families with no line to anyone"). Checked with the shared
`EVENT_FIELD_READERS` before anything is queued; only changed fields are patched, a cleared optional field as null.
The old affinity levels and their labels are not edited or shown (affinity is by families). No theme or language
switch.
**Refresh data** is not here: it lives in More › This device, for every device.
