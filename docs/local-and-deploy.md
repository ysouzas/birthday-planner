# Local run and deploy

How to run the app and the API on your machine, how to test, how the deploy to Azure works, how the first device
gets access, and what to do when something goes wrong. The product spec is [`SPEC.md`](SPEC.md) (sections 3, 6, 13
and 19). Skills: `run-local` and `deploy`.

## Prerequisites

- Node.js 26 (`.nvmrc`; `nvm use`). Azure runs the API on `node:22` (`public/staticwebapp.config.json`), so API code
  must not use anything newer than Node 22.
- [Azure Functions Core Tools v4](https://learn.microsoft.com/azure/azure-functions/functions-run-local) (`func`) on
  the `PATH` (`func --version` → `4.x`; without admin rights: `npm i -g azure-functions-core-tools@4`).
- Optional: [Static Web Apps CLI](https://azure.github.io/static-web-apps-cli/)
  (`npx @azure/static-web-apps-cli`) to emulate the whole Static Web App (routes, headers, CSP).
- For the Azure side only: [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) (`az`) and
  [GitHub CLI](https://cli.github.com/) (`gh`).

## Run locally

Three long-running processes, each in its own terminal (VS Code: the tasks in `.vscode/tasks.json`).

### 1. Azurite (local Table Storage)

```bash
cd api
npm install
npm run azurite
```

Runs only the Azurite table service on `http://127.0.0.1:10002`, with data in `.azurite/` at the repo root
(gitignored). Reset = stop it and delete `.azurite/`. The API creates the tables (`Guests`, `Budgets`, `Tasks`,
`PartyTables`, `Meta`, `Auth`) on first use.

### 2. API (Azure Functions on :7071)

The first time, copy the local settings (the copy is gitignored; never commit it):

```bash
cd api
cp local.settings.example.json local.settings.json
```

It already holds:

| Setting                     | Local value                            | Meaning                                     |
| --------------------------- | -------------------------------------- | ------------------------------------------- |
| `STORAGE_CONNECTION_STRING` | `UseDevelopmentStorage=true`           | Azurite                                     |
| `EVENT_ID`                  | `party-1`                              | PartitionKey of every data table            |
| `AUTH_ADMIN_KEY`            | `dev-admin-key-local-0000000000000000` | **Dev only** key for the first admin device |

Never put a real key in `local.settings.example.json`, and never use the dev key in Azure.

```bash
cd api
npm start          # cleans api/dist, runs tsc, then func start
```

Routes live under `http://localhost:7071/api/...` (SPEC section 9). Quick check once the auth routes exist:
`curl -i http://localhost:7071/api/auth/me` → `401` with `{ "error": "...", "code": "unauthorized" }`.

- A 500 mentioning `STORAGE_CONNECTION_STRING` = `local.settings.json` is missing.
- A connection error to `127.0.0.1:10002` = Azurite is not running.
- Port busy: `func start --port 7072` (and point the proxy at it on your machine only).

### 3. App (Angular on :4200)

```bash
npm install
npm start          # ng serve on http://localhost:4200
```

The app calls the API on the same origin (`/api/...`). With plain `ng serve` that needs a dev proxy
(`proxy.conf.json` forwarding `/api` to `http://localhost:7071`), added together with the first screen that calls the
API. Until then, or whenever a change touches headers, CSP, routes or the service worker, use the emulator:

### Alternative: Static Web Apps emulator (:4280)

With Azurite, the API and `ng serve` running:

```bash
npx --yes @azure/static-web-apps-cli start http://localhost:4200 --api-devserver-url http://localhost:7071
```

Serves everything on `http://localhost:4280` and applies `public/staticwebapp.config.json` (navigation fallback,
`no-cache` rules, CSP and security headers) as Azure does.

### First admin device (local)

On the access screen choose "Sou o administrador" / "I am the administrator" and paste the dev key
`dev-admin-key-local-0000000000000000`. Or with curl:

```bash
curl -s -X POST http://localhost:7071/api/auth/bootstrap -H 'content-type: application/json' \
  -d '{"name":"Example","deviceLabel":"Desktop","adminKey":"dev-admin-key-local-0000000000000000"}'
```

Send the returned token in the `x-device-token` header (never `Authorization`). A second browser profile can then ask
for access and be approved from Admin, which exercises the code flow.

### Fictitious data

Import a fixture with placeholder names (`Guest A`, `Child B`, `Venue A`) from Admin › Import a file. Never import
the real `party-import.json` into a local run whose screenshots you share.

## Tests and checks

At the repo root (lint covers the whole repo, so install `api/` first):

```bash
npm ci && (cd api && npm ci)
npm run lint
npm run format:check
npm test
npm run build
```

In the API:

```bash
cd api
npm run build
npm test
```

App specs live in `tests/`, API specs in `api/tests/` (Table Storage and Functions faked in `api/tests/support/`). CI
runs exactly these commands.

## Deploy (GitHub Actions)

Workflow: [`.github/workflows/azure-static-web-apps.yml`](../.github/workflows/azure-static-web-apps.yml).

- **Pull request to `main`:** only `check` (install app and API, lint, Prettier, app tests, app build, API build, API
  tests).
- **Push to `main`** (or **Run workflow** on `main`): `check`, then `deploy`. Deploys never overlap
  (`swa-production` concurrency group, never cancelled).
- `deploy` builds the app (`dist/birthday-planner/browser`) and the API (`api/dist`, then `npm prune --omit=dev`) and
  uploads both with `Azure/static-web-apps-deploy@v1` (`skip_app_build: true` and a no-op `api_build_command`: the
  action has no `skip_api_build` input, so Oryx still runs on `api/` but ships the prebuilt `dist/`).
- Secret: `AZURE_STATIC_WEB_APPS_API_TOKEN` (the Static Web App deployment token).
- **No PR preview environments:** they would share the production tables and app settings.
- Keep `optimization.styles.inlineCritical: false` in `angular.json`: critical-CSS inlining adds an inline script that
  the CSP (`script-src 'self'`) blocks, and the site would load without styles.

"Deploying" means getting a reviewed commit onto `main`. Pushes and merges to `main` need the owner's OK.

Follow a run:

```bash
gh run list --workflow azure-static-web-apps.yml --limit 5
gh run watch <run-id> --exit-status
gh run view <run-id> --log-failed
```

After a green deploy: the site loads with styles, no CSP errors in the console, the service worker registers, and
`GET /api/auth/me` without a token answers JSON 401 `unauthorized`.

## Azure resources

Production only, region `westeurope`, Free plan. Created once by the owner (see the `deploy` skill for the exact
commands; any `az` / `gh` command that creates or changes something needs the owner's explicit OK).

| Resource        | Name                   | Notes                                                   |
| --------------- | ---------------------- | ------------------------------------------------------- |
| Resource group  | `rg-birthday-planner`  | `westeurope`                                            |
| Storage account | `stbirthdayplanner`    | StorageV2, Standard_LRS, TLS 1.2, no public blob access |
| Static Web App  | `swa-birthday-planner` | Free, managed API in `api/`                             |

Site: <https://blue-cliff-007a9d703.3.azurestaticapps.net>

App settings of the Static Web App (`az staticwebapp appsettings list -n swa-birthday-planner -g rg-birthday-planner`
shows the names; never paste the values anywhere):

| Setting                     | Value                                                                  |
| --------------------------- | ---------------------------------------------------------------------- |
| `STORAGE_CONNECTION_STRING` | connection string of `stbirthdayplanner`, piped from `az`, never shown |
| `EVENT_ID`                  | `party-1`                                                              |
| `AUTH_ADMIN_KEY`            | random, ≥ 32 characters, shown to the owner once                       |

Cost: Static Web Apps Free is free; Table Storage LRS with a few MB is cents per month. Any other resource (Function
App, Cosmos DB, Key Vault, Blob, custom domain, Application Insights) needs the owner's OK and a cost note first.

## First access (after the first deploy)

The admin key is generated during the setup and handed to the owner **once**, privately. The owner keeps it in a
password manager. It is never written to the repo, an issue, a log, a file on disk or a chat.

1. On the iPhone, open the site in Safari, **Share › Add to Home Screen**, and open the installed app (the installed
   PWA has storage separate from Safari: asking for access in Safari would be lost).
2. On the access screen tap **"I am the administrator"**, type your name and paste `AUTH_ADMIN_KEY`. The app calls
   `POST /api/auth/bootstrap` and this device becomes the first `admin`. This works only while no active admin exists
   (403 `bootstrap-closed` after that), 5 tries per hour per IP, and every try is in the activity log.
3. **Admin › Import a file**: import the initial data file (`party-import.json`, kept outside the repo, never
   committed).
4. Every other device (desktop, partner's phone) opens the site, installs it, taps **"Ask for access"** and shows its
   code. On the admin device, **Admin › Access requests**: check that the code matches, pick the role (`admin` for
   the hosts' own devices, `user` otherwise) and approve.

## Recovery (every admin device lost)

The key still approves a pending request, from any computer with PowerShell:

1. On a new device, install the app and tap **"Ask for access"**. Keep the waiting screen open (the request expires in
   15 minutes) and note the request id it shows (open question: the waiting screen must show the `requestId`, for
   example under a "Details" toggle, because `GET auth/requests` is admin-only and accepts no admin key).
2. Run, replacing `<requestId>`:

```powershell
$api = "https://blue-cliff-007a9d703.3.azurestaticapps.net/api"
$secure = Read-Host -AsSecureString "AUTH_ADMIN_KEY"
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  Invoke-RestMethod -Method Post -Uri "$api/auth/requests/<requestId>/approve" `
    -Headers @{ "x-admin-key" = $key } -ContentType "application/json" -Body '{"role":"admin"}'
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  Remove-Variable key -ErrorAction SilentlyContinue
}
```

3. The waiting screen turns into the app within a few seconds, as an `admin`. Then, in Admin › Devices, revoke the
   lost devices.

The key is typed at the prompt, so it never lands in the shell history. If the key itself may have leaked, rotate it:
generate a new one and set `AUTH_ADMIN_KEY` again with `az staticwebapp appsettings set` (with the owner's OK);
existing device tokens keep working.

## Common failures

- **Deploy fails with a token error:** the `AZURE_STATIC_WEB_APPS_API_TOKEN` secret is missing or the token was reset.
  Read it with `az staticwebapp secrets list` and pipe it into `gh secret set` (with the owner's OK).
- **Every API call answers 500 `server-error`:** `STORAGE_CONNECTION_STRING` missing or wrong.
- **Every call answers 401 on a paired device:** the token was sent in `Authorization` (the Static Web App strips or
  replaces it). The app must send `x-device-token`.
- **Page without styles:** `inlineCritical` was turned back on.
- **Functions missing after deploy:** `api/dist` was not built, or `main` in `api/package.json`
  (`dist/functions/*.js`) changed.
- **Bootstrap answers 403:** an admin already exists. Use an admin device, or the recovery above.

## Rollback

- **Code:** `git revert <bad-commit>` on a branch, open a PR, merge to `main` with the owner's OK; the workflow
  redeploys the previous behaviour. There is no "redeploy an old run": the workflow always deploys `main`.
- **Data:** a deploy never touches data. Deleted items stay 7 days in the trash (Admin › Trash › Restore). Admin ›
  Export a backup downloads the full JSON; import it with **Replace everything** to go back to that copy (what exists
  now goes to the trash first).
- **Access:** revoke a device in Admin › Devices (effective within a minute). Lost every admin device: recovery
  above.
