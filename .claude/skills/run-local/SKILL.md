---
name: run-local
description: Starts Birthday Planner locally (Azurite tables, the Azure Functions host in api/, the Angular dev server or `swa start`), connects a first admin device with the dev admin key, seeds fictitious data and checks it works on phone and desktop sizes. Use when asked to run, start, serve, preview or smoke-test the app or the API, or when a change must be seen working in the real app rather than only in tests.
---

# Run Birthday Planner locally

Full reference: `docs/local-and-deploy.md`. Repo root: `c:\Users\Yago_\Repos\birthday-planner`.

Needs Node.js 26 (`.nvmrc`, via nvm) and Azure Functions Core Tools v4 (`func --version` → `4.x`; install without admin:
`npm i -g azure-functions-core-tools@4 --unsafe-perm true`). Each process below is long-running: start it with
`run_in_background` and wait for its ready line, never a foreground `sleep`.

## 1. Azurite (Table Storage)
```bash
cd api && npm install && npm run azurite
```
Ready when `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:10002/devstoreaccount1/Tables` prints any code
(usually 403). Data in `.azurite/` at the repo root (gitignored). Reset = stop it and delete `.azurite/`.

## 2. Functions host (API on :7071)
First time: `cd api && cp local.settings.example.json local.settings.json` (gitignored). It holds
`STORAGE_CONNECTION_STRING=UseDevelopmentStorage=true`, `EVENT_ID=party-1` and
`AUTH_ADMIN_KEY=dev-admin-key-local-0000000000000000` (dev only, never a real key).
```bash
cd api && npm start          # clean dist, tsc, func start
```
Ready when the log lists the functions. Check: `curl -i http://localhost:7071/api/auth/me` → `401` with
`{ "error": "...", "code": "unauthorized" }`. A 500 with `STORAGE_CONNECTION_STRING` in the log = missing
`local.settings.json`; a connection error to 127.0.0.1:10002 = Azurite not running. Port busy: `func start --port 7072`
and a local-only change of `proxy.conf.json` (never commit it).

## 3. App
```bash
npm install && npm start                      # http://localhost:4200, proxy /api -> :7071
npx --yes @azure/static-web-apps-cli start    # or: :4280, applies staticwebapp.config.json (fallback, CSP, headers)
```
Use `swa start` whenever a change touches headers, CSP, routes or the service worker.

## 4. First admin device (local)
On the access screen: "Sou o administrador", paste the dev key from `local.settings.json`. Or by curl:
```bash
curl -s -X POST http://localhost:7071/api/auth/bootstrap -H 'content-type: application/json' \
  -d '{"name":"Exemplo","deviceLabel":"Desktop","adminKey":"dev-admin-key-local-0000000000000000"}'
```
Then send the returned token as `x-device-token` (never `Authorization`). A second browser profile asks for access and
is approved from Admin, which exercises the code flow.

## 5. Seed fictitious data
Admin › Importar with a fixture JSON from `api/tests/support/fixtures.ts` (placeholder names: `Convidado A`,
`Criança B`, `Fornecedor Exemplo`). Never import the real `party-import.json` into a local run whose
screenshots you share.

## 6. Check it works
1. Phone size (390×844 and the iPhone 16 Pro 402×874) and desktop (1440×900), light and dark.
2. Convidados: totals, a family group, confirm a parent and see the child's effective status change.
3. Orçamentos: a per-person budget with tiers; move the simulator and see the total follow `festa-rules`.
4. Offline: DevTools offline, edit a guest, the indicator shows "Offline · 1 alteração"; back online it syncs.
5. Reload: data shows at once from IndexedDB, then refreshes.
With Playwright MCP tools available, drive these steps and take screenshots as evidence; compare against the
matching board of `docs/mockups.html` (`#Main`, `#Orcamentos`, ...).

## Rules
- Placeholders only in fixtures, screenshots and commits; real names live only in the gitignored import file.
- Never commit `api/local.settings.json`, `.azurite/`, or a machine-only `proxy.conf.json` change.
- Stop the background processes when done unless the user wants them running.
