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
6. A 401 stops sending and never drops the queue by itself. The interceptor then drops the token, which is a
   sign-out: the copy, queue and conflicts of that identity are cleared (a shared device never shows them to the
   next person), and a different identity's copy is wiped on open before anything is read.
7. "Refresh data" (More › This device, every device; `core/data-refresh.ts` → `Sync.reload()`) downloads the
   whole copy again with no cursor and keeps the identity, the queue and the conflicts. It sends the queue first and
   pulls the full copy only once the queue is empty (else nothing is dropped and the count is shown); offline it is
   disabled. The full answer replaces the copy in one transaction, so a failed download keeps the old one.
8. Business numbers (counts, totals, seating) are recomputed from the copy with `api/src/shared/*`; never stored.

## Storage (`core/local-db.ts`, IndexedDB via `idb`)
Stores: `docs` (key `<kind>:<id>`, kinds `guest` / `budget` / `task` / `table` / `group`, value the doc incl.
tombstones), `meta` (`cursor`, `syncedAt`, `event`, `owner`),
`queue` (ops, ordered by an autoincrement key), `conflicts`. One DB name per app (`festa`). Wrap every call in
try/catch: private mode or a full disk must degrade to "online only", never a blank screen.

Identity is NOT in IndexedDB: `core/identity.ts` keeps `{ token, name, deviceId, label, role }` in localStorage
`bp.identity` and the pending request (with its secret) in `bp.accessRequest`; the install-hint dismissal is
`birthday-planner.install-hint-dismissed`. Theme and language always follow the device, so nothing is stored for them.
An installed iOS PWA has storage separate from Safari: the access screen tells people to install first.

## State services (`core/*-state.ts`, `@Service()`, signals)
One per area (`GuestsState`, `BudgetsState`, `TasksState`, `TablesState`, `GroupsState`, `EventState`) over a
shared `Store`:
`readonly guests = computed(...)` from the docs signal, filtered by `!deletedAt`. Mutations:
```ts
async setRsvp(id: Id, rsvp: Rsvp): Promise<void> {
  await this.store.mutate('guest', id, { rsvp });   // queue + optimistic local write + kick replay
}
```
`Store.mutate(kind, id, patch)` records `{ opId, kind, docId, patch, baseUpdatedAt: current?.updatedAt ?? null, at }`.
Creating = `mutate` with every field and `baseUpdatedAt: null` (PUT). Delete = op `delete` → server soft delete;
`DocState.remove` returns the opId and the page calls `Undo.offerDelete(opId, name)`: the shell's toast region
(`core/toasts.ts`) shows "Guest A moved to the trash · Undo" for 10 s. Undo: a delete never sent is withdrawn with
`MutationQueue.withdrawDelete` (only an unsent `delete`: a sent one may be applied even if its answer was lost); an
applied one goes through `TrashState.restore(undoId)` with the undoId the queue kept from the answer
(`answerOf`, memory only, waits up to 5 s for an op in flight); otherwise a toast points to More › Trash.
Couples and deletes are ONE op on the edited guest (`{ partnerId }`, null unpairs; `delete`): the server writes the
other sides. Until it answers, `Store`'s overlay shows them with the shared rules (`core/guest-links.ts`,
`LINK_EFFECTS` per kind); never queue a second op for the partner's doc to link or unlink. The host mark and the
family box are different: the couple (and, for the box, the whole family unit) shares them, so `GuestsState.setHost`
/ `setGroup` (and pairing or adding a parent, through `alignGroup`) queue one plain `groupId` / `host` patch per doc
whose value differs.
Lines between family boxes work like couples: `GroupsState.link(id, otherId, kind | null)` queues ONE op on the
edited box with the special field `{ link: { groupId, kind } }`; the server writes both boxes, and until it answers
the `Store` overlay shows both ends (`core/group-links.ts`, `groupLinkEffects`). `core/hosts-group.ts`
(`HostsGroup`, started by the app root) creates the hosts' box once the device has synced and a host is in no box:
fixed id `HOSTS_GROUP_ID` (`hosts`, so two devices write one box), then `setGroup` for each host; tried once per
app start so a refusal never loops. `create` / `rename` are plain
puts and patches; nothing saves where a box sits (the drawing arranges itself).

## Sync (`core/sync.ts`)
- Contract: `api/src/shared/sync.ts`. One cycle = push the queue, then pull. One cycle at a time.
- Pull: `GET /api/sync?since=<cursor>` (no `since` = full copy; `full: true` replaces the copy, queued ops stay on
  top). Merge docs by `updatedAt` (newer wins), keep tombstones, store the new cursor.
- The cursor is saved with `cursorKinds` (`CURSOR_KINDS` in `core/local-db.ts`, the `DOC_KINDS` joined). A cursor from
  a version that synced fewer kinds is dropped on load, so a **new doc kind** triggers one full pull by itself (an
  incremental pull would never bring the docs of that kind written before the cursor). Adding a kind needs nothing
  else.
- Push: `POST /api/mutations` in chunks of `MAX_MUTATION_OPS` (200), in order.
- Triggers: start after sign-in, `online`, visible again, focus, 500 ms after a change, and every 30 s only while
  visible (no timer while hidden; that poll's pull is `priority: 'low'`, while first load, Refresh data, pushes and
  retries keep the default). Failure (status 0, timeout, 404 "not deployed yet", 429, 5xx): keep everything,
  retry after 2 s doubling to 60 s (minus up to 20 % jitter). Timeout 30 s per call.
- Results: `applied` → remove op, store the server doc; `conflict` → move to `conflicts` with mine/theirs per field;
  `refused` → dropped (the server's version shows again), the translated reason shown in the sync bar until
  dismissed, never resent (only `doc-busy` is kept and sent again; `event-admin-only`, an event change from a user
  device, is a permanent refusal like the others). Consecutive patches to the same doc and fields coalesce, never into an op already sent, and never an op carrying `link` (each line change is its own op).
- Access request polling: `requests/status` every 3 s, backoff to 15 s, paused while hidden, resumed on focus.

## Conflict UI (mockup board `#Offline`)
A card per conflicting field: "Guest D · dietary needs", "Your version" vs "Version by <updatedBy>", buttons
"Keep mine" (re-send the patch with the server's `updatedAt` as base) / "Use the other version" (drop mine). Different
fields never conflict (the server merges them).

## Indicator (`components/sync-bar`)
Top of every screen: `Synced` (ok pill) · `Syncing` (info) · `Offline` / `Retrying` /
`N changes waiting` (warn) · `N conflicts` (bad, opens the conflict cards) · the offline banner and "Last
synced 12 minutes ago". Uses `core/connectivity.ts` (online/visible signals) plus the result of real calls,
since `navigator.onLine` lies on iOS.

## Tests (`tests/core/*.spec.ts`, Vitest + jsdom, `fake-indexeddb`)
Queue order across kinds; optimistic copy; replay applies/conflicts/refused; 401 keeps the queue; backoff timing with
fake timers; pull merge with tombstones and cursor; "Refresh data" keeps the queue; storage failure falls back.
E2E (Playwright): offline edit → indicator → online → synced; two contexts editing the same field → conflict card.
