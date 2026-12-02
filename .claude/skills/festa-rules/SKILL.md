---
name: festa-rules
description: Business rules of Birthday Planner (guests, RSVP of children through their parents, headcount, budget price tiers, VAT, staff, payments, party totals, affinity families with their lines, automatic table seating) with worked examples and the test cases each rule needs. Use whenever you write or change code in api/src/shared/ (guests.ts, budgets.ts, groups.ts, seating.ts, import.ts), any screen that shows counts, totals or seating, or when asked how something should be calculated.
---

# Birthday Planner: business rules

Source of truth: `docs/SPEC.md` (sections 7, 17, 20). This skill is the working summary plus the worked numbers.
If the spec and this file disagree, the spec wins; fix this file in the same change.

All rules are **pure functions in `api/src/shared/`**, compiled by both the API and the app. Never re-implement a rule
in a component, a handler or `lib/tables.ts`: import it. Every function below has a spec in `api/tests/shared/`.

## Guests (`shared/guests.ts`)

Age groups: `infant` = up to 3 years (free), `child` = 4 to 12 (kids menu), `adult` = 13+, `staff` = vendor crew
(photographers): **not a guest** — never in adult minimums, price tiers or "Guests" counts; priced per budget
with `staffPrice`. At tables the crew sits **together** at the staff table ("Staff table", `forStaff`).

Couples: `partnerId` is always symmetric. Pairing A with B first unpairs A's and B's previous partners. Deleting a
guest clears every `partnerId` / `parentIds` pointing at it. `POST guests/{id}/partner` writes both docs.

Parents: anyone but staff may have up to 2 `parentIds`, each another active `adult` that is not their partner and
does not list them as its own parent (`guest-parents-staff`, `guest-parent-invalid`, `guest-parent-partner`,
`guest-parent-cycle`; pairing a guest with their parent or child is `guest-parent-partner`). Any combination is valid
(couple with all, some or no children; one parent with or without children). Each child has its own `rsvp`. An
**adult child** answers for herself (RSVP follows the parents for `child` / `infant` only), but shares her parents'
family box and sits with their family.

### `effectiveRsvp(guest, byId)` — used by every count, never the raw `rsvp`

| Case | Result | UI hint |
|---|---|---|
| adult (even with parents), staff, or child without parents | own `rsvp` | — |
| child, **all** parents `declined` | `declined` (locked) | "the parents are not coming" |
| child `confirmed`, **no** parent `confirmed` | `pending` | "counts once a parent confirms" |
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
staffTotal    = staff × (staffPrice ?? 0)     (staffPrice null + staff > 0 → warning "Staff to confirm")
itemsTotal    = Σ fixedItems where included
subtotal      = adultsTotal + childrenTotal + staffTotal + itemsTotal   (fixed mode: fixedAmount + itemsTotal)
vat           = pricesIncludeVat ? 0 : subtotal × vatPercent / 100
total         = subtotal + vat            → round to 2 decimals only at the end
```
Staff never counts for `minAdults` nor for picking the tier.
Warnings: `belowMinimum` (adults < minAdults: "below the minimum of N adults; the price per person may go up"),
`belowTiers`, `staffPriceMissing`, `expired` (today > validUntil).

**Worked example A — Venue A, Option I (real proposal):** tiers `[{fromAdults: 50, adultPrice: 54}]`, child 18,
staff 18, infantFree, VAT 15 % not included, minAdults 50. Headcount 46 adults, 13 paying children, 3 infants, 2 staff:
`2484 + 234 + 36 + 0 = 2754` → VAT `413.10` → **total 3167.10**; warnings `belowMinimum`, `belowTiers`.

**Worked example B — mockup "Compare", venue A option II with an example tier below 50:** tiers
`[{0, 62}, {50, 56}]`, rest as A: `2852 + 234 + 36 = 3122` → VAT `468.30` → **total 3590.30**; `belowMinimum` only.
(Mockup venue A option I with `[{0, 60}, {50, 54}]` → **3484.50**; detail mockup without staff, 62 €: **3548.90**.)
Real venue A prices: Option I (carved) 54 €, Option II (served at the table) 56 €, staff 18 € + VAT. Values below 50
adults are examples until the venue confirms them.

### Payments
`amount: null` = "what is left" = `total − Σ other payments`. `paid = Σ paid`, `remaining = total − paid`,
next due = smallest unpaid `dueDate`. Venue A deposit: 500 + VAT = 575 at signing, rest up to 72 h before.

### `partyTotals(budgets, headcount, plannedBudget)`
Per category: the `chosen` option's total; a category without a choice contributes a **range** (min..max over its
non-discarded options). Return `chosenTotal`, `range {min, max}`, `paid`, `remaining`, and the gap to
`plannedBudget`. Mockup: cake chosen 180 + venue 2763..3685 → **2943 to 3865**, ceiling 5500.

### Comparison
Up to 4 options of one category side by side; highlight the lowest total; actions choose / discard. Simulator
(detail and compare): adults/children override, default = current headcount, **never saved**.

## Tasks (`shared/tasks.ts`)
Sections: Overdue (due < today, not done), This week, Later, No due date, Done (collapsed). `assignee` = name of
an approved device's person. Suggested starters only when the list is empty (spec 7.3).

## Affinity (spec 17, `shared/groups.ts`)
Affinity is by **families**: `AffinityGroup` boxes (`name`, `order`, `position?`, `links`) with guests in them
(`Guest.groupId`), and **lines** between boxes of three kinds, `family` (relatives in another box, strongest), `friends` (strong) and
`acquaintances` (weaker).
The old levels (`affinityLevels`, `PartyTable.affinityLevel`, `EventDoc.affinityLabels`) are still read, stored and
exported, but nothing uses or shows them.

- A guest is in **at most one** box. A **family unit** (`familyUnits`: couple + children, an adult child with her
  parents, in chains; each crew member alone) shares its box: `unitGroupId` is the box of the first member,
  `familyOf` lists the unit. The app writes the whole unit (`GuestsState.setGroup`) and realigns it after pairing or
  adding a parent (`alignGroup`). Staff may be in a box (one at a time).
- Lines are **symmetric**, at most one per pair, never to the same box: `linkGroups(id, { groupId, kind | null },
  byId)` returns both docs (or `group-link-invalid`). Deleting a box drops its lines from the others
  (`unlinkGroup`); restoring it draws them again to the boxes that still exist (`relinkGroup`).
- **Closeness** (`affinityGraph(byId, hostBoxIds).closeness(a, b)`): `'same'` > `'family'` > `'friends'` > `'acquaintances'` >
  `'none'`. No box (or a deleted one) = `'none'` with everyone. Two lines on one pair (bad data): the stronger wins.
- **Hosts** (`host: true`, "hosts"): the box with a host (`hostBoxIds`) is at least `'friends'` with every
  box, with no line drawn ("linked to all"). The hosts and their family sit at a **fixed hosts table**
  (`PartyTable.forHosts`, "Hosts table"), and they **never sit alone** there (step 0). The hosts' families never
  appear under "No family". The app creates the hosts' box itself (id `hosts`, "Hosts") when no host is
  in a box; it is drawn green and cannot be deleted.
- Limits: name 1 to 60 (`MAX_GROUP_NAME`), position integers within ±100000 (`MAX_CANVAS_COORDINATE`), up to 300 lines
  per box.

## Automatic seating (`shared/seating.ts`, `autoSeat(guests, groups, tables, settings, previous?)`) — spec 20

Pure, deterministic (ties by guest `order`, then id, then the previous assignment), no button: recomputed whenever
RSVP, family links, boxes and lines, capacity, layout, wildcard mode or basis change. Only manual pins are stored
(`tableId` + `tableLocked: true`); everything else is derived on the client.

**Score** of a unit at a table: over the **distinct boxes** of the people already there, `[same, family,
friends, acquaintances]` counts, compared **lexicographically** (one box in common beats any number of family lines,
one family line beats any number of friends lines, one friends line beats any number of acquaintances). A unit **has ties** when some other attending family (pins included,
the hosts' families left out) is not `'none'` to it.

0. **Hosts first:** a unit with a `host` goes to the `forHosts` table (a stored one, else one opened as
   `auto-hosts-N`). Then that table is filled (`fillHostsTables`): units in the hosts' box; **whole boxes** that fit
   entirely (never split; first a line drawn to the hosts' box, family > friends > acquaintances, then the
   most lines to other attending boxes, then the most seats, then list order); units
   without ties (bigger first). Whoever sits there, and the table, are out of every later step.
1. Units: `familyUnits` of the attending guests (effective `declined` left out, including a child whose parents do
   not go), without their pinned members. Seats = adults + children + babies with their own chair (`needsSeat`,
   `takesSeat()`). Crew = staff with no box. **A box never splits** (`keepBoxesWhole`): while all the units of a box
   (not the hosts' own) fit one table (`defaultTableCapacity`) they become **one unit** (`families` keeps the parts);
   only a box bigger than a table is seated unit by unit. At `maxTables`, a whole box no table takes is replaced by
   its families (`hasRoomFor`) instead of going to "Without a table". A box of several units has ties (same box) even
   with no line to another box.
2. **By affinity** (units with ties): a unit beside a pinned relative sits there first (if it fits). Then repeatedly the
   **best positive** unit-table placement that fits is seated; ties: the unit's previous table, then **seed order**.
   No positive placement left → the next unit by seed order goes where nobody is close (`seedTable`). **No table
   for two:** while everyone still to seat (the waiting units plus, unless `group-only`, the units without ties) fits
   in the free seats of the open guest tables, it completes the open table with the fewest seats left that fits.
   Otherwise it opens a table: its previous table if still empty, an empty stored guest table, at `maxTables` the
   open table with the fewest seats left that fits, else a new one (`auto-guests-N`); none → "Without a table" with a
   warning.
   - **Seed order:** box with the most seats first, then the fewest ties, then the bigger unit, then list order.
3. **Improve:** each unit moves to a table with room where its score is **strictly higher** (or equal and it is its
   previous table), until nothing moves (`MAX_IMPROVEMENT_ROUNDS` = 5).
4. **No ties = wildcard** (`wildcardMode`), bigger units first: `fill-then-group` (default) fills occupied guest
   tables starting with the fewest seats left, whole unit only, the rest opens tables of their own
   (`auto-none-N`); `group-only` only tables of their own; `fill-only` leftovers → "Without a table"
   (`noRoomForWildcard`).
5. **Crew last:** staff with no box fill the `forStaff` table one by one (a stored one first, else `auto-staff-N`),
   opening another when full; no guest sits there automatically. Staff **in a box** are seated in step 2 like anyone.
   Last so guests win when `maxTables` is tight.
6. **Rearrange** (`rearrange`, the whole party at once): while one change lowers the total cost, the best one is
   made: one family, or every movable family of one box at a table as a block, moves to another occupied guest table
   with room, two of them trade tables when each fits in the other's seats, or a whole table is emptied
   (`emptyTable`: each family there, biggest first, to the free seat where it costs least). No table opens; an opened table left
   empty is dropped (`dropEmptyOpenedTables`). Hosts and staff tables, pinned guests and units beside a pinned relative
   never move; in `group-only` units without ties stay too. Cost per guest table (`tableCost`): `TABLE_COST` (100000) per occupied table (fewest
   tables first: two half-empty tables become one, strangers or not), `BOX_AT_TABLE_COST`
   (2000) per box there (a split box pays twice), `UNLINKED_PERSON_COST` (1000) per person "no link",
   `LONELY_SEAT_COST` (1500) per seat a table is short of 3 (table for two 1500, for one 3000), minus `LINE_GAIN`
   per pair of boxes (family 100, friends 10, acquaintances 1); ties: `KEEP_GAIN` per person at their previous table, then
   `MOVE_COST` per person moved. At most `MAX_REARRANGE_STEPS` (300) changes.
7. `rows` layout = **free seating** ("Free seating"): **no seating at all**: no tables, no "Without a table", no
   warnings (hosts and pins ignored). The screen shows only the people coming and the chairs they need.
8. Output: each table with occupancy, `boxIds` (the boxes seated there) and `unlinkedIds` (people whose unit has no
   box or line in common with any other family at that table; a family alone at a table is never flagged; hosts and
   staff tables are not checked), warnings (over capacity only through a pin, unit larger than a table, venue limit),
   the "Without a table" list and "what changed" (who moved).

**Worked examples** (tables of 10, `api/tests/shared/seating.spec.ts`):
- A—B and B—C linked, A—C not, room for all at one table: A, B and C sit together (C is close to B).
- Two tables: C sits where it has more lines; a friends table beats an acquaintances one; an acquaintances table beats
  no line.
- Box A splits over two tables only when it does not fit one; a unit of box A joins box A before any friend.
- Guest G with no box: fills the table with the fewest seats left (`fill-then-group`), opens its own table
  (`group-only`) or stays unseated when nothing fits (`fill-only`).
- A crew member in box X (friends with box A) sits at A's table; a crew member with no box goes to `auto-staff-1`.
- Tables of 3, A—D friends, B—C acquaintances, C (2 people)—D friends: family by family D joins C and A sits with B,
  strangers; the rearrange trades B and D, nobody is left without a line.

Required tests: the examples above; same box > family > friends > acquaintances; a couple that does not fit moves to the next
table; a child goes with the parents; an adult daughter sits with her parents and brings her partner; a child with no
parent going is not seated; hosts (and the hosts' box linking everyone) first, nobody else at their table; staff in a
box by affinity, staff without a box together last; the three wildcard modes; a pinned guest never moves and pulls
the family; `maxTables`; default vs per-table capacity; `boxIds` / `unlinkedIds`; stability with `previous`; same
input in any order → same output; `rows` seats nobody; two half-empty tables become one; a box that fits a table never splits (and splits at
`maxTables` rather than leaving people without a table); the rearrange trades families so nobody is left without a line,
avoids a table for two when it can and drops an opened table it emptied.

## Open questions (ask before coding the part they touch)
- Capacity 10 per table still to confirm (`tableCapacityConfirmed`). Decided: a baby over 6 months has their own
  chair (`Guest.needsSeat`; `infantTakesSeat` is gone); assigned or free seating is a venue setting (`tableLayout`).
- Task sections: mockup shows Overdue / Upcoming / Done; spec 7.3 has five sections. Spec wins unless told otherwise.
