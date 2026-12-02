---
name: festa-api
description: Recipe and rules for the Birthday Planner API (Azure Functions v4 managed by Static Web Apps in api/, Azure Table Storage): adding or changing a route, device-token auth and admin-only/logged routes, the access request/approval flow, Table Storage layout, ETag read-modify-write with per-field merge and 409 conflicts, soft delete + trash, lazy cleanup, rate limits, error codes and the specs each change needs. Use whenever you touch api/src/functions, api/src/lib, api/src/shared/errors.ts or api/tests.
---

# Birthday Planner API

Spec: `docs/SPEC.md` sections 6, 8, 9. Rules here are binding; patterns come from `ysouzas/scale-tracker` (structure,
`handle`, `tables.ts`, fakes) and `ysouzas/price-tracker` (device auth, audit, activity log, trash, rate limit).

## Layout
```
api/src/shared/      # DTOs + pure rules, compiled by BOTH sides; imports only from shared/ (relative .js paths)
api/src/functions/   # thin handlers: auth, guests, budgets, tasks, tables, event, sync, mutations, trash, admin
api/src/lib/http.ts  # json / fail / HttpError / readJson / readObject / param / handle (auth + error boundary)
api/src/lib/auth.ts  # token hashing, device lookup (1 min cache), admin key (constant-time), caller
api/src/lib/tables.ts# ALL Table Storage access; nothing else imports @azure/data-tables
api/src/lib/audit.ts, rate-limit.ts
api/tests/           # functions/, lib/, shared/, support/ (fake-tables, fake-functions, fixtures)
```
The API imports shared code with relative `.js` paths (`../shared/guests.js`): tsc does not rewrite aliases.

## Every handler
```ts
app.http('updateGuest', {
  methods: ['PATCH'],
  authLevel: 'anonymous',            // auth is ours, never Functions keys
  route: 'guests/{id}',
  handler: handle({ access: 'user', logged: false }, async (request, caller) => {
    const id = docId(param(request, 'id'));                 // 1-64 of [A-Za-z0-9_-], else 400 invalid-id
    const body = readObject(await readJson(request));       // 413 / 400 handled inside
    const patch = sanitizeGuestPatch(body);                 // shared/: whitelist + validation, Issue on error
    const result = await patchDoc('Guests', id, patch.fields, patch.baseUpdatedAt, caller);
    return json(200, result);
  }),
});
```
- `handle({ access, logged }, fn)`: `access` is **required** (`'public' | 'user' | 'admin'`) so no route can forget it.
  It reads the token from the **`x-device-token`** header (the Static Web App reserves `Authorization` for its own
  auth), answers 401 `unauthorized` / 403 `admin-only`, writes an activity line when `logged` (refused calls too), turns
  `HttpError` into `{ error, code, params? }` and anything else into 500 `server-error` without details.
- Handlers: validate, call `lib/`, return. No role checks inside, no Table Storage calls, no business math (shared/).
- `updatedBy` / `updatedAt` / audit always from `caller` on the server; never accept them from the body.
- Errors: `fail(status, code, params?)` with a code from `shared/errors.ts` `API_ERRORS` (English text) plus its pt
  and en in `src/app/core/api-error.i18n.ts` (typed so a missing code does not compile). Never a literal message.

Access map (spec 6/9): `public` = `POST auth/requests`, `POST auth/requests/status`, `POST auth/bootstrap`.
`admin` = list/approve/reject requests, list/patch/revoke devices, activity, import, export, list/empty trash.
`POST auth/requests/{id}/approve` also accepts `x-admin-key` (recovery). `logged` = request create/approve/reject,
bootstrap, revoke, role change, import, export, every DELETE, restore, empty trash, and every 401/403 on those.

## Access flow (spec 6)
- Request: client sends `{ name, deviceLabel, requestSecretHash }` (SHA-256 of 32 random bytes kept in IndexedDB).
  Server stores `Auth` row `request` / `<hash>` with an 8-char code from the look-alike-free alphabet, shown
  `XXXX-XXXX`, `expiresAt` = now + 15 min. Answer `{ requestId, code, expiresAt }`.
- Status: `{ requestSecret }` → hash → point read. Approved → create `device` / `sha256(token)` (token = 32 random
  bytes base64url), mark the request `consumed`, return `{ token, name, deviceId, label, role }` **once**. Expired,
  rejected, consumed → their status, never a token. The code alone never yields a token.
- Bootstrap: `{ name, deviceName, adminKey }`, constant-time compare, only while no active admin device exists.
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
- `Authorization` header for our token; `any`; a second module touching Table Storage; cross-partition queries;
  trusting client names/timestamps; secrets or real guest names in code, fixtures, logs or commits.
