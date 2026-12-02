# Birthday Planner

PWA to plan a 1st birthday party ("Festa de 1 ano"), used on a phone and a desktop by the hosts. Data lives in the
cloud, syncs between devices and keeps working offline. Portuguese and English, light and dark, always following the
device.

## What it does

- **Guests:** RSVP per person, adults / children / infants / vendor staff, couples, children linked to their parents
  (a child counts only when a parent goes), affinity levels, totals that work as filters, CSV export.
- **Budgets:** several options per category, per-person prices with tiers by number of adults, kids menu, staff meals,
  VAT, extras, payments ("whatever is left"), a simulator, side-by-side comparison, one chosen option per category and
  the party total (chosen + ranges).
- **Tasks:** checklist with due date, assignee and sections by deadline.
- **Tables:** always-automatic seating by affinity level, keeping couples and children together; pin by hand.
- **Admin:** approve devices that ask for access (with a code), roles, revoke, activity log, trash, import/export JSON.

No passwords and no external accounts: each device asks for access and an admin approves it.

## Stack

- **App:** Angular 22 (standalone, signals), Tailwind CSS v4, IndexedDB offline copy, service worker.
- **API:** Azure Functions v4 (Node, TypeScript, ESM) in `api/`, managed by Azure Static Web Apps.
- **Data:** Azure Table Storage (LRS), one partition per event.
- **Hosting:** Azure Static Web Apps Free, deployed by GitHub Actions on every push to `main`.

## Quick start

Needs Node.js 26 (`.nvmrc`) and Azure Functions Core Tools v4 (`func`). In three terminals:

```bash
# 1. Local Table Storage (Azurite)
cd api && npm install && npm run azurite

# 2. API on http://localhost:7071
cd api && cp local.settings.example.json local.settings.json && npm start

# 3. App on http://localhost:4200
npm install && npm start
```

Checks: `npm run lint`, `npm run format:check`, `npm test`, `npm run build` at the root, and
`npm run build && npm test` in `api/`.

## How it fits together

```
App (src/)                       ── /api/... + x-device-token ──▶  API (api/src/functions)
  pages → components / core                                          guard.ts → use cases (app/)
  IndexedDB copy + mutation queue                                    lib/tables.ts
                                                                             │
        both compile api/src/shared/                                         ▼
        (models, rules, error codes)                                 Azure Table Storage
```

## Docs

- [`docs/SPEC.md`](docs/SPEC.md): product spec (Portuguese), the source of truth.
- [`docs/ui.md`](docs/ui.md): tokens, layout, i18n and screens.
- [`docs/local-and-deploy.md`](docs/local-and-deploy.md): local run, tests, deploy, first access, recovery, rollback.
- [`CLAUDE.md`](CLAUDE.md): binding rules for contributors and coding agents.

## Privacy

This repository is public. It never contains real guest, family or vendor data: fixtures and docs use placeholders
(`Convidado A`, `Espaço A`). The real data is imported in the app from a file that is never committed.
