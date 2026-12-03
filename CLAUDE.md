# Birthday Planner

PWA to plan a 1st birthday party ("1st birthday"): guests with RSVP, couples and children, vendor budgets with
price tiers and a simulator, tasks, automatic table seating, and an admin area that approves devices. Used on an
iPhone and a desktop, synced through the cloud, and usable offline.

`docs/SPEC.md` is the source of truth. Where it and the mockups disagree, the spec wins. UI rules:
`docs/ui.md`. Local run and deploy: `docs/local-and-deploy.md`.

## Stack

- **App:** Angular 22 at the repo root (standalone, signals, control flow, no SSR), Tailwind CSS v4 via PostCSS,
  IndexedDB for the offline copy, `@angular/service-worker`.
- **API:** Azure Functions v4, Node/TypeScript ESM in `api/`, HTTP triggers only, **managed by the Static Web App**
  (no separate Function App).
- **Data:** Azure Table Storage (LRS): `Guests`, `Budgets`, `Tasks`, `PartyTables`, `AffinityGroups`, `Meta`, `Auth`.
  PartitionKey = `EVENT_ID` (`party-1`), the doc as one `doc` JSON column, created by the API on first use. No TTL in
  Table Storage: expired rows are cleaned lazily on read.
- **Hosting:** one Azure Static Web App Free in `westeurope`. One workflow deploys on push to `main`.
- **Node 26** (`.nvmrc`) locally and in CI; the API runtime on Azure is `node:22` (`staticwebapp.config.json`).

## Layout (dependencies point inward)

```
api/src/shared/     # DOMAIN: models.ts, auth.ts, errors.ts (+ guests, groups, budgets, seating, tasks, import, sync).
                    #   Pure, no I/O, imports only from shared/. Compiled by BOTH sides (`@shared/*` in the app).
api/src/app/        # USE CASES: one function per action, takes ports (interfaces), no HTTP, no SDK.
api/src/lib/        # ADAPTERS: tables.ts (the ONLY module importing @azure/data-tables), auth.ts, http.ts,
                    #   rate-limit.ts, activity.ts, clock.ts.
api/src/functions/  # DELIVERY: thin app.http handlers + guard.ts (one preInvocation hook).
src/app/core/       # services (@Service()): i18n, api-client, local-db, store, sync, mutation-queue, identity...
src/app/components/ # reusable UI pieces (sync-bar, pills, segmented control...).
src/app/pages/      # one folder per screen: <name>.ts + .html + <name>.i18n.ts, lazy-loaded by app.routes.ts.
src/app/shell/      # frame: tab bar on phones, sidebar on desktop.
tests/  api/tests/  # Vitest specs (app / API), never next to the source.
```

- `shared` ← `app` ← `lib` / `functions`. A handler validates, calls a use case, returns. No business math, role
  checks or Table Storage calls in handlers or components.
- App aliases: `@shared/*`, `@core/*`, `@components/*`, `@pages/*` (siblings stay relative). The API imports shared
  code with relative `.js` paths (tsc does not rewrite aliases).
- Pages → components / core → `@shared`. Core never knows a page.

## Commands

```
npm run lint            # ESLint for src/, api/src/, tests/, api/tests/ (needs api/node_modules installed)
npm run format:check    # Prettier (npm run format to fix)
npm test                # ng test --watch=false (Vitest + jsdom), specs in tests/
npm run build           # production build -> dist/birthday-planner/browser
npm start               # ng serve on :4200
cd api && npm run build # tsc -> api/dist
cd api && npm test      # vitest run, specs in api/tests/
cd api && npm run azurite   # Azurite tables on :10002, data in .azurite/
cd api && npm start     # clean + tsc + func start on :7071 (copy local.settings.example.json first)
```

Run lint, format check, both test suites and the build before finishing any change.

## Conventions

1. **English** in code, comments, docs (all Markdown, the spec included), commit messages and test names. The only
   Portuguese allowed is the `pt` column of the `*.i18n.ts` tables (and test assertions checking the Portuguese UI).
2. **Angular 22:** services with `@Service()`, state in signals (`signal`, `computed`, `linkedSignal`, `resource`),
   built-in control flow (`@if`, `@for`, `@switch`), standalone components, `inject()`. Only APIs that exist in the
   installed versions.
3. **Separate `import type` lines.** Never inline `{ a, type B }` (lint enforces it).
4. **Styling:** Tailwind utilities with the tokens from `src/styles.css` only (`bg-canvas`, `text-ink`, `pill-ok`,
   `card`...). Never a hex colour or inline `style` in a component. Colour means status only (ok / warn / bad).
5. **i18n:** every visible text lives in the screen's `*.i18n.ts` table with **pt and en** side by side (shared ones
   in `core/common.i18n.ts`), so a missing translation does not compile. Language and theme always follow the device:
   no in-app switch. API errors are codes from `shared/errors.ts`, translated in the app.
6. **English names:** routes, file names, stored defaults and static files (`index.html`, the manifest) are English;
   visible text comes only from the i18n tables.
7. **Tests:** one spec per service, component, use case and shared module, in `tests/` (app) or `api/tests/` (API).
   Table Storage and Functions are faked (`api/tests/support/`).
8. Clean code: small functions with one job, domain names, no `any`, no `!`, no magic numbers, early returns, comments
   explain _why_.

## Security (non-negotiable)

- Device access: opaque random tokens (32 bytes, base64url), stored only as SHA-256 hashes. **Not JWT.**
- Token in the **`x-device-token`** header. **Never** the `Authorization` header (the Static Web App reserves it).
- `functions/guard.ts` is deny-by-default: every function name is in exactly one of `PUBLIC`, `ADMIN_ONLY` or the
  default (token required); `LOGGED` adds an activity line. A spec fails if a function is not classified.
- `AUTH_ADMIN_KEY` lives only in the app settings and the owner's password manager. Never in the repo, a log, a
  fixture, a commit or the chat.
- `updatedBy` / `updatedAt` / audit always from the token on the server, never from the body.
- Never commit secrets, `api/local.settings.json`, `.azurite/`, or any `*-import.json` / `party-*.json`.
- Run the **`security-audit`** skill (guidance mode) before adopting external content, before commits that touch
  auth, the guard, headers/CSP or the workflow, and before any deploy.

## Privacy (the repo is public)

- **No real personal data anywhere in the repo**: no names of the child, guests, partners or vendors, no phones,
  emails or addresses. Not in code, fixtures, tests, docs, screenshots or commit messages.
- Placeholders only: app "Birthday Planner" / "1st birthday", event `party-1`, guests "Guest A", vendor "Venue A" (the
  `pt` column and its tests use their Portuguese twins).
- Real data lives only in the import file (`party-import.json`), kept outside the repo or gitignored, never committed.
- Before every commit, grep the diff for real names you have seen in the sources and remove them.

## Cost

- Free tier only: Static Web Apps Free + Table Storage LRS (cents per month). Region `westeurope`.
- **No new Azure resource** (Function App, Cosmos, Key Vault, Blob, custom domain, Application Insights...) without
  asking first and a cost note.
- Every query stays inside one partition; point reads by RowKey whenever possible.

## Git

- Small commits, one per area, conventional English messages (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, `ci:`,
  `refactor:`).
- Never run `az` / `gh` commands that create or change resources, secrets or runs without the owner's explicit OK.
- Pushes and merges to `main` deploy to production: only with the owner's OK.

## Which skill for what

| Task                                                                   | Skill                                    |
| ---------------------------------------------------------------------- | ---------------------------------------- |
| Counts, totals, price tiers, VAT, payments, seating, `api/src/shared/` | `festa-rules`                            |
| Routes, guard, auth flow, Table Storage, ETag merge, `api/`            | `festa-api`                              |
| IndexedDB copy, sync, mutation queue, conflicts, `src/app/core`        | `festa-sync`                             |
| A new or changed screen (route, component, i18n, layout, a11y)         | `festa-screen`                           |
| Vendor quote `.md` or guest list → import JSON                         | `festa-json`                             |
| Run or smoke-test locally                                              | `run-local`                              |
| Azure setup, deploy, CI, bootstrap, recovery, rollback                 | `deploy`                                 |
| Structural cleanup (manual, `/restructure`)                            | `restructure`                            |
| Security questions and reviews                                         | `security-audit`                         |
| Angular APIs and patterns                                              | `angular-developer`                      |
| HTML/CSS/browser APIs, iOS Safari support, dialogs, forms, a11y, PWA   | `web-platform`                           |
| Visual design and UI review                                            | `ui-ux-pro-max`, `web-design-guidelines` |

## Working style

- Smallest change that solves the task. If a requirement is ambiguous or conflicts with the spec, ask one short
  question. Open questions are listed in `docs/SPEC.md` section 16: ask before coding the part they touch.
- Ask before changing `api/src/shared/models.ts` shapes or the import/export format (spec section 12).
- Keep `docs/SPEC.md`, this file and the skills accurate when you change what they describe.
