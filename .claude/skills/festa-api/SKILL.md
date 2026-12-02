---
name: festa-api
description: Recipe and rules for the Birthday Planner API (Azure Functions v4 managed by Static Web Apps in api/, Azure Table Storage): adding or changing a route, device-token auth and admin-only/logged routes, the access request/approval flow, Table Storage layout, ETag read-modify-write with per-field merge and 409 conflicts, soft delete + trash, lazy cleanup, rate limits, error codes and the specs each change needs. Use whenever you touch api/src/functions, api/src/lib, api/src/shared/errors.ts or api/tests.
---

# Birthday Planner API

Spec: `docs/SPEC.md` sections 6, 8, 9. Rules here are binding; patterns come from `ysouzas/scale-tracker` (structure,
`handle`, `tables.ts`, fakes) and `ysouzas/price-tracker` (device auth, audit, activity log, trash, rate limit).

## Layout (clean architecture: dependencies point inward)
```
api/src/shared/      # DOMAIN: DTOs + pure rules, compiled by BOTH sides; no I/O, imports only from shared/
api/src/app/         # USE CASES: one function per action (approveRequest, patchGuest...), takes ports, no HTTP/SDK
api/src/lib/         # ADAPTERS: tables.ts (only module importing @azure/data-tables), auth.ts, http.ts,
                     #   rate-limit.ts, activity.ts, clock.ts (now() injectable for tests)
api/src/functions/   # DELIVERY: thin app.http handlers + guard.ts (one preInvocation hook)
api/tests/           # functions/, app/, lib/, shared/, support/ (fake-tables, fake-functions, fixtures)
```
- `shared` ← `app` ← `lib`/`functions`. A use case gets its repositories as an argument (`GuestRepo` interface in
  `app/ports.ts`, implemented in `lib/tables.ts`), so it is tested with the in-memory fake, without Functions.
- Clean code: small functions with one job, names from the domain (guest, budget, seat), no flags that switch
  behaviour, no `any`, no magic numbers (named constants), early returns, comments explain *why* only.
- The API imports shared code with relative `.js` paths (`../shared/guests.js`): tsc does not rewrite aliases.

## Every handler
```ts
app.http('updateGuest', {
  methods: ['PATCH'],
  authLevel: 'anonymous',            // auth is ours (guard.ts), never Functions keys
  route: 'guests/{id}',
  handler: async (request) => {
    const caller = callerOf(request);                       // set by the guard; throws if missing
    const id = docId(param(request, 'id'));                 // 1-64 of [A-Za-z0-9_-], else 400 invalid-id
    const patch = sanitizeGuestPatch(readObject(await readJson(request))); // shared/: whitelist + validation
    return json(200, await patchGuest(guestRepo(), id, patch, caller));    // app/ use case
  },
});
```
- Security model = `ysouzas/price-tracker` `backend/src/lib/auth.ts` + `functions/guard.ts` (opaque tokens, not JWT:
  a revoked device stops at once, nothing to forge, no signing key to leak):
  - **Deny by default**: `guard.ts` registers one `app.hook.preInvocation` around every HTTP function. Only names in
    `PUBLIC` skip the token; `ADMIN_ONLY` answers 403 `admin-only` to a `user`; `LOGGED` writes an activity line
    (refused 401/403 too). A spec asserts every registered function name is classified, so a new route cannot
    ship unreviewed.
  - Token = 32 random bytes base64url, sent in **`x-device-token`** (SWA reserves `Authorization`), max 200 chars.
    The server stores only `sha256(token)`; lookup is a point read cached 60 s per instance (max 200 entries),
    `forgetDevice` on revoke, `lastSeenAt` written at most hourly (best effort).
  - Admin key (`AUTH_ADMIN_KEY`, ≥ 32 chars, app setting only): `timingSafeEqual` on SHA-256 digests; off when the
    setting is missing or short. Accepted only by `bootstrap` and the recovery approve.
  - Caller (name, deviceId, role) comes from the token's row, never from headers or body. 401 answers carry
    `WWW-Authenticate: DeviceToken`. Error bodies never echo input or stack traces.
- Handlers: validate, call `app/`, return. No role checks inside (guard), no Table Storage calls, no business math.
- `updatedBy` / `updatedAt` / audit always from `caller` on the server; never accept them from the body.
- Errors: `fail(status, code, params?)` with a code from `shared/errors.ts` `API_ERRORS` (English text) plus its pt
  and en in `src/app/core/api-error.i18n.ts` (typed so a missing code does not compile). Never a literal message.

Access map (spec 6/9): `PUBLIC` = `createAccessRequest`, `accessRequestStatus`, `bootstrapState` (GET, `{ open }`), `bootstrapAdmin`.
`ADMIN_ONLY` = list/approve/reject requests, list/patch/revoke devices, activity, import, export, list/empty trash.
`approveAccessRequest` also accepts `x-admin-key` (recovery). `LOGGED` = request create/approve/reject,
bootstrap, revoke, role change, import, export, every DELETE, restore, empty trash, and every 401/403 on those.

## Access flow (spec 6)
- Request: client sends `{ name, deviceLabel, requestSecretHash }` (SHA-256 of 32 random bytes kept in IndexedDB).
  Server stores `Auth` row `request` / `<hash>` with an 8-char code from the look-alike-free alphabet, shown
  `XXXX-XXXX`, `expiresAt` = now + 15 min. Answer `{ requestId, code, expiresAt }`.
- Status: `{ requestSecret }` → hash → point read. Approved → create `device` / `sha256(token)` (token = 32 random
  bytes base64url), mark the request `consumed`, return `{ token, name, deviceId, label, role }` **once**. Expired,
  rejected, consumed → their status, never a token. The code alone never yields a token.
- Bootstrap: `{ name, deviceLabel, adminKey }`, constant-time compare, only while no active admin device exists.
- Token never expires; revoke = delete the device row (effective within the 1 min cache). `lastSeenAt` at most hourly.
- Rate limits (`lib/rate-limit.ts`, in memory, 429 `rate-limited` + `Retry-After`): 5 requests / 15 min per IP and
  20 / hour overall; status 1 call/s per request; bootstrap 5 / hour per IP; import 5 / hour.

## Table Storage layout (`lib/tables.ts`)
| Table | PartitionKey | RowKey | Holds |
|---|---|---|---|
| `Guests`, `Budgets`, `Tasks`, `PartyTables` | `EVENT_ID` (`party-1`) | doc id | `doc` (JSON string), `updatedAt`, `deletedAt?` |
| `Meta` | `EVENT_ID` | `event` / `trash:<uuid>` | event doc; trash copies with `expiresAt` |
| `Auth` | `device` / `request` / `log` | token hash / secret hash / uuid | auth rows, `expiresAt` on requests and logs |

- Docs are stored as one `doc` JSON property (Budget arrays would not fit flat columns; 64 KB per property — refuse
  larger with 413). `updatedAt` is a column too, for the sync filter.
- Every query stays inside one partition (`PartitionKey eq 'party-1'`); point reads by RowKey whenever possible.
- **No TTL in Table Storage: cleanup is lazy.** Reads of trash, requests and logs delete rows past `expiresAt`
  (trash 7 days, requests 15 min, logs 180 days) in the same call. HTTP triggers only (SWA Free), so no timer jobs.
- `GET sync?since=<cursor>`: per table `PartitionKey eq … and updatedAt gt cursor`, tombstones (`deletedAt`) included;
  cursor = max `updatedAt` returned (server clock, ISO). Soft-deleted docs are hard-deleted only by trash cleanup.

## Writes: ETag + per-field merge (spec 8)
Clients send `{ patch: Partial<Doc>, baseUpdatedAt }`, never a whole doc built from an old read.
```
loop up to 3:
  row = getEntity(pk, id)                       // etag
  changedSince = fields the server changed after baseUpdatedAt (keep `fieldUpdatedAt` map on the doc)
  clash = keys(patch) ∩ changedSince with a different value
  clash → 409 conflict { params: { fields, server: { field: value } } }
  next = { ...doc, ...patch, updatedAt: now, updatedBy: caller.name, fieldUpdatedAt: {...} }
  updateEntity(next, 'Replace', { etag })       // 412 → retry the loop
```
- `PUT {id}` = create by client id (upsert; resending never duplicates). `DELETE {id}` = soft delete + trash copy,
  answers `{ undoId }`. Multi-doc writes (partner, choose budget, import) touch every doc with its own ETag; a couple
  is always written on both sides or not at all (retry, then 409).
- `POST mutations/bulk`: up to 200 ops `{ opId, kind, docId, patch, baseUpdatedAt }`, applied in order; per-op result
  `applied | conflict | refused`; replaying an `opId` already applied is a no-op (remember recent opIds on the doc).

## Recipes
- **New route**: handler in `functions/`, `access` + `logged` decided, shared validation, `tables.ts` function, error
  codes (+ app translations), `ApiClient` method, `docs/SPEC.md` section 9 table, spec in `api/tests/functions/`.
- **New field**: `shared/models.ts` (ask first) → sanitize/validate in shared → merge rules → import/export
  validation (`shared/import.ts`) → app form + i18n → fixtures → specs on both sides → `docs/SPEC.md`.
- **New table call**: `lib/tables.ts` + the same behaviour in `api/tests/support/fake-tables.ts` (409 duplicate,
  404 missing, 412 stale etag, transaction limits).

## Tests (Vitest, `api/tests/`)
`vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'))` and
`vi.mock('@azure/functions', () => import('../support/fake-functions.js'))`; call the recorded handler.
Must cover: 401 / 403 per access level; request → approve → token delivered once → second status no token →
revoke → 401; expiry; rate limit; bootstrap only without admin; merge of different fields (200) and same field (409);
stale ETag retry; choose budget demotes the previous; couple symmetric; soft delete + restore; import merge/replace;
lazy cleanup. `cd api && npm run build && npm test` and root `npm run lint` before finishing.

## Never
- JWT or any self-contained token; `Authorization` header for our token; a route missing from guard.ts; `any`; a second module touching Table Storage; cross-partition queries;
  trusting client names/timestamps; secrets or real guest names in code, fixtures, logs or commits.
