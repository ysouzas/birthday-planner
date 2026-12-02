---
name: festa-sync
description: Offline-first data layer of the Birthday Planner app: the IndexedDB copy of the whole event, incremental GET sync with a cursor, the mutation queue with client UUIDs and per-field patches, replay/backoff, conflict resolution UI, the sync indicator, identity storage and 401 handling. Use whenever you touch src/app/core (local-db, store/state services, mutation-queue, sync, session/identity, api-client) or any screen that writes data.
---

# Offline and sync (app side)

Spec: `docs/SPEC.md` section 8. Server side of the same contract: the `festa-api` skill. Patterns: `scale-tracker`
(`core/local-db.ts` with `idb`, state services, `network.ts`, `sync-bar`) and `price-tracker` (offline queue, stock
queue ordering, 401 never drops work, `{ instant }` reads).

## Invariants (break none)
1. The screen always renders from the local copy first; the network only refreshes it. No spinner on a cold start
   with a copy.
2. Every user write goes to the **queue before** the API call, and the local copy is updated at once (optimistic).
3. Every created doc gets a **client UUID** (`crypto.randomUUID()`); every op an `opId`. Resending is always safe.
4. Ops send **only the changed fields** (`patch`) plus the `baseUpdatedAt` the device had. Never a full doc.
5. Replay is **in order**, one queue for everything (a confirm after an edit must stay after it).
6. A 401 **never** drops the queue: show the access screen, keep everything, replay after approval.
7. "Atualizar dados" (Settings) clears the cached copy, **never** the queue.
8. Business numbers (counts, totals, seating) are recomputed from the copy with `api/src/shared/*`; never stored.

## Storage (`core/local-db.ts`, IndexedDB via `idb`)
Stores: `docs` (key `<kind>:<id>`, value the doc incl. tombstones), `meta` (`cursor`, `syncedAt`, `event`),
`queue` (ops, ordered by an autoincrement key), `conflicts`. One DB name per app (`festa`). Wrap every call in
try/catch: private mode or a full disk must degrade to "online only", never a blank screen.

Identity is NOT in IndexedDB: `core/identity.ts` keeps `{ token, name, deviceId, label, role }` in localStorage
`bp.identity` and the pending request (with its secret) in `bp.accessRequest`; the install-hint dismissal is
`birthday-planner.install-hint-dismissed`. Theme and language always follow the device, so nothing is stored for them.
An installed iOS PWA has storage separate from Safari: the access screen tells people to install first.

## State services (`core/*-state.ts`, `@Service()`, signals)
One per area (`GuestsState`, `BudgetsState`, `TasksState`, `TablesState`, `EventState`) over a shared `Store`:
`readonly guests = computed(...)` from the docs signal, filtered by `!deletedAt`. Mutations:
```ts
async setRsvp(id: Id, rsvp: Rsvp): Promise<void> {
  await this.store.mutate('guest', id, { rsvp });   // queue + optimistic local write + kick replay
}
```
`Store.mutate(kind, id, patch)` records `{ opId, kind, docId, patch, baseUpdatedAt: current?.updatedAt ?? null, at }`.
Creating = `mutate` with every field and `baseUpdatedAt: null` (PUT). Delete = op `delete` → server soft delete;
the shell shows "Excluído · Desfazer" for 10 s (`core/undo.ts`, calls `trash/{undoId}/restore`).

## Sync (`core/sync.ts`)
- Pull: `GET /api/sync?since=<cursor>` on open, on `online`, on `visibilitychange` → visible, and every 60 s while
  visible. Merge docs by `updatedAt` (newer wins), keep tombstones, store the new cursor.
- Push: replay the queue with `POST /api/mutations/bulk` (≤ 200 ops). Triggers: open, `online`, focus, after each
  mutate (debounced 500 ms), and backoff 30 s doubling to 5 min while anything waits. One replay at a time
  (`exhaustMap`-like guard). Timeout 30 s per call.
- Results: `applied` → remove op, store the server doc; `conflict` → move to `conflicts` with mine/theirs per field;
  `refused` (4xx) → move to a failed list with the translated reason, shown in a banner until dismissed, never resent.
  Network error, 0, 502-504, timeout → keep and back off. 401 → keep, identity cleared, access screen.
- Access request polling: `requests/status` every 3 s, backoff to 15 s, paused while hidden, resumed on focus.

## Conflict UI (mockup board `#Offline`)
A card per conflicting field: "Guest D · restrição alimentar", "Sua versão" vs "Versão do <updatedBy>", buttons
"Manter a minha" (re-send the patch with the server's `updatedAt` as base) / "Usar a dele/dela" (drop mine). Different
fields never conflict (the server merges them).

## Indicator (`components/sync-bar`)
Top of every screen: `Sincronizado` (ok pill) · `Salvando…` · `Offline · N alterações` (warn) · `N conflitos` (bad,
tap opens the list) · last sync "há 12 min". Uses `core/network.ts` (online signal + a real failed call, since
`navigator.onLine` lies on iOS).

## Tests (`tests/core/*.spec.ts`, Vitest + jsdom, `fake-indexeddb`)
Queue order across kinds; optimistic copy; replay applies/conflicts/refused; 401 keeps the queue; backoff timing with
fake timers; pull merge with tombstones and cursor; "Atualizar dados" keeps the queue; storage failure falls back.
E2E (Playwright): offline edit → indicator → online → synced; two contexts editing the same field → conflict card.
