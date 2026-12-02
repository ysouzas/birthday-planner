---
name: festa-rules
description: Business rules of Birthday Planner (guests, RSVP of children through their parents, headcount, budget price tiers, VAT, staff, payments, party totals, affinity levels, automatic table seating) with worked examples and the test cases each rule needs. Use whenever you write or change code in api/src/shared/ (guests.ts, budgets.ts, seating.ts, import.ts), any screen that shows counts, totals or seating, or when asked how something should be calculated.
---

# Birthday Planner: business rules

Source of truth: `docs/SPEC.md` (sections 7, 17, 20). This skill is the working summary plus the worked numbers.
If the spec and this file disagree, the spec wins; fix this file in the same change.

All rules are **pure functions in `api/src/shared/`**, compiled by both the API and the app. Never re-implement a rule
in a component, a handler or `lib/tables.ts`: import it. Every function below has a spec in `api/tests/shared/`.

## Guests (`shared/guests.ts`)

Age groups: `infant` = up to 3 years (free), `child` = 4 to 12 (kids menu), `adult` = 13+, `staff` = vendor crew
(photographers): **not a guest** — never in adult minimums, price tiers or "Convidados" counts; priced per budget
with `staffPrice`. At tables the crew sits **together** at the staff table ("Mesa da equipe", `forStaff`).

Couples: `partnerId` is always symmetric. Pairing A with B first unpairs A's and B's previous partners. Deleting a
guest clears every `partnerId` / `parentIds` pointing at it. `POST guests/{id}/partner` writes both docs.

Parents: anyone but staff may have up to 2 `parentIds`, each another active `adult` that is not their partner and
does not list them as its own parent (`guest-parents-staff`, `guest-parent-invalid`, `guest-parent-partner`,
`guest-parent-cycle`; pairing a guest with their parent or child is `guest-parent-partner`). Any combination is valid
(couple with all, some or no children; one parent with or without children). Each child has its own `rsvp`. An
**adult child** answers for herself and keeps her own levels (RSVP and levels follow the parents for `child` /
`infant` only), but sits with her parents' family.

### `effectiveRsvp(guest, byId)` — used by every count, never the raw `rsvp`

| Case | Result | UI hint |
|---|---|---|
| adult (even with parents), staff, or child without parents | own `rsvp` | — |
| child, **all** parents `declined` | `declined` (locked) | "os pais não vão" |
| child `confirmed`, **no** parent `confirmed` | `pending` | "só vale quando um dos pais confirmar" |
| otherwise | own `rsvp` | — |

Tests: no parents; 1 parent declined; 2 parents both declined; 1 of 2 declined + other pending (child keeps own);
child confirmed + parents pending → pending; child confirmed + one parent confirmed → confirmed; child declined while
parents confirmed → declined.

### `headcount(guests, basis)`

Counts by effective status: `adults`, `payingChildren` (child), `infants`, `staff` (separately).
`basis = 'confirmedAndPending'` sums confirmed + pending; `'confirmedOnly'` only confirmed. Declined never count.
The real list today: 62 guests = 46 adults + 16 children (13 paying + 3 infants), plus 2 staff.

## Budgets (`shared/budgets.ts`)

One `chosen` per category: choosing demotes the previous one to `received`. `discarded` leaves comparisons and ranges
but stays stored.

### `adultPriceFor(tiers, adults)`
Price of the **highest** tier with `fromAdults <= adults`. Below the first tier: the first tier's price and
`belowTiers = true`. Tiers sorted by `fromAdults`, at least one in `perPerson` mode.

### `computeBudget(budget, headcount)`
```
adultsTotal   = adults × adultPrice
childrenTotal = payingChildren × childPrice  (+ infants × childPrice when !infantFree)
staffTotal    = staff × (staffPrice ?? 0)     (staffPrice null + staff > 0 → warning "equipe a confirmar")
itemsTotal    = Σ fixedItems where included
subtotal      = adultsTotal + childrenTotal + staffTotal + itemsTotal   (fixed mode: fixedAmount + itemsTotal)
vat           = pricesIncludeVat ? 0 : subtotal × vatPercent / 100
total         = subtotal + vat            → round to 2 decimals only at the end
```
Staff never counts for `minAdults` nor for picking the tier.
Warnings: `belowMinimum` (adults < minAdults: "abaixo do mínimo de N adultos; o preço por pessoa pode subir"),
`belowTiers`, `staffPriceMissing`, `expired` (today > validUntil).

**Worked example A — Espaço A, Opção I (real proposal):** tiers `[{fromAdults: 50, adultPrice: 54}]`, child 18,
staff 18, infantFree, VAT 15 % not included, minAdults 50. Headcount 46 adults, 13 paying children, 3 infants, 2 staff:
`2484 + 234 + 36 + 0 = 2754` → VAT `413.10` → **total 3167.10**; warnings `belowMinimum`, `belowTiers`.

**Worked example B — mockup "Comparar", venue A option II with an example tier below 50:** tiers
`[{0, 62}, {50, 56}]`, rest as A: `2852 + 234 + 36 = 3122` → VAT `468.30` → **total 3590.30**; `belowMinimum` only.
(Mockup venue A option I with `[{0, 60}, {50, 54}]` → **3484.50**; detail mockup without staff, 62 €: **3548.90**.)
Real venue A prices: Opção I (trinchado) 54 €, Opção II (à mesa) 56 €, staff 18 € + IVA. Values below 50 adults are
examples until the venue confirms them.

### Payments
`amount: null` = "what is left" = `total − Σ other payments`. `paid = Σ paid`, `remaining = total − paid`,
next due = smallest unpaid `dueDate`. Venue A deposit: 500 + IVA = 575 at signing, rest up to 72 h before.

### `partyTotals(budgets, headcount, plannedBudget)`
Per category: the `chosen` option's total; a category without a choice contributes a **range** (min..max over its
non-discarded options). Return `chosenTotal`, `range {min, max}`, `paid`, `remaining`, and the gap to
`plannedBudget`. Mockup: cake chosen 180 + venue 2763..3685 → **2943 a 3865**, teto 5500.

### Comparison
Up to 4 options of one category side by side; highlight the lowest total; actions choose / discard. Simulator
(detail and compare): adults/children override, default = current headcount, **never saved**.

## Tasks (`shared/tasks.ts`)
Sections: Atrasadas (due < today, not done), Esta semana, Depois, Sem prazo, Feitas (collapsed). `assignee` = name of
an approved device's person. Suggested starters only when the list is empty (spec 7.3).

## Affinity (spec 17)
`affinityLevels: number[]` — zero, one or many (Guest D `[1, 2]`); `[]` = "Sem nível". Levels are **numbers only**:
every screen says "Nível N" (`affinityLabels` stays in the model and the file, never shown). The form offers
`levelOptions(guests)` = 1..max(4, highest in use + 1), so a new level is created just by using it; Mesas blocks come
from the levels in use plus the tables' levels. Filters combine with "any". A per-level count counts a person in each of their levels (sum may
exceed the total); seating never duplicates them.

A couple has the same levels and a child follows its parents: the guest screen writes a couple's levels to both and
shows no levels field for a child. **Hosts** (`host: true`, "donos da festa"): close to everyone (they match every
level filter, never "Sem nível") and sit at a **fixed hosts table** (`PartyTable.forHosts`, "Mesa dos donos").

## Automatic seating (`shared/seating.ts`, `autoSeat(guests, tables, settings, previous?)`) — spec 20

Pure, deterministic (ties by guest `order`, then previous assignment), no button: recomputed whenever RSVP, family
links, levels, capacity, layout, wildcard mode or basis change. Only manual pins are stored (`tableId` +
`tableLocked: true`); everything else is derived on the client.

0. **Hosts first:** a group with a `host` goes to the `forHosts` table (a stored one, else one opened as
   `auto-hosts-N`). That table is out of every later step: no level or wildcard group is put there automatically
   (only pins).
1. Units are **groups** (`families()`): a couple + their children who go sit together. An adult with parents on the
   list joins her first parent's family (by order) with her partner and her own children, in chains (grandparents →
   adult child → grandchild); a loop of parents (bad data) leaves the units on it as families of their own. Leave out effective `declined`
   (including a child whose parents do not go). Seats = adults + children + babies with their own chair (`needsSeat`, over 6 months; `takesSeat()`).
2. Order: groups with 1 level, then 2+ levels, then no level; inside each band bigger groups first.
3. Each group tries its levels in ascending order: first table of that level with room for the **whole** group.
4. None fits → open a table at the first level that still has people waiting (or the group's lowest level). Over
   `maxTables` → "Sem mesa" with a warning.
5. No level = wildcard (`wildcardMode`, `separate` layout only):
   `fill-then-group` (default) fill open tables starting with the one with fewest seats left, whole group only, then the
   rest forms their own "Sem nível" tables; `group-only`; `fill-only` (leftovers → "Sem mesa").
5b. **Staff together, last:** attending staff fill the `forStaff` table one by one (a stored one first, else opened
   as `auto-staff-N`), opening another staff table when full; no guest sits there automatically and staff never sit
   at guest tables (only pins). Last so guests win when `maxTables` is tight.
6. `rows` layout = **free seating** ("Lugar livre"): **no seating at all**, people sit where they like. Either
   seats are assigned (`separate`, "Lugar marcado") or nothing is: `autoSeat` returns no tables, no "Sem mesa", no
   warnings (hosts and pins ignored). The screen shows only the people coming and the chairs they need.
7. Output: each table with occupancy, warnings (over capacity only through a manual pin, group larger than a table),
   the "Sem mesa" list and "what changed" (who moved) for the UI's one-day summary.

Required tests: Guest D example (table of 10, level 1 has 10 single-level people → Guest D `[1,2]` goes to the level 2
table; if he were only level 1 a new level 1 table opens); a couple that does not fit moves to the next table of the
level; a child goes with the parents; a child without a parent going is not seated; staff together at the staff table; no-level fills
leftovers; a pinned guest never moves; default vs per-table capacity; same input → same output; hosts get their own
table first with their family, nobody else fills it automatically, a stored hosts table and a pin there work.

## Open questions (ask before coding the part they touch)
- Capacity 10 per table still to confirm (`tableCapacityConfirmed`). Decided: a baby over 6 months has their own
  chair (`Guest.needsSeat`; `infantTakesSeat` is gone); assigned or free seating is a venue setting (`tableLayout`).
- Task sections: mockup shows Atrasadas / Próximas / Feitas; spec 7.3 has five sections. Spec wins unless told otherwise.
