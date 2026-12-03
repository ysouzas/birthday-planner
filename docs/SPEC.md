# Birthday Planner (1st birthday party) — specification v1

Product source of truth. Adapted from the original specification to the real architecture decided with the project
owner (section 3) and **anonymised**: the repository is public, so no real name (child, guests, couples, vendors),
phone, e-mail or address appears here. Examples use `Guest A`, `Venue A`, `party-1`.

Work and code rules: `CLAUDE.md`. UI: `docs/ui.md`. Local run and deploy: `docs/local-and-deploy.md`. Open points are
marked **[Open]** and listed in section 16: ask before implementing the part they affect.

---

## 1. Goal

PWA for the couple to organise their son's 1st birthday, used on an **iPhone** (reference: iPhone 16 Pro) and on a
**desktop**, with data in the cloud, synced between the devices and also working offline.

Parts of v1:

1. **Guests**: list with RSVP, adults / children / babies / staff, couples, children linked to their parents, affinity
   by families (boxes joined by family, friends or acquaintances lines, section 17).
2. **Budgets**: several vendors and several options per category, price per person with tiers by number of adults,
   simulator, payments, side-by-side comparison, one chosen option per category, party total.
3. **Tasks**: checklist with due date and assignee.
4. **Tables**: automatic seating of the guests per table (section 20).
5. **Admin**: approve devices, roles, revoke, activity log, trash, import/export data.

Out of scope for v1: the day's schedule, invitations and RSVP done by the guests themselves, several events in the UI
(the model already has `eventId`), push notifications, PDF attachments (section 12).

---

## 2. Reference projects

| Area                                                                       | Reference            |
| -------------------------------------------------------------------------- | -------------------- |
| Structure (Angular at the root, `api/` managed by the SWA, Table Storage)  | scale-tracker        |
| `handle` / `fail(status, code)`, `lib/tables.ts`, test fakes, Azurite      | scale-tracker        |
| `API_ERRORS` by code + translation in the app (`api-error.i18n.ts`)        | both                 |
| Per-device auth: opaque random token + SHA-256, `preInvocation` guard      | price-tracker        |
| `admin` / `user` roles, `ADMIN_ONLY`, `LOGGED`, activity log               | price-tracker        |
| Offline queue with client UUID, upsert by id, a 401 never clears the queue | price-tracker        |
| Trash with undo (7 days), in-memory rate limit                             | price-tracker        |
| Runtime i18n without a library, `*.i18n.ts` tables                         | both                 |
| Theme tokens, Tailwind v4 via PostCSS, status pills                        | mockups (section 18) |

Differences from the original specification: no Cosmos DB, no separate Function App, no CORS, no
`environment.prod.ts` with the API URL (the API lives on the same origin, at `/api`), no `Authorization: Bearer`.

---

## 3. Stack and Azure resources

- **App:** standalone Angular 22 (signals, control flow, `@Service()`), Tailwind CSS v4, `@angular/service-worker`,
  IndexedDB. At the **root** of the repository (not in `frontend/`).
- **API:** Azure Functions v4, TypeScript ESM, in `api/`, **managed API of the Static Web App** (no separate Function
  App). HTTP triggers only (the Free plan has no timers). Runtime `node:22` on Azure; Node 26 locally and in CI
  (`.nvmrc`).
- **Database:** **Azure Table Storage** (StorageV2 account, LRS, TLS 1.2, no public blob access).
- **Hosting:** **one** Azure Static Web App **Free** in `westeurope`.

Resources (production, single):

| Resource        | Name                   |
| --------------- | ---------------------- |
| Resource group  | `rg-birthday-planner`  |
| Storage account | `stbirthdayplanner`    |
| Static Web App  | `swa-birthday-planner` |

Site: <https://blue-cliff-007a9d703.3.azurestaticapps.net>.

### Cost rules (non-negotiable)

1. Free plan only: Static Web Apps Free + Table Storage LRS (cents per month with a few MB).
2. **No new Azure resource** (Function App, Cosmos, Key Vault, Blob, custom domain, Application Insights...) without
   asking first and without a cost justification.
3. Every query stays inside one partition (`PartitionKey eq 'party-1'`). Prefer point reads by RowKey. Never scan the
   whole table.

### Tables

| Table                                                         | PartitionKey                 | RowKey                          | Content                                       |
| ------------------------------------------------------------- | ---------------------------- | ------------------------------- | --------------------------------------------- |
| `Guests`, `Budgets`, `Tasks`, `PartyTables`, `AffinityGroups` | `EVENT_ID` (`party-1`)       | doc id                          | `doc` (JSON), `updatedAt`, `deletedAt?`       |
| `Meta`                                                        | `EVENT_ID`                   | `event` / `trash:<uuid>`        | event document; trash copies with `expiresAt` |
| `Auth`                                                        | `device` / `request` / `log` | token hash / secret hash / uuid | devices, access requests, activity log        |

- The whole doc lives in one `doc` column (JSON): the `Budget` arrays do not fit in flat columns. 64 KB limit per
  property: anything bigger answers 413. `updatedAt` is also a column, for the sync filter.
- Optional columns written by the API, never exposed in the doc: `fieldUpdatedAt` (JSON
  `{ field: { at, by, deviceId } }`, for the per-field merge) and `appliedOps` (the last 50 `opId`, for the replay). A
  row without them (such as those imported straight into the table) is read as is: every field counts as changed at
  the doc's `updatedAt`.
- The tables are created by the API on first use (`lib/tables.ts`).
- **Table Storage has no TTL: lazy cleanup.** Reads of the trash, the requests and the log delete, in the same call,
  the rows past `expiresAt` (trash 7 days, requests 15 min, log 180 days).

---

## 4. Folder structure

```
api/src/shared/     # DOMAIN, compiled by the API and by the app (@shared/*): models.ts, auth.ts, errors.ts,
                    #   guests.ts (effectiveRsvp, headcount), budgets.ts (adultPriceFor, computeBudget, partyTotals),
                    #   tables.ts (autoSeat), tasks.ts (sections), import.ts (file validation). Pure, no I/O.
api/src/app/        # USE CASES: one function per action; takes ports (interfaces), no HTTP or SDK.
api/src/lib/        # ADAPTERS: tables.ts (the only access to Table Storage), auth.ts, http.ts, rate-limit.ts,
                    #   activity.ts, clock.ts.
api/src/functions/  # DELIVERY: thin app.http handlers + guard.ts (one preInvocation hook).
api/tests/          # API specs: shared/, app/, lib/, functions/, support/ (fake-tables, fake-functions, fixtures).
src/app/core/       # i18n, api-client, api-error, local-db, store, *-state, mutation-queue, sync, identity, network,
                    #   undo, csv.
src/app/components/ # sync-bar, pills, segmented control, simulator, reusable cards.
src/app/pages/      # access, guests, guest-detail, budgets, budget-detail, budget-compare, tasks, tables, admin,
                    #   import, settings.
src/app/shell/      # tab bar (phone) and sidebar (desktop).
tests/              # app specs (Vitest + jsdom).
public/             # staticwebapp.config.json, manifest, icons.
docs/               # SPEC.md (this file), ui.md, local-and-deploy.md.
```

Dependencies point inward: `shared` ← `app` ← `lib` / `functions`; in the app, pages → components / core →
`@shared`.

---

## 5. Data model

Source: **`api/src/shared/models.ts`** (DTOs and enums) and `api/src/shared/auth.ts` (access). Code, fields and enums
in English; the UI shows the labels in the device language. Changing a shape requires asking first (see `CLAUDE.md`).

Summary:

- Base types: `Id` (client UUID; imported ids may be any string of 1 to 64 `[A-Za-z0-9_-]`, `DOC_ID_PATTERN`),
  `IsoDate` (`yyyy-MM-dd`), `IsoDateTime` (ISO 8601, server clock), `Money` (EUR, 2 decimals).
- `BaseDoc`: `id`, `eventId` (`party-1`), `updatedAt` and `updatedBy` (always from the server, from the token),
  `deletedAt?` (soft delete, so the sync propagates it).
- `EventDoc`: `name`, `date?`, `venueNote?`, `headcountBasis` (`confirmedAndPending` | `confirmedOnly`),
  `plannedBudget?` (ceiling), `affinityLabels` (labels of the old levels; stored and exported, but **not used**:
  section 17), `tableLayout` (`separate` = assigned seats | `rows` = free seating), `wildcardMode` (`fill-then-group` |
  `group-only` | `fill-only`), `defaultTableCapacity`, `tableCapacityConfirmed`, `maxTables?`. (`infantTakesSeat` is
  gone: old files that have it still import, the field is ignored.)
- `Guest`: `order`, `name`, `ageGroup` (`adult` | `child` | `infant` | `staff`), `rsvp` (`pending` | `confirmed` |
  `declined`), `partnerId?` (symmetric), `parentIds?` (anyone except `staff`, up to 2 adults), `affinityLevels`
  (`number[]`, old levels: read, stored and exported, **not used**), `groupId?` (the affinity family, section 17; staff
  may have one too), `host?` (party host, section 17), `needsSeat?` (baby only: has their own chair, over 6 months),
  `tableId?` + `tableLocked?` (only when pinned by hand), `phone?`, `dietary?`, `notes?`.
  - Age groups: `infant` = up to 3 years (free), `child` = 4 to 12 (kids menu), `adult` = 13+, `staff` = vendor staff
    (photographers etc.): **not a guest**, does not count towards minimums, tiers or guest counts; has its own price
    per budget (`staffPrice`). At the tables, the staff sit **together**, at the "Staff table" (section 20).
- `Budget`: `category` (`venue`, `catering`, `cake`, `decor`, `photo`, `entertainment`, `invitations`, `favors`,
  `other`), `vendor`, `title`, `status` (`requested` | `received` | `chosen` | `discarded`), `pricingMode`
  (`perPerson` | `fixed`), `priceTiers` (`{ fromAdults, adultPrice }`, sorted, at least 1 in `perPerson`),
  `childPrice`, `staffPrice` (`null` = to be confirmed), `infantFree`, `minAdults`, `fixedAmount`, `fixedItems`
  (`{ id, description, amount, optional, included }`), `vatPercent`, `pricesIncludeVat`, `payments`
  (`{ id, description, amount (null = whatever is left), dueDate, paidAt, isDeposit }`), `contact` (`name`, `phone`,
  `email`, `website`, `address`), `includes`, `excludes`, `notes`, `validUntil?`.
- `Task`: `title`, `dueDate`, `assignee` (name of a person with an approved device), `done`, `doneAt?`,
  `budgetCategory?`, `notes?`, `order`.
- `PartyTable`: `name` ("Table 1"), `capacity` (seats), `affinityLevel?` (old level: read, not used), `forHosts?`,
  `forStaff?`, `order`.
- `AffinityGroup` (the affinity "family", one box in the drawing, section 17): `name` (up to 60), `order`,
  `position?` (old: read and stored, not used; the drawing lays itself out), `links` (`{ groupId, kind }`, `kind` =
  `family` | `friends` | `acquaintances`; **symmetric**: the other family shows the same link with the same kind; at
  most one per pair).
- `DocKind` (`guest` | `budget` | `task` | `table` | `group`): names used by the sync and the queue.

---

## 6. Access: the device asks, the admin approves

No password and no external account. Each device has its own token. The price-tracker model with **reversed
pairing**. Constants and DTOs in `api/src/shared/auth.ts`.

### Token

- **Opaque, not JWT:** 32 random bytes in base64url. The server stores only `sha256(token)` (`Auth`, partition
  `device`). Revoking works at once, there is nothing to forge and no signing key to leak.
- Sent in the **`x-device-token`** header (the Static Web App reserves `Authorization` for its own authentication).
  At most 200 characters.
- Point read by the hash, with a 60 s cache per instance (up to 200 entries); `lastSeenAt` written at most once an
  hour (best effort).
- **Does not expire.** Valid until revoked; revoking deletes the device row and the token stops within 1 min (cache).
- The caller (name, `deviceId`, role) comes from the token row, never from a header or the body. 401 responses carry
  `WWW-Authenticate: DeviceToken`.

### Flow

1. **Request** (device without a token): the access screen asks for _Your name_ and _Device name_ (suggested from
   the User-Agent, e.g. "iPhone").
   - The app generates a `requestSecret` (32 random bytes) and stores it in IndexedDB.
   - `POST /api/auth/requests { name, deviceLabel, requestSecretHash }` → the server creates the `request` /
     `<hash>` row with an **8-character code** from the alphabet without look-alike characters
     (`ACCESS_CODE_ALPHABET`), shown as `XXXX-XXXX`, status `pending`, **expires in 15 min**.
   - Response: `{ requestId, code, expiresAt }`.
2. **Waiting**: the device shows the code in large type and polls `POST /api/auth/requests/status { requestSecret }`
   every 3 s (backoff up to 15 s; pauses while the tab is hidden, resumes on focus).
3. **Approval**: in Admin, the admin sees the pending requests (name, device, code, how long ago, approximate IP),
   **checks that the code matches** the one the person shows, picks the role (`user` by default) and approves or
   rejects.
4. **Token delivery**: on the next status poll of an approved request, the server creates the device row and returns
   `{ token, name, deviceId, label, role }` **only once**; the request becomes `consumed`. The app stores the identity
   in IndexedDB and signs in.
5. **Rejected / expired / consumed**: the screen shows the reason and offers _Ask again_. Never a token.

The request stores only the hash of the `requestSecret`: the code alone does not hand out the token (someone who only
saw the code on the screen cannot get it).

### First device (bootstrap)

- `AUTH_ADMIN_KEY`: Static Web App app setting, ≥ 32 characters, **never in the repository**. The owner keeps it in
  the password manager. Constant-time comparison (`timingSafeEqual` over SHA-256); disabled if the setting is missing
  or too short.
- **Through the app:** on the "Ask for access" screen, a discreet "I am the administrator" link (shown only if
  `GET /api/auth/bootstrap` answers `{ open: true }`). The app calls `POST /api/auth/bootstrap`
  `{ name, deviceLabel, adminKey }` and gets the device already as `admin`, with no code and no wait.
  - Works only while **no active admin exists**; after that it answers 403 `bootstrap-closed` and the link goes away.
  - Strict rate limit (5 attempts/hour per IP) and an entry in the activity log.
- **The couple's other devices:** ask for access as usual and are approved as `admin` by an already approved device.
- **Recovery** (all admin devices lost): `POST /api/auth/requests/{requestId}/approve` with the `x-admin-key` header
  and `{ "role": "admin" }`, which always works. PowerShell command in `docs/local-and-deploy.md`.

### Rules

- **Deny-by-default guard** (`functions/guard.ts`, one `app.hook.preInvocation`): every function name is in exactly
  one set. A spec fails if a registered function is not classified.
  - `PUBLIC` (no token): `createAccessRequest`, `accessRequestStatus`, `bootstrapState`, `bootstrapAdmin`.
  - `ADMIN_ONLY` (403 `admin-only` for `user`): list/approve/reject requests, list/change/revoke devices, activity
    log, import, export, list/empty trash. `approveAccessRequest` also accepts `x-admin-key` (recovery).
  - Everything else requires a valid token.
  - **Party settings by the admin only, on the server:** in `POST mutations`, every op with `target: 'event'` (`put`,
    `patch` or `delete`) from a `user` device answers `refused` with `event-admin-only`, without reading or writing the
    event; the other ops of the same call go on as usual. The role comes from the token row, never from the body.
    Hiding Party settings and the layout/seat controls in Tables in the app is only a convenience.
  - `LOGGED` (activity log): create/approve/reject request, bootstrap, revoke device, change role, import, export,
    every DELETE, restore/empty trash and every 401/403 refusal on these routes.
- Keep at least one admin device (`last-admin`).
- Rate limits (in memory, per instance; 429 `rate-limited` + `Retry-After`): 5 requests per IP every 15 min and 20 in
  total per hour; status at most 1 call/s per request; bootstrap 5/hour per IP; import 5/hour.
- Audit (`updatedBy`, `updatedAt`) always comes from the token, on the server. Never trust a name or date from the
  client.
- Error bodies never echo the input or stack traces.

---

## 7. Business rules

All rules are **pure functions in `api/src/shared/`**, used by the app and the API. Numeric examples and test cases:
`festa-rules` skill.

### 7.1 Guests (`shared/guests.ts`)

- **Couple:** `partnerId` always symmetric. Forming a couple undoes the previous couple of either of the two.
  Deleting a person clears every `partnerId` / `parentIds` pointing to them.
- **Children:** any guest except staff may have up to 2 `parentIds`, each another active `adult` who is not their
  partner and does not have this person as a parent (no two-way cycle). An adult shows their children. An **adult
  child** (e.g. the adult daughter of a couple on the list) answers for themselves, but stays in the parents' affinity
  family and sits with them (sections 17 and 20).
- **Allowed combinations:** the couple comes with all the children, only some, no children, only one of the parents
  (with or without children). Each child has their own answer.
- **Effective RSVP** (`effectiveRsvp`), used in every count, never the raw `rsvp`:
  - adult (even with linked parents), staff or child without linked parents → their own `rsvp`;
  - child with **all** parents `declined` → `declined` (locked; the UI shows "the parents are not coming");
  - child `confirmed` with **no** parent `confirmed` → `pending` (the UI shows "counts once a parent confirms");
  - otherwise → their own `rsvp`.
- **Count** (`headcount(guests, basis)`): `adults`, `payingChildren` (child), `infants` and `staff` (separate), by
  effective status. `confirmedAndPending` adds confirmed + pending; `confirmedOnly` only confirmed. Declined never
  count.
- Search by name, restriction, note and family name. Filters by age group, effective status and "No family". The
  numbers at the top work as filters.
- Guests CSV (`;` separator, BOM, for Excel in Portuguese).

### 7.2 Budgets (`shared/budgets.ts`)

- A **category** has several options. Only **one** is `chosen` per category: choosing demotes the previous one to
  `received`. `discarded` leaves the comparisons and the ranges, but stays stored.
- **Price per person** (`computeBudget(budget, headcount)`):
  - `adultPriceFor(tiers, adults)` = price of the **highest tier** with `fromAdults <= adults`; below the first tier
    it uses the first and flags `belowTiers`.
  - `adultsTotal = adults × adultPrice`; `childrenTotal = payingChildren × childPrice` (+ `infants × childPrice`
    when `infantFree` is false).
  - `staffTotal = staff × (staffPrice ?? 0)`; a null `staffPrice` with staff → "staff price to be confirmed" warning.
    Staff do not count towards `minAdults` or the choice of tier.
  - `itemsTotal` = sum of the `fixedItems` with `included`.
  - `subtotal = adultsTotal + childrenTotal + staffTotal + itemsTotal` (`fixed` mode: `fixedAmount + itemsTotal`).
  - `vat = pricesIncludeVat ? 0 : subtotal × vatPercent / 100`; `total = subtotal + vat`. Round only at the end, 2
    decimals.
  - Warnings: `belowMinimum` (`adults < minAdults`: "below the minimum of N adults; the price per person may go up"),
    `belowTiers`, `staffPriceUnknown`, `expired` (past `validUntil`).
- **Example (fictitious):** `Venue A · Option I`, tier `[{ fromAdults: 50, adultPrice: 54 }]`, child 18, staff 18,
  baby free, 15 % VAT not included, minimum 50. With 46 adults, 13 paying children, 3 babies and 2 staff:
  `2484 + 234 + 36 = 2754`, VAT `413.10`, **total 3167.10**, warnings `belowMinimum` and `belowTiers`.
- **Simulator:** the detail and the comparison accept another number of adults (and children); default = current
  count. **Never saves anything.**
- **Payments:** `amount = null` = "whatever is left" = `total − sum of the other payments`. `paid` = sum of the paid
  ones; `remaining = total − paid`. Next due date = earliest unpaid `dueDate`.
- **Party total** (`partyTotals`): per category, the total of the `chosen` option; a category with no choice counts as
  a **range** (lowest..highest among the non-discarded options). Show `chosenTotal`, `range`, `paid`, `remaining` and
  the difference to the event's `plannedBudget`.
- **Comparison:** up to 4 options of the same category side by side: total, price per adult at the current tier,
  child, extras, deposit, staff, includes / excludes, status, warnings. Highlight the lowest total. Actions: choose,
  discard.

### 7.3 Tasks (`shared/tasks.ts`)

- Sortable list, with due date, assignee (name of a person with an approved device), done/not done and an optional
  link to a budget category.
- Sections: Overdue (due date passed, not done), This week, Later, No due date, Done (collapsed). **[Open]** the
  mockup shows only Overdue / Upcoming / Done.
- Starter suggestions ("Add suggestions" button, only with an empty list): book the venue, pay the deposit, confirm
  the headcount (deadline in the venue contract), order the cake, send invitations, chase RSVPs, arrange the tables,
  pay the balance (before the event, as the contract says).

### 7.4 Tables

- Seating is **always automatic** (section 20). Tables with a name and capacity (the event default,
  `defaultTableCapacity`, to be confirmed with the venue; `tableCapacityConfirmed: false` shows a warning).
- A guest only stores `tableId` + `tableLocked: true` when **pinned** by hand; the rest is computed on the client.
- Occupancy counts people by effective status according to the count basis. **A baby over 6 months has their own
  chair**: marked `needsSeat` on the guest ("Needs a seat"), takes a seat; without the mark, does not. Children,
  adults and staff always take a seat. The staff sit together at the "Staff table" (`PartyTable.forStaff`).
- Screen: layout selector (Assigned seats | Free seating; free seating shows only people and chairs, no tables, no
  seats per table and no capacity warning), "Automatic" indicator, tables with occupancy (`9 of 10`) and the families
  seated at each, "no link" warning (section 17), capacity warning, "Without a table" list, pin / unpin actions.
  Layout, seats per table and "Confirmed" change the event: only the admin changes them (for `user` they show read
  only; the API refuses with `event-admin-only`). Creating a table and pin / unpin remain open to everyone.

### 7.5 Trash and undo

- Deleting a guest, budget, task, table or affinity family: soft delete (`deletedAt`) + a `trash:<uuid>` copy in
  `Meta` with `expiresAt` = now + 7 days (lazy cleanup). "Deleted · Undo" notice for 10 s (`core/undo.ts`): a delete
  still waiting in the device queue (never sent) is withdrawn from it; one the server applied is restored with the
  `undoId` of its answer (online); one sent but not answered yet is waited for up to 5 s. When none fits (sent and the
  answer lost, or offline), the notice says to restore it from the Trash instead. Any device can see the
  trash and restore; only the admin empties it. Restoring brings back couple and children only if the link is still
  valid; emptying keeps the tombstones younger than 7 days (the devices still need to sync the deletion).
- Deleting a family removes its links from the other families in the same write; whoever was in it ends up with no
  family (the `groupId` still points to the deleted box, which counts as none). Restoring draws the links again (only
  with the families that still exist) and the people go back to it.

---

## 8. Offline and sync

App-side details: `festa-sync` skill; API-side: `festa-api` skill.

- **Local copy:** the app keeps a full copy of the event (event, guests, budgets, tasks, tables, groups) in IndexedDB.
  It always opens from the copy and refreshes in the background; no spinner when there is already a copy.
- **Incremental read:** `GET /api/sync?since=<cursor>` returns every doc of the event with `updatedAt` greater than the
  cursor (per table, inside the partition, including deleted docs — `deletedAt`) and the new cursor (highest
  `updatedAt` returned, server clock). Called on open, on returning to the app, when the internet comes back and every
  30 s while the app is visible (that timer-driven pull goes at fetch priority `low`; the others keep the default).
- **Mutation queue** (`core/mutation-queue.ts`): each operation `{ opId (UUID), kind, docId, patch, baseUpdatedAt, at }`
  goes into the queue **before** the API call; the screen already shows the result (optimistic). Replay in order, in
  a single queue, through `POST /api/mutations` (up to 200 ops), on open, on `online`, on focus, after each change
  (500 ms) and with backoff (2 s doubling up to 60 s). Upsert by id: resending never duplicates; an `opId` already
  applied is ignored.
- **Concurrency (server):** every write is a read-modify-write with an ETag (`If-Match`) and up to 3 attempts. The
  client sends only the **changed fields** (`patch`) and the `baseUpdatedAt` it had.
  - **Other fields** changed since `baseUpdatedAt`: the server merges them (per-field merge) and answers 200.
  - The **same field** changed on both sides with a different value: 409 `conflict` with the server value. The app
    shows the conflict ("Your version: Confirmed · Version by Guest B: Not going") with _Keep mine_ / _Use the other
    version_.
  - Multi-doc writes (couple, link between families, choosing a budget, import) use one ETag per doc; a couple or a
    link is written on both sides or on neither.
  - A link between families changes through a special patch field, `link: { groupId, kind | null }`, in an op of the
    edited family only; the server writes both. The app shows both ends at once (`core/group-links.ts`), and the queue
    never merges an op with `link` into another.
- **Indicator** at the top: Synced / Saving / Offline · N changes / N conflicts / last sync.
- A 401 stops the sending without clearing the queue; since the token is gone, the device signs out, and signing out
  clears that person's copy, queue and conflicts (shared device).
- **Refresh data** (More › This device, any approved device; `core/data-refresh.ts` over `Sync.reload`): deletes the
  local copy of the event and downloads everything again (`GET /api/sync` without a cursor, `full: true`). Asks for
  confirmation. Keeps the token and the identity (no new approval), the queue and the conflicts. It sends the queue
  first; if a change is still waiting (offline or failure), it **deletes nothing** and says how many are left. Offline
  the button is disabled with the reason; it never deletes offline. The old copy only goes in the same transaction in
  which the new one comes in, so a failed download leaves the copy as it was. Shows the progress (sending /
  downloading) and the result; the screens read the `Store` and show the new data right away.
- iPhone: the installed PWA has storage separate from Safari. The access screen guides the user to install first
  (Share → Add to Home Screen) and only then ask for access.

---

## 9. API (`/api`)

Same origin as the app (managed API of the Static Web App), no CORS. Token in the `x-device-token` header.

| Method and route                           | Who                                | Description                                                                 |
| ------------------------------------------ | ---------------------------------- | --------------------------------------------------------------------------- |
| `POST auth/requests`                       | public                             | Creates an access request, returns the code                                 |
| `POST auth/requests/status`                | public (with `requestSecret`)      | Status; hands out the token once when approved                              |
| `GET auth/bootstrap`                       | public                             | `{ open }`: whether the "I am the administrator" link shows                 |
| `POST auth/bootstrap`                      | public (with `adminKey`), no admin | Creates the first device already as admin and returns the token             |
| `GET auth/requests`                        | admin                              | Pending requests                                                            |
| `POST auth/requests/{id}/approve`          | admin or `x-admin-key`             | Approves with a role                                                        |
| `POST auth/requests/{id}/reject`           | admin                              | Rejects                                                                     |
| `GET auth/devices`                         | admin                              | Approved devices (name, device, role, seen at)                              |
| `PATCH auth/devices/{deviceId}`            | admin                              | Changes the role                                                            |
| `DELETE auth/devices/{deviceId}`           | admin                              | Revokes                                                                     |
| `GET auth/me`                              | everyone                           | Identity of the token                                                       |
| `GET activity`                             | admin                              | Activity log (180 days)                                                     |
| `GET sync?since=`                          | everyone                           | Changes since the cursor; without a valid cursor, everything (`full: true`) |
| `POST mutations`                           | everyone                           | Queue replay, in order; result per op: `applied`, `conflict` or `refused`   |
| `GET trash`                                | everyone                           | Trash (deletes the expired entries in the same call)                        |
| `POST trash/{undoId}/restore`              | everyone                           | Restores (undo); returns `{ target, doc }`                                  |
| `DELETE trash`                             | admin                              | Empties the trash                                                           |
| `GET export`                               | admin                              | Full JSON (format of section 12)                                            |
| `POST import?mode=merge\|replace&dryRun=1` | admin                              | Imports JSON validated by `shared/import.ts`; `dryRun` only counts          |

- **Every doc write goes through `POST mutations`** (`api/src/shared/sync.ts`): `{ ops }`, up to 200 (more than that:
  400 `field-too-many`). Each op `{ opId, target, docId, action, fields?, baseUpdatedAt? }` with `target` = `guest`,
  `budget`, `task`, `table`, `group` or `event` (`docId` = `event`) and `action`:
  - `put`: creates by the client id with the `shared/` readers (required fields, defaults); if the doc already exists,
    it counts as a `patch` of the fields sent (same content = nothing to write).
  - `patch`: only the changed fields + `baseUpdatedAt` (required). Per-field merge (section 8): a conflict only on the
    same field changed by another device after the base, with a different value; nothing of the op is written.
    `partnerId` (null undoes) goes through `setPartner` / `clearPartner` and writes both sides; `status: 'chosen'` goes
    through `chooseBudget` and demotes the previous one; `link: { groupId, kind | null }` (only on `group`, alone or
    with other fields) goes through `linkGroups` and writes both families (`group-link-invalid` for the family itself,
    or one that does not exist). `links` never goes straight into a patch. A guest's `groupId` must point to an active
    family (`guest-group-invalid`).
  - `delete`: soft delete + trash; answers `{ undoId }`. Deleting a guest clears the others' links to them. The event
    cannot be deleted.
  - Ops with `target: 'event'` only count for an `admin` device; from `user` they answer `refused` with
    `event-admin-only` (the app drops the op and shows the reason, without resending), and the rest of the call is
    applied.
  - An invalid op answers `refused` with the code; the whole call only fails on a storage error (the app resends, and
    the `opId` already applied answer `applied` without writing). A call with `delete` adds a log line.
- Import: a file with problems = 400 `import-invalid` with `{ issues, warnings, summary: null }` in the body; `replace`
  with an empty file = 400 `import-replace-empty`. Response
  `{ dryRun, mode, summary, warnings, changes: { created, updated, unchanged, deleted }, event }`. 5 imports per hour
  (dry runs: 30).
- Errors: `{ error, code, params? }` with a `code` from `api/src/shared/errors.ts` (`API_ERRORS`, English text); the
  app translates the code to pt/en in `core/api-error.i18n.ts`. Handlers use `fail(status, code)`, never a literal
  message.
- Every new route: classified in the guard, validation in `shared/`, a function in `lib/tables.ts`, error codes with
  translation, a method in `ApiClient`, a line in this table and a spec.

---

## 10. UI

Details, tokens and screens: **`docs/ui.md`**. Visual reference: the screen mockups (mobile 390 px and desktop
1440 px). **[Open]** the original mockups have real names; they only enter the repository as `docs/mockups.html`
once anonymised.

- **Mobile first, iPhone 16 Pro** (402 × 874 pt): tab bar at the bottom with safe area, touch targets ≥ 44 px, no
  zoom on inputs (font ≥ 16 px), `viewport-fit=cover`. Tabs: **Guests · Budgets · Tasks · Tables · More** (More =
  Admin, Party settings, Backup).
- **Desktop ≥ 1024 px:** sidebar on the left; lists become wide tables; the detail opens next to the list.
- **Colour for status only:** green confirmed/chosen/paid, amber pending/warning, red not coming/conflict/overdue. The
  rest neutral. Tokens in `src/styles.css`, no hex in components.
- **Language and theme always follow the device:** pt-BR for any `pt*` language, English for the rest; light/dark by
  `prefers-color-scheme`. No switch in the app. Every visible text has pt and en.
- App name: **"1st birthday"**; `short_name` **"Party"**. Simple icon with a "1" (192, 512,
  maskable, apple-touch).
- Short sentences, buttons with a verb ("Approve", "Choose", "Ask for access").

### Screens

1. **Access:** name, device, "Ask for access" → large `XXXX-XXXX` code + "Waiting for approval" (changes by itself) +
   "Cancel request". "I am the administrator" link while there is no admin. Notice to install on the iPhone first.
2. **Guests:** clickable totals (guests, adults, children, confirmed, pending, not coming; staff separate), note on
   babies and paying children, search, filters (age group, "No family"), list grouping couple + children into a
   visual "family", with each one's affinity family; each row with its status; "Affinity" link. Detail: age group,
   couple, parents, affinity family (and the families linked to it), table, phone, restriction, notes, Confirm / Not
   coming.
   - **Affinity** (`/guests/affinity`): drawing with the families in boxes, the people inside and the links (thick =
     family, solid = friends, dashed = acquaintances, with a legend in words; the hosts' family marked "linked to
     all"). The boxes lay themselves out (nobody positions them): linked families stay close, no box covers another,
     and the drawing keeps the screen width and grows downwards as families come in. Pulling a line from one box to
     another (finger or mouse) asks right there "family, friends or acquaintances" (or unlinks, if already linked).
     Create, rename and delete a family; add a person (comes with the couple and the children) and remove; "Link to…"
     in the panel does the same as pulling; change the kind or unlink. A list view does the same by keyboard and
     screen reader.
3. **Budgets:** party total card (chosen + range of the categories with no choice, paid, left to pay, ceiling),
   groups by category with the options (vendor, title, status, current total, warnings), "+ New", "Compare".
4. **Budget detail:** calculation with the current list (line by line), simulator, editable tiers, extras with an
   on/off toggle, payments (mark paid), contact, includes / excludes, notes, choose / discard.
5. **Compare:** side-by-side table (section 7.2), simulator at the top.
6. **Tasks:** progress, sections by due date, quick add, assignee and due date.
7. **Tables:** layout, "Automatic", tables with occupancy and the families at each, "no link" warning, "Without a
   table", pin / unpin, "what changed" summary.
8. **Admin:** pending requests (approve / reject, role), devices (revoke, role), activity log, trash, Export, Import,
   CSV.
9. **Import:** pick a file, summary of what comes in (new / updated by type), "to check" warnings, Merge / Replace
   mode, confirm.
10. **Party settings** (admin only; the API refuses an event change from `user` with `event-admin-only`): event data
    (name, date, ceiling, count basis, tables). No theme or language (they follow the device). "Refresh data" lives
    in More › This device, for every approved device (section 8).

---

## 11. PWA and hosting

- `manifest.webmanifest`: `name`, `short_name`, `start_url: "/"`, `display: "standalone"`, `theme_color` /
  `background_color` from the tokens, icons.
- `ngsw-config.json`: app shell in `prefetch`; do **not** cache `/api` in the service worker (the data cache is the
  app's IndexedDB).
- `public/staticwebapp.config.json`: `platform.apiRuntime: node:22`; `navigationFallback` to `/index.html` except
  `/api/*` and static files; `Cache-Control: no-cache` on `index.html`, `ngsw.json`, `ngsw-worker.js`; mime type of
  `.webmanifest`; CSP `script-src 'self'` and security headers (`nosniff`, `no-referrer`, HSTS, `frame-ancestors
'none'`, `X-Frame-Options: DENY`, COOP and CORP `same-origin`, a `Permissions-Policy` that denies every powerful
  feature the app never uses but leaves `web-share` alone). Trusted Types run in report-only for now
  (`Content-Security-Policy-Report-Only: require-trusted-types-for 'script'; trusted-types angular default`); the
  `default` policy in `core/trusted-types.ts` lets through only the service worker script and the bundled Web Worker
  chunks of the app's own origin (`/worker-<HASH>.js`, no query or fragment; the Affinity layout runs in one).
- `angular.json`: keep `optimization.styles.inlineCritical: false` (the critical CSS loader is an inline script that
  the CSP blocks).
- Self-hosted Inter and Space Grotesk fonts (`@fontsource`): they work offline and respect the CSP.

---

## 12. Import, export and backup

A single format for import and export:

```json
{
  "app": "birthday-planner",
  "schemaVersion": 1,
  "exportedAt": "2026-12-01T10:00:00.000Z",
  "event": { "id": "party-1", "name": "1st birthday", "date": null, "headcountBasis": "confirmedAndPending" },
  "guests": [
    {
      "id": "g01",
      "order": 1,
      "name": "Guest A",
      "ageGroup": "adult",
      "rsvp": "confirmed",
      "partnerId": "g02",
      "groupId": "f1"
    },
    {
      "id": "g02",
      "order": 2,
      "name": "Guest B",
      "ageGroup": "adult",
      "rsvp": "pending",
      "partnerId": "g01",
      "groupId": "f1"
    },
    {
      "id": "g03",
      "order": 3,
      "name": "Child C",
      "ageGroup": "child",
      "rsvp": "pending",
      "parentIds": ["g01", "g02"],
      "groupId": "f1"
    }
  ],
  "budgets": [],
  "tasks": [],
  "tables": [],
  "groups": [
    { "id": "f1", "order": 1, "name": "Family A", "links": [{ "groupId": "f2", "kind": "friends" }] },
    { "id": "f2", "order": 2, "name": "Family B", "links": [{ "groupId": "f1", "kind": "friends" }] }
  ]
}
```

- The docs follow `api/src/shared/models.ts`, without `eventId`, `updatedAt`, `updatedBy` (the server fills them in).
  Missing `affinityLevels` = `[]` (the old levels and `PartyTable.affinityLevel` are still read and exported, but not
  used). `groups` is optional (old files do not have it); each link points to another family in the file, which shows
  the same link back with the same kind (otherwise `import-group-link-invalid` / `import-group-link-not-mutual`); a
  `groupId` that is not in the file is ignored with a warning (`import-group-ignored`). `schemaVersion` stays 1.
  Recipe to build the file from a `.md` proposal or a guest list: `festa-json` skill.
- **Import** (Admin): validate with `shared/import.ts` (`app`, `schemaVersion`, unique and valid ids, symmetric and
  existing `partnerId`, `parentIds` pointing to other adults in the file (neither the partner nor a child; on `staff`
  they are ignored with a warning), valid enums, sorted tiers, values ≥ 0). Show a summary first ("62 guests, 2
  budgets", "to check" warnings) and ask for confirmation on the screen itself. `merge` upserts by id; `replace` sends
  what exists to the trash and writes the file.
- File ids may not be UUIDs (`g01`, `b-venue-a-1`): any string of 1 to 64 `[A-Za-z0-9_-]`.
- **Export** (Admin): same format. On the iPhone, share sheet (`navigator.share` with a file); otherwise, download.
  Two taps: **Export a backup** fetches the file, **Save backup** hands it over (iOS needs `share()` in a tap with no
  network call before it).
- **No PDF attachments:** no Blob Storage, upload or SAS URL. The content of a proposal comes in through a `.md` the
  user provides, which becomes the import JSON. The app stores neither the `.md` nor the PDF, only the imported data.
- **Initial data:** import `party-import.json` after the first admin sign-in. That file has real names: **never
  commit it**. `.gitignore` already has `*-import.json` and `party-*.json`.

---

## 13. Deploy and configuration

Step by step and commands: `docs/local-and-deploy.md` and the `deploy` skill.

1. **Resources** (once, with the owner's OK): resource group, LRS storage account and Static Web App Free in
   `westeurope` (names in section 3). Tables created by the API on first use.
2. **App settings** of the Static Web App: `STORAGE_CONNECTION_STRING`, `EVENT_ID=party-1`, `AUTH_ADMIN_KEY` (≥ 32
   characters, shown once to the owner and kept in the password manager).
3. **GitHub:** secret `AZURE_STATIC_WEB_APPS_API_TOKEN`. One workflow, `.github/workflows/azure-static-web-apps.yml`:
   `check` (lint, Prettier, tests and build of the app and the API) on PRs and pushes; `deploy` after `check`, on a
   push to `main` or a manual run on `main`. **No preview environments** (they would use the same production tables
   and settings).
4. **First access:** install the PWA on the iPhone → "I am the administrator" with the `AUTH_ADMIN_KEY` → import the
   initial data in Admin → approve the other devices through the app.

---

## 14. Tests

Vitest on both sides; specs in `tests/` (app) and `api/tests/` (API), never next to the code.

- **shared:** `effectiveRsvp` (every combination of section 7.1), `headcount` by basis, `adultPriceFor` (below,
  inside and above the tiers), `computeBudget` (VAT included / not included, extras, fixed mode, `infantFree`, staff),
  `partyTotals` (chosen + range), "whatever is left" payment, task sections, `autoSeat` (section 20), import
  validation.
- **API** (fakes of `@azure/data-tables` and `@azure/functions` in `api/tests/support/`): every function classified
  in the guard, 401 / 403 per access level, request → approval → token handed out once → revocation → 401, expiry,
  rate limit, bootstrap only without an admin, per-field merge (200) and same field (409), ETag retry, choosing a
  budget demotes the previous one, symmetric couple, soft delete + restore, import merge/replace, lazy cleanup.
- **App** (jsdom, `fake-indexeddb`): one spec per service / component / page; texts in pt and en; queue, replay,
  conflicts, a 401 keeps the queue.
- **e2e** (Playwright): ask for and approve access; confirm a guest and see the child change; offline → queue → sync;
  conflict between two contexts; budget with tiers and the total following the simulator. **[Open]** run against
  Azurite + `func` or against a development host over the fakes.

---

## 15. Implementation order

1. Skeleton (Angular at the root, `api/`, lint, Prettier, aliases, CI, deploy), `CLAUDE.md` and `docs/`. Done.
2. `shared/`: models, auth, errors (done); guests, budgets, tables, tasks, import + tests.
3. API: tables, auth (request / approval / bootstrap), guard, activity, sync, guests CRUD + tests.
4. App: shell, i18n and device theme (done), access screen, identity, IndexedDB copy, queue, indicator.
5. Full Guests + Admin (devices, requests) + import/export.
6. Budgets (calculation, simulator, comparison, payments).
7. Tasks and Tables.
8. Trash / undo, activity log, mobile/desktop polish, e2e.

---

## 16. Decisions made and open points

Decided:

- One Static Web App Free (`westeurope`) with the managed API in `api/`; Azure Table Storage LRS instead of Cosmos DB;
  a single workflow, production only, no previews.
- The device asks and the admin approves; opaque random token (not JWT) in `x-device-token`, only the hash on the
  server, does not expire, revocable; deny-by-default guard.
- Offline with an IndexedDB copy, a mutation queue and per-field merge.
- Language (pt/en) and theme always from the device, no switch; full English from v1.
- Default domain `*.azurestaticapps.net` (free, automatic HTTPS); a custom domain can come later without code changes.
- No PDF attachments; proposals come in as JSON generated from a `.md`.
- Initial data through an import file outside the repository.

**[Open]** (ask before implementing the affected part):

1. **Capacity per table** (10, to be confirmed with the venue, `tableCapacityConfirmed`). Decided: a baby over 6
   months has their own chair (`needsSeat`); assigned or free seating is a venue setting (`tableLayout`).
2. **Task sections:** five sections (7.3) or the mockup's three (Overdue / Upcoming / Done). The spec holds until
   decided otherwise.
3. **Prices below the adult minimum** in the proposals received are examples until the venue confirms.
4. **Mockups in the repository:** only as an anonymised `docs/mockups.html` (currently outside the repository).
5. **e2e environment:** Azurite + `func` or a development host over the fakes (section 14).
6. **In-memory rate limit** is per instance of the managed API; accept it or ask for another solution before any new
   resource.

---

## 17. Affinity

Affinity is by **families** (`AffinityGroup`, `shared/groups.ts`): boxes with people inside, joined by lines. The old
levels (`affinityLevels`, `PartyTable.affinityLevel`, `EventDoc.affinityLabels`) left the screen (form, filters,
chips, search, CSV and Tables): they are still read, stored and in import/export, with no effect.

- **Family (box):** name, order, position in the drawing. A person is in **at most one** family (`Guest.groupId`).
  The **family unit** (couple + children, and the adult child with the parents, as at the tables, section 20) shares
  the box: adding or removing someone takes the whole unit, and forming a couple or linking parents aligns the others'
  box with the edited person's. Staff (`staff`) can also be in a family, one person at a time.
- **Link** between two families, of three kinds: **family** (`family`, relatives in another box, the strongest),
  **friends** (`friends`, strong) and **acquaintances** (`acquaintances`, weaker). Symmetric, at most one per pair,
  written on both sides by the server (sections 8 and 9). On screen, thick line = family, solid = friends, dashed =
  acquaintances, always with a legend in words.
- **Closeness** between two families (`affinityGraph`): same family > family > friends > acquaintances > none. Whoever
  has no family has no closeness with anyone.
- **Hosts' family from the start:** when someone is marked as host and no host is in a family, the app creates the
  "Hosts" family (fixed id `hosts`, so two devices write the same one) and puts the hosts (with their unit) in it. It
  shows **in green** in the drawing and the list, and **cannot be deleted**; it can be renamed and more people can be
  put in it (whoever is in it sits with the hosts).
- **Party hosts** (`host: true`): the family with a host **links to all** as friends, without needing lines (the
  drawing marks "linked to all"). They and their family (partner and children) have a **fixed table**: the "Hosts
  table" (`PartyTable.forHosts`), set up before all others. **The hosts are never left alone:** the leftover seats go
  first to whoever is in the hosts' family (box), then to whole families (all the people of the box at once, never
  split; the most linked first, then the largest) and finally to whoever has no link. The hosts' family does not
  appear under "No family".
- **Guests:** column and pill with each one's family, "No family" filter, search by family name, link to
  **Affinity** (`/guests/affinity`). In the form: "Family (affinity)" with the existing families and "No family", and
  below it the families linked to it (with the kind).
- **Affinity** (screen): drawing (SVG) with the boxes, the people and the lines, laid out automatically (linked ones
  close, no overlap, grows downwards); pulling a line from one box to another asks "family, friends or
  acquaintances"; create, rename and delete a family; add someone with no family (the unit comes along) or remove a
  unit; "Link to…" followed by a tap on another box does the same; change the kind or unlink. The **list** view shows
  and edits the same without pulling lines (keyboard and screen reader).
- **Tables:** each table lists the families seated at it; whoever has no family and no link to anyone else at the
  table gets "no link" (a warning, not an error). No level selector when creating a table.
- Import: `groups` (optional) and `Guest.groupId` (section 12).

---

## 18. Tailwind: tokens and conventions

All styling uses Tailwind v4 utilities (no per-component CSS). The tokens live in `src/styles.css`: variables in
`:root` (light) redefined in `@media (prefers-color-scheme: dark)`, exposed through `@theme inline` as colours
(`canvas`, `surface`, `ink`, `muted`, `line`, `line-strong`, `line-field`, `accent`, `on-accent`, `ok`, `warn`, `bad`,
`info`, each status with `-bg`, `neutral-pill`) and fonts (`font-sans` Inter, `font-display` Space Grotesk).

- Ready-made utilities: `pill`, `pill-ok`, `pill-warn`, `pill-bad`, `pill-info`, `pill-neutral`, `card`.
- Mobile first: one column with a bottom tab bar; `lg:` switches to sidebar + wide table + detail panel.
- Minimum touch targets of 44 px (`min-h-11`), `env(safe-area-inset-*)` on the iPhone.
- Never a hex or inline `style` in a component. Details in `docs/ui.md`.

---

## 19. Environments and region

- **Production only.** One Static Web App, one storage account. No `dev` / `staging` / previews. Local tests use
  Azurite (`api`: `npm run azurite`) and the test fakes.
- **Region:** `westeurope` (Europe, close to the app's users).

---

## 20. Automatic table seating algorithm

Pure function in `shared/seating.ts` (`autoSeat(guests, groups, tables, settings, previous?)`), with no side effect,
with tests. People pinned by hand (`tableLocked`) are not moved.

**Units:** the algorithm places **groups**, not loose people: a couple + the children who are coming stay together.
An adult with parents on the list joins the family of the first of them (by list order) bringing their partner and
their own children, in a chain (grandparents → adult child → grandchild); data with a parent cycle does not hang:
whoever is in the cycle stays with their own family. Whoever is not coming (effective `declined`, including a child
with no parent coming) is left out. Each staff member is a unit on their own. Seats = adults + children + babies with
their own chair (`needsSeat`, over 6 months). The unit's affinity family is the first member's (the unit shares the
box, section 17).

**A box never splits:** while all the units of a box (pinned ones aside) fit at one table (`defaultTableCapacity`),
they become **a single unit** and sit together. Only a box larger than a table splits, by units (couple + children
never split). Exception: at the `maxTables` limit, if no table takes the whole box, its units sit apart instead of
being left without a table. The hosts' box follows step 0. A box with several units counts as "linked" (the same
family), even with no line to another box.

**Affinity is a score, not a rigid click.** The score of a unit at a table counts the **distinct families** already
seated there: how many are the **same** family, how many are **friends**, how many are **acquaintances**, and compares
in that order (lexicographic): one from the same family beats any number of friends, one friend beats any number of
acquaintances. A unit "is linked" when some other family that is coming (pinned ones included, the hosts not) is the
same as, a friend of or an acquaintance of its own.

**Steps:**

0. **Party hosts first:** the group with a host (`host`) goes to the table marked `forHosts` (a stored one, otherwise
   an opened one, "Hosts table"). Then the hosts table is filled: whoever is in the hosts' box; whole families that
   fit completely (first those with a line drawn to the hosts' box, family before friends before acquaintances, then
   the one with the most links to other families, then the largest, then list order); unlinked
   units (the largest first). Whoever sits there leaves the following steps, and so does the table.
1. Count basis: the same as for the cost (`headcountBasis`).
2. **By affinity** (linked units, including staff who are in a family): whoever has a pinned relative sits first at
   that relative's table, if the whole unit fits. Then, repeatedly, the unit-table pair with the **highest positive
   score** where the whole unit fits is seated; tie: the unit's previous table, then the seed order. When no waiting
   unit scores at any table, the next one by **seed order** goes to a table with nobody close. **No table for two:**
   while everyone still to be seated (the waiting units and, outside `group-only`, the unlinked ones) fits in the free
   seats of the open tables, it fills the open table with the fewest seats left where it fits. Otherwise it opens a
   table: its previous table if still empty, otherwise an empty stored table, otherwise a new one; at the `maxTables`
   limit it fills the table with the fewest seats left where it fits, otherwise it goes to "Without a table" with a
   warning.
   - **Seed order:** the family (box) with the most seats first (fills a table of its own), then the least linked,
     then the larger unit, then list order.
3. **Improvement:** each unit moves to another table with room where the score is **strictly higher** (or equal, if
   it is its previous table), until nothing changes (at most 5 rounds). This way, someone who only knows one person at
   a table sits there only if no other table is closer.
4. **Linked to nobody = wildcard** (`wildcardMode`), larger groups first:
   - `fill-then-group` (default): first they fill the tables already taken, starting with the one with the **fewest
     seats missing**, only where the whole group fits; whatever is left forms tables of its own.
   - `group-only`: only builds tables of its own.
   - `fill-only`: only fills tables; whatever is left goes to "Without a table".
5. **Staff with no family together, last:** whoever is `staff`, is coming and is not in a family sits at the table
   marked `forStaff` ("Staff table", a stored one, otherwise an opened one); if it does not fit, another staff table
   opens. No guest sits there automatically. Last because, with `maxTables`, the guests have priority. Staff who are
   in a family sit by affinity (step 2), like any guest.
6. **Final rearrange, looking at the whole party:** the steps above go family by family, and an early choice can leave
   someone with nobody close later. While a move improves the result, the best one is made: a family (or all the
   families of the same box seated together) moves to another guest table already taken where it fits, two swap tables
   when each fits in the other's place, or a whole table empties (each of its families, the largest first, goes to
   the free seat where it fares best). No new table opens; an opened table that empties goes away. Hosts and staff
   tables, pinned people and whoever has a pinned relative do not move; in `group-only` the unlinked do not either; a
   box that fits at one table always moves whole. **Better** is, in this order of weight: **fewer tables** (two
   half-empty tables become one, even with families that do not know each other); a box larger than a table on the
   fewest tables (splitting costs more than leaving one person unlinked); fewer "no link" people; no table for two
   (worse than one unlinked person, better than two) and much less a table for one; more lines between the boxes of
   each table (friends weigh more than acquaintances); tie: whoever stays at the previous table, then the move that
   changes the fewest people.
7. Result: each table with occupancy, the families seated at it (`boxIds`), who is "no link" there (`unlinkedIds`: no
   family and no link to any other family at the table; a family alone at a table is never marked; hosts and staff
   tables are not evaluated), warnings (over capacity only through manual pinning, group larger than the table),
   "Without a table" list and "what changed" (who moved table).

**Examples** (tables of 10):

- Family A (friend of B) and Family B (friend of A and acquaintance of C), each with 4 seats, and Family C with 2: A
  opens table 1, B sits with A (friends), C sits at the same table (acquaintance of B): 10 of 10.
- A unit that is a friend of one family at table 1 and only an acquaintance of two at table 2 goes to table 1 (one
  friend beats any number of acquaintances).
- A unit of Family A goes to the table where Family A already is, even if another table has several friends.
- Guest G with no family: by default fills the table with the fewest seats left; in `group-only` opens a table of its
  own.
- Tables of 3. A friend of D, B acquaintance of C, C (2 people) friend of D: family by family, D sits with C and A and
  B, who do not know each other, are left together. The final rearrange swaps B and D: C with B, A with D, nobody
  unlinked.

**Determinism:** same input, same output (tie-break by the guest's `order`, then id, then the previous allocation). No
randomness. Tables opened by the algorithm have the id `auto-guests-N`, `auto-none-N`, `auto-hosts-N` or
`auto-staff-N`.

**Required tests:** the examples above; same family beats friends, a friend beats acquaintances; a couple that does
not fit together goes to the next table; a child goes with the parents; an adult daughter sits with the parents and
brings her partner; a child with no parent coming is not seated; hosts (and the hosts' family) at the hosts table;
staff in a family sit by affinity, staff with no family together at the staff table; unlinked fill leftovers in all
three modes; a pinned person does not move and pulls the family; `maxTables`; default vs. per-table capacity;
`unlinkedIds` and `boxIds`; stability; same input → same output; a box that fits at one table never splits (and at
the `maxTables` limit splits instead of being left without a table); the final rearrange swaps families so nobody is
unlinked, does not leave a table for two when it can be avoided and does not list an opened table that emptied.

### 20.1 Venue layout: assigned seats or free seating

`tableLayout`: `'separate' | 'rows'` (default `separate`), a venue setting. On screen: "Assigned seats" and "Free
seating" (the `rows` value stayed for the history of the data).

- **`separate`:** everything above applies, including wildcard and tables of their own for the unlinked.
- **`rows`** (free seating): **there are no assigned seats**, everyone sits where they like. Either there are assigned
  seats (`separate`) or there is nothing: the algorithm seats nobody (neither hosts nor pinned people), there is no
  "Without a table" and no warnings. The screen only shows how many people are coming and how many chairs are needed
  (a baby only with `needsSeat`; staff count).
- `wildcardMode`, Hosts table, Staff table, pinning and seats per table only apply to `separate`.

### 20.2 Always automatic seating

- **There is no** "Arrange tables" button. The seating is derived and recomputed on the client whenever something
  changes (RSVP, couple / children, families and links, age group, capacity, `tableLayout`, `wildcardMode`, count
  basis).
- `tableId` + `tableLocked: true` are only stored when someone **pins** a person (drag or pick). "Unpin" goes back to
  automatic.
- Changes move people without asking, but the screen shows a "what changed" summary for 1 day.
- Stability: prefer keeping the person at the same table if it is still valid (tie-break by the previous allocation).
