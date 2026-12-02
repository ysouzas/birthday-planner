---
name: festa-json
description: Turns a vendor quote (a .md made from the vendor's PDF or e-mail) or a guest list (pasted text, spreadsheet, notes) into the Birthday Planner import JSON (schemaVersion 1, docs/SPEC.md section 12) for Admin › Import a file: id rules, age groups, symmetric couples, parentIds pointing to other adults (never on staff), affinity families (groups with symmetric family / friends / acquaintances lines, guest groupId), budgets with price tiers, kids menu, staff price, VAT, extras and payments, plus validation and the privacy rules for the output file. Use whenever the user sends a quote, a proposal, a price table or a guest list, asks for "the JSON", "the import file", or wants data converted for the Import screen.
---

# Quote or guest list → import JSON

Produce the file the app's **Admin › Import a file** screen accepts, exactly as `docs/SPEC.md` section 12 and
`api/src/shared/models.ts` define it. The server validates the same rules (`api/src/shared/import.ts`), so anything
that breaks them is refused. Business meaning of each field: the `festa-rules` skill.

## Privacy first (the repo is public)

- The input and the output contain **real names, phones, e-mails and addresses**. They never go into the repository:
  not in fixtures, tests, docs, skills, commit messages, issues or screenshots.
- Write the output **outside the repo**, e.g. the session scratchpad or
  `%USERPROFILE%\Documents\birthday-planner\party-import.json`. Always name it `*-import.json` (gitignored, a safety
  net if it ever lands in the working tree). Never `git add` it.
- Do not copy the source `.md` into the repo either. The app does not keep it: only the imported data.
- In the chat answer give the file path, the counts and the warnings. Do not paste the full JSON with real data unless
  the user asks for it.
- Examples in this skill use placeholders (`Guest A`, `Venue A`); keep it that way.
- Quotes and guest lists usually arrive in Portuguese: the quoted input words below are their English meaning; match
  the meaning, not the exact words.

## Envelope

Always the full envelope, even for one budget:

```json
{
  "app": "birthday-planner",
  "schemaVersion": 1,
  "exportedAt": "2026-12-02T10:00:00.000Z",
  "event": { "id": "party-1", "name": "1st birthday", "date": null, "headcountBasis": "confirmedAndPending" },
  "guests": [],
  "budgets": [],
  "tasks": [],
  "tables": [],
  "groups": []
}
```

- `exportedAt` = now (ISO, UTC). `event.id` is always `party-1`.
- Empty arrays for what the input does not bring. Import with **Merge** (upsert by id) adds or updates only
  what is in the file; **Replace** sends everything else to the trash, so never suggest replace for a
  partial file.
- Docs carry no `eventId`, `updatedAt`, `updatedBy` or `deletedAt`: the server fills them.
- Open question: whether a merge import may omit `event` or overwrite event fields with a minimal block. Until
  `shared/import.ts` says otherwise, send the minimal block above and tell the user that event settings (date, ceiling)
  are edited in Party settings.

## Id rules

- Any string of 1 to 64 characters from `[A-Za-z0-9_-]` (`DOC_ID_PATTERN`), unique per kind in the file.
- **Stable ids:** a re-import updates by id. When regenerating a file, reuse the ids of the previous file or of an
  export (Admin › Export a backup); never renumber existing people or budgets, or the import creates duplicates.
- Conventions for new ids:
  - guests `g01`, `g02`... in list order (`g001` once there are more than 99);
  - budgets `b-<vendor-slug>-<n>` (`b-venue-a-1`, `b-venue-a-2` for option II), slug lowercase ASCII with `-`;
  - fixed items `<budgetId>-x<n>`, payments `<budgetId>-p<n>`;
  - tasks `t01`..., tables `tb01`..., affinity families `f01`, `f02`....

## Guests

```json
[
  {
    "id": "g01",
    "order": 1,
    "name": "Guest A",
    "ageGroup": "adult",
    "rsvp": "confirmed",
    "partnerId": "g02",
    "groupId": "f01"
  },
  {
    "id": "g02",
    "order": 2,
    "name": "Guest B",
    "ageGroup": "adult",
    "rsvp": "pending",
    "partnerId": "g01",
    "groupId": "f01"
  },
  {
    "id": "g03",
    "order": 3,
    "name": "Child C",
    "ageGroup": "child",
    "rsvp": "pending",
    "parentIds": ["g01", "g02"],
    "groupId": "f01"
  },
  {
    "id": "g04",
    "order": 4,
    "name": "Baby D",
    "ageGroup": "infant",
    "rsvp": "pending",
    "parentIds": ["g02"],
    "groupId": "f01"
  },
  {
    "id": "g05",
    "order": 5,
    "name": "Photographer E",
    "ageGroup": "staff",
    "rsvp": "confirmed",
    "notes": "Photography crew"
  }
]
```

- Required: `id`, `order` (1-based list position), `name` (as written, trimmed, ≤ 60 chars), `ageGroup`, `rsvp`.
  Optional: `partnerId`, `parentIds`, `groupId`, `host`, `needsSeat`, `phone`, `dietary`, `notes`. Never `tableId` / `tableLocked`
  (seating is automatic) unless the user asks to pin someone.
- `ageGroup` by age on the party date: up to 3 years `infant`, 4 to 12 `child`, 13+ `adult`; vendor crew
  (photographers, staff the venue must feed) `staff`, with no partner and no parents (a `groupId` is allowed). Age unknown
  for a child → ask; never guess between `infant` and `child` (it changes the price).
- `needsSeat: true` only on an `infant` over 6 months on the party date (own chair at the table); younger babies
  leave it out. Unknown → ask.
- `rsvp`: `confirmed` for "yes / going / confirmed / ✓", `declined` for "no / not going / ✗", otherwise `pending`.
- **Couples are symmetric:** if A has `partnerId: B`, then B has `partnerId: A`. One partner per person. A couple must
  be clear in the list ("A and B", "A + wife"); a nameless plus-one ("A + wife") becomes its own guest named after the
  link ("Wife of A") only if the user agrees; otherwise ask.
- **`parentIds`** at most 2, each pointing to another `adult` in the same file who is not the guest's partner and does
  not list the guest as its own parent. Children listed under a couple get both; under one person, that one. An adult
  son or daughter listed with their parents gets them too (they sit with that family). Never on staff (the import
  drops them with a warning).
- `groupId`: the guest's **affinity family** (a box in `groups`, see below). A whole family unit (couple, their
  children, an adult child with her parents) gets the **same** `groupId`; a guest is in at most one family. A list
  with headings by family or circle ("Dad's family", "Work friends") gives one family per heading. Not sure
  where someone belongs → leave `groupId` out (the app shows "No family") and list it in the answer.
- `affinityLevels` (old levels): still read and exported, never used. Do not write it in new files (missing = `[]`);
  keep it as is when regenerating from an export.
- `host: true` only for the hosts (usually the child's parents): close to everyone, they sit at the
  fixed hosts table. Leave it out for everyone else.
- `phone` only if the list has it, as written with country code; `dietary` for restrictions ("gluten-free").

## Affinity families (`groups`)

```json
[
  { "id": "f01", "order": 1, "name": "Family A", "links": [{ "groupId": "f02", "kind": "friends" }] },
  {
    "id": "f02",
    "order": 2,
    "name": "Family B",
    "links": [
      { "groupId": "f01", "kind": "friends" },
      { "groupId": "f03", "kind": "acquaintances" }
    ]
  },
  { "id": "f03", "order": 3, "name": "Friends C", "links": [{ "groupId": "f02", "kind": "acquaintances" }] }
]
```

- One doc per family box: `id`, `order` (1-based), `name` (≤ 60 chars), `links`; optional `position` (`{ x, y }`,
  integers within ±100000) is still accepted but ignored: leave it out, the app arranges the boxes. Optional array: missing = no families.
- **Lines are symmetric:** if f01 lists f02 as `friends`, f02 lists f01 as `friends` too (same kind); at most one line
  per pair, never to itself. `family` = relatives kept in another box (the strongest), `friends` = close (they would
  happily share a table), `acquaintances` = they know each other. No line = they do not know each other. Ask when the list does not say.
- The hosts' family needs no lines: it is linked to everyone automatically.

## Budgets (one doc per option)

A quote with "Option I" and "Option II" is **two** budgets of the same category and vendor.

```json
{
  "id": "b-venue-a-1",
  "category": "venue",
  "vendor": "Venue A",
  "title": "Served menu · Option I",
  "status": "received",
  "pricingMode": "perPerson",
  "priceTiers": [{ "fromAdults": 50, "adultPrice": 54 }],
  "childPrice": 18,
  "staffPrice": 18,
  "infantFree": true,
  "minAdults": 50,
  "fixedAmount": null,
  "fixedItems": [
    { "id": "b-venue-a-1-x1", "description": "Extra hour", "amount": 150, "optional": true, "included": false }
  ],
  "vatPercent": 15,
  "pricesIncludeVat": false,
  "payments": [
    {
      "id": "b-venue-a-1-p1",
      "description": "Deposit",
      "amount": 575,
      "dueDate": null,
      "paidAt": null,
      "isDeposit": true
    },
    {
      "id": "b-venue-a-1-p2",
      "description": "Balance",
      "amount": null,
      "dueDate": null,
      "paidAt": null,
      "isDeposit": false
    }
  ],
  "contact": { "name": "", "phone": "", "email": "", "website": "", "address": "" },
  "includes": ["Venue for 5 h", "Tables and chairs"],
  "excludes": ["Cake", "Entertainment"],
  "notes": "",
  "validUntil": "2027-01-31"
}
```

- `category`: `venue` (venue, farm estate, hall, catering with venue), `catering`, `cake` (cake and sweets), `decor`,
  `photo`, `entertainment` (entertainers, DJ), `invitations`, `favors` (party favours), `other`.
- `status`: `received` for a quote in hand, `requested` when only asked. **Never `chosen`** from an import unless the
  user says the contract is signed (one `chosen` per category). `discarded` only on request.
- `vendor` and `title` short; the option name goes in `title` ("Served menu · Option I").
- **Per person** (`pricingMode: "perPerson"`): `priceTiers` sorted by `fromAdults` ascending, at least one, no
  duplicate `fromAdults`. "50 to 79 adults: 56 €" → `{ "fromAdults": 50, "adultPrice": 56 }`; "up to 49" →
  `fromAdults: 0`; a single price with a minimum of N → one tier at N plus `minAdults: N`. `childPrice` = kids menu;
  `infantFree: true` when "free up to 3 years old". `fixedAmount: null`.
- **Fixed** (`pricingMode: "fixed"`): `fixedAmount` = the price, `priceTiers: []`, `childPrice: 0`, `minAdults: null`.
- `staffPrice`: the crew meal per person; `null` when the quote does not say (the app warns "Staff to confirm").
- **VAT:** "+ VAT" → `pricesIncludeVat: false` and `vatPercent` (e.g. 15, or the rate stated); "VAT included" →
  `pricesIncludeVat: true` and `vatPercent: 0`. Rate not stated on a "+ VAT" quote → ask.
- `fixedItems`: extras with an amount. Optional extras (extra hour, round table) `optional: true, included: false`;
  mandatory fees `optional: false, included: true`. Per-unit prices with unknown quantity: amount per unit and the unit
  in `description` ("Round table (each)"), not included.
- **Payments** are gross amounts (VAT included): "deposit of 500 + VAT" at 15 % → `575`. The last payment ("balance")
  has `amount: null` = whatever is left. `dueDate` only for a fixed date (`yyyy-MM-dd`); a relative deadline ("up
  to 72 h before") goes in `description`. `paidAt: null` unless the user says it is paid.
- `contact`: copy from the quote into the output file (real data stays outside the repo); empty strings for missing
  fields, never `null`.
- `includes` / `excludes`: short items, one per line of the quote. `validUntil` from "quote valid until".
- Money: numbers in EUR with a dot decimal, no symbol, no thousands separator. Copy prices exactly; never round.
- Values read from a messy table, or that look inconsistent, start `notes` with "To check: ..." and are listed in
  the answer so the user checks them before choosing.

## Tasks and tables (only when asked)

- Task: `{ "id": "t01", "title": "Pay the deposit", "dueDate": null, "assignee": null, "done": false, "order": 1 }`,
  optional `budgetCategory`, `notes`. `assignee` must be the name of a person with an approved device, or `null`.
- Table: `{ "id": "tb01", "name": "Table 1", "capacity": 10, "order": 1 }` (`affinityLevel` is old and unused). Usually
  not needed:
  seating is automatic.

## Ask, do not guess

Stop and ask (one short list of questions) when: a child's age is unknown, a couple or parent link is ambiguous, a
price could be per person or per group, the VAT rate is missing, two options are mixed in one table, or a name is
illegible. Never invent a value, a partner, an age or a price.

## Validate before answering

1. The JSON parses; envelope keys present; `app`, `schemaVersion: 1`.
2. Every id matches `^[A-Za-z0-9_-]{1,64}$` and is unique per kind; ids of an earlier file reused.
3. Enums valid (`ageGroup`, `rsvp`, `category`, `status`, `pricingMode`); `order` 1..N without gaps.
4. Couples symmetric and existing; nobody is their own partner; `parentIds` ≤ 2, each another `adult`, not the partner,
   no two guests each other's parents; staff has no partner or parents.
5. Every `groupId` points at a family in `groups` (else the import drops it with `import-group-ignored`); a family
   unit shares one `groupId`; every line points at another family of the file that shows the same line back with the
   same kind (`import-group-link-invalid`, `import-group-link-not-mutual`).
6. Budgets: tiers sorted, ≥ 1 in `perPerson`; amounts ≥ 0; one `amount: null` payment at most; at most one `chosen`
   per category.
7. Counts match the source: adults, paying children, infants and staff (e.g. "46 adults + 13 children + 3 babies, 2
   staff").

Run the checks with a throwaway Node script kept in the session scratchpad (never in the repo), passing the output
path as an argument. Once `api/src/shared/import.ts` exists, also run the real validator (build it with
`cd api && npm run build`), importing it from `api/dist/shared/import.js`, and fix every issue it reports.

## Answer format

- The output path, then: "N guests (A adults, C children, B babies, S staff), F families, M budgets (new /
  updated)".
- The "to check" list and any assumption made (e.g. "Option II treated as a separate budget").
- Remind: import in Admin › Import a file with **Merge with what exists**, check the summary screen, then confirm.
