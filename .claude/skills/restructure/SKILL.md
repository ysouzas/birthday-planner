---
name: restructure
description: Guarded structural cleanup of the codebase (or one area): map how the code really depends on itself, list every tangle (hidden coupling, rules living in the wrong layer, duplicated logic, dead code, pass-through wrappers, one-off special cases), get the plan approved, then fix it in small verified commits without changing behaviour. Manual only — run it when the user types /restructure, optionally with an area (e.g. `/restructure api/src/lib` or `/restructure seating`).
disable-model-invocation: true
argument-hint: "[area or concern, e.g. 'api', 'src/app/core', 'budgets', 'offline queue']"
---

# Restructure

Goal: the next change in this codebase should land in **one obvious place**, be cheap to review and hard to break
silently. This is a cleanup with brakes, not a rewrite: behaviour stays the same, the user approves the plan, and the
work stops at a fixed point.

Scope = the argument if given, else the whole repo. Say the scope in one line before starting.

## 0. Preflight (all must pass, else stop and say why)

1. **Security first:** run the `security-audit` skill in guidance mode on the scope. A real finding is reported to
   the user and fixed (or explicitly deferred by them) before any restructuring.
2. Clean working tree and a new branch `restructure/<scope>-<yyyy-mm-dd>`; never on `main`.
3. Baseline green and recorded: `npm run lint`, `npm run format:check`, `npm test`, `npm run build`,
   `cd api && npm run build && npm test` (and `npm run e2e` when it exists). A red baseline is fixed or reported
   first: restructuring on top of failures hides breakage.
4. Ask the user two questions with `AskUserQuestion` and do only what they pick:
   - remove comments that only repeat the code? (keep every comment that explains *why*)
   - review weak tests? (tests are **never** deleted without the user approving each one by name)

## 1. Map (read-only)

- Read `CLAUDE.md`, `docs/SPEC.md` and the `festa-*` skills: they define where things belong.
- Build a small import graph with a throwaway script in the session scratchpad (not in the repo): file → imports,
  flag cycles, upward imports (`shared/` importing app or API code), and modules everyone imports.
- Skeleton view: exported names and signatures per file, bodies elided, to see the shape without reading everything.
- Git history as evidence: files that always change together (`git log --name-only`), hot spots, recent reverts.
- For a big scope, give read-only `Explore` agents one folder each and ask for the inventory below, not file dumps.

## 2. Inventory (still read-only)

List every problem as `file:line — kind — one-line why it hurts`. Kinds:

| Kind | Looks like |
|---|---|
| Misplaced rule | business math in a component, handler or `tables.ts` instead of `api/src/shared/`; a role check inside a handler instead of the `functions/guard.ts` sets; Table Storage calls outside `lib/tables.ts`; visible text outside `*.i18n.ts`; hex colours in components |
| Duplicate truth | the same rule, constant, enum or DTO written twice (app and API, two screens) |
| Hidden coupling | modules that must change together without importing each other (string keys, matching shapes, order assumptions) |
| Needless coupling | an import only for one constant or type; a cycle; a core module that knows about a page |
| Dead weight | unused exports, files, flags, config, params; abstractions with one implementation "for later" |
| Pass-through | wrappers, services or helpers that only forward a call |
| Special case | `if (id === ...)`, branches for one record, copy-paste variants that differ by one value |
| Leaky state | signals or caches mutated from several places; subscriptions without `takeUntilDestroyed` |

Then group the items into **clusters** that share one root cause.

## 3. Plan and approval gate

For each cluster write a decision-log entry:
```
### C3 — seating rules split between tables.page.ts and shared/tables.ts
Problems: #7, #9, #12
Decision: move capacity + infant-seat logic into autoSeat(); page only renders the result
Why: one place for seating rules (SPEC 20); the page had a second copy that drifted
Risk / check: tables.spec.ts Guest D case + new spec for infantTakesSeat=false
Behaviour change: none
```
Keep the log in the session scratchpad and show the plan to the user. **Do not edit code until the user approves the
plan** (they may drop or reorder clusters). Anything that would change behaviour is not part of the cleanup: list it
separately as "found while restructuring" for the user to decide.

## 4. Apply

- One cluster per commit, smallest first, each with a message naming the cluster (`refactor(tables): C3 ...`).
- After every cluster: lint + the affected test suites; the full baseline every 3 clusters and at the end. A red run
  is fixed inside that cluster or the cluster is reverted — never carried forward.
- Tests change only to follow moved code (imports, names) or to add coverage for what moved; weak tests are touched
  only per the user's answer in step 0, one by one.
- Never touch, without asking: `public/staticwebapp.config.json` (CSP, headers), `.github/workflows/`, auth code
  (`lib/auth.ts`, `handle` access rules), the import/export format, `api/src/shared/models.ts` shapes, secrets or
  settings files.
- Update `CLAUDE.md`, `docs/SPEC.md` and the `festa-*` skills when a rule's home moves.

## 5. Verify (bounded)

1. Full baseline again, compared with step 0: same tests pass (plus new ones), build output still works.
2. A fresh review agent that did not write the code reads the diff (`git diff main...HEAD`) against the plan and the
   inventory: missed items, behaviour changes, new tangles. Then `security-audit` in guidance mode on the diff.
3. Fix what they find, then repeat step 5 **at most twice**. Whatever is left goes to a "next time" list for the user.

## Done when

- Each rule from the spec lives in one module, and the place for a typical change is obvious.
- Imports point one way: pages → components/core → `@shared`; API functions → lib → shared; no cycles.
- No special cases or wrappers left in the inventory without a written reason.
- Baseline green, behaviour unchanged, plan items all applied or explicitly dropped by the user.

## Report to the user

Short: scope, clusters applied (one line each), what was left and why, test counts before/after, branch name.
Never push, merge or open a PR without the user's OK.
