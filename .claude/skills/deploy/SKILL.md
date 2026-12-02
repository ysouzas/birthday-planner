---
name: deploy
description: Creates and checks the Azure setup of Birthday Planner (one Static Web App Free with the managed API in api/, one Table Storage account), the GitHub Actions deploy on push to main, the first admin device bootstrap, following a run with gh, and rollback. Use when asked to deploy, publish, release, set up or change Azure resources, set secrets or app settings, check or debug a failed deploy or CI run, or recover admin access.
---

# Deploy Birthday Planner

Full reference: `docs/local-and-deploy.md`. Architecture copied from `ysouzas/scale-tracker`: Angular at the repo root,
Azure Functions v4 managed by the Static Web App in `api/`, Azure Table Storage. **Production only**: no dev/staging,
no PR previews (they would share the production tables and app settings).

## Safety rule (non-negotiable)

**Never run `az` or `gh` commands that create, change or delete resources, secrets, settings, role assignments or
workflow runs without the user's explicit OK in this conversation.** One OK covers the commands it names, not later
ones. Read-only commands (`az ... show/list`, `az account show`, `gh run list/view/watch`, `gh secret list`) are fine.
Show the exact command with real names before asking. Never print a secret (connection string, deploy token,
`AUTH_ADMIN_KEY`) into the chat or a file in the repo; pipe it straight from `az` into `gh secret set` / app settings.

## Tools on this machine

- Azure CLI: per-user ZIP install in `%LOCALAPPDATA%\Programs\AzureCLI\bin` (on the user PATH; in an old shell call
  `az.cmd` by full path). Login: `az login --use-device-code` (the user types the code in a browser).
- GitHub CLI: `gh auth login --web` with the `ysouzas` account (repo `ysouzas/birthday-planner`).
- Check first: `az account show -o table`, `gh auth status`. Without a login, stop and ask the user to sign in.

## Resources (one-time setup)

Names are suggestions; confirm with the user. Region: a Static Web Apps region (`westeurope` preferred for Portugal).

```bash
RG=rg-birthday-planner; LOC=westeurope; ST=stbirthdayplanner; APP=swa-birthday-planner
az group create -n $RG -l $LOC
az storage account create -n $ST -g $RG -l $LOC --sku Standard_LRS --kind StorageV2 \
  --min-tls-version TLS1_2 --allow-blob-public-access false
az staticwebapp create -n $APP -g $RG -l $LOC --sku Free
CONN=$(az storage account show-connection-string -n $ST -g $RG --query connectionString -o tsv)
KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))")
az staticwebapp appsettings set -n $APP -g $RG --setting-names \
  STORAGE_CONNECTION_STRING="$CONN" EVENT_ID=party-1 AUTH_ADMIN_KEY="$KEY" >/dev/null
TOKEN=$(az staticwebapp secrets list -n $APP -g $RG --query properties.apiKey -o tsv)
gh secret set AZURE_STATIC_WEB_APPS_API_TOKEN --repo ysouzas/birthday-planner --body "$TOKEN"
```

- `AUTH_ADMIN_KEY` (>= 32 chars) is shown to the user **once**, privately, to store in their password manager; it is
  never committed, logged or echoed again. Rotating it = `appsettings set` again.
- Tables (`Guests`, `Budgets`, `Tasks`, `PartyTables`, `Meta`, `Auth`) are created by `api/src/lib/tables.ts` on first
  use. Cost: Storage LRS with a few MB is cents per month; Static Web Apps Free is free. Any other resource needs a
  cost justification in the PR (Function App, Cosmos, Key Vault, custom domain...).
- Verify: `az staticwebapp show -n $APP -g $RG --query defaultHostname -o tsv`, `gh secret list`.

## How deploy works

`.github/workflows/azure-static-web-apps.yml`:
- `check` (PRs and pushes): Node from `.nvmrc` (26), `npm ci` at root and in `api/`, `npm run lint`, `npm run format:check`,
  `npm test`, `npm run build`, then `api` build + tests.
- `deploy` (after `check`, push to `main` or manual run on `main`): builds app and API, then
  `Azure/static-web-apps-deploy@v1` uploads `dist/<app>/browser` + `api/` with `skip_app_build: true` and a no-op
  `api_build_command` (no `skip_api_build` input exists). Secret: `AZURE_STATIC_WEB_APPS_API_TOKEN`.
- Runtime config: `public/staticwebapp.config.json` (API `node:22`, SPA fallback excluding `/api/*`, `no-cache` for
  `index.html` / `ngsw.json` / `ngsw-worker.js`, `.webmanifest` mime, CSP `script-src 'self'` and security headers).
  Keep `optimization.styles.inlineCritical: false` in `angular.json`: critical-CSS inlining adds an inline script the
  CSP blocks (page without styles).
- "Deploying" = getting a reviewed commit onto `main`. Pushes and merges to `main` need the user's OK.

## Before pushing to main
All green locally: `npm run lint`, `npm run format:check`, `npm test`, `npm run build`,
`cd api && npm run build && npm test`. Never commit `api/local.settings.json`, `.azurite/`, `*-import.json`,
`party-*.json` (any `*-import.json`) or anything with real guest names.

## Follow a run
```bash
gh run list --workflow azure-static-web-apps.yml --limit 5
gh run watch <run-id> --exit-status
gh run view <run-id> --log-failed
```
After a green deploy: the site loads with styles, `GET /api/auth/me` without a token answers JSON 401
`unauthorized`, no CSP errors in the console, the service worker registers.

## First access (after the first deploy)
1. On the iPhone: open the site in Safari, Share › Add to Home Screen, open the installed app.
2. "I am the administrator" › paste `AUTH_ADMIN_KEY` › `POST /api/auth/bootstrap` creates the first admin device.
   Works only while no active admin exists (403 after), 5 tries/hour per IP, logged.
3. Admin › Import a file: the initial data file (`party-import.json`, never committed).
4. Other devices ask for access; approve them in Admin (desktop as `admin`, others as `user`).

Recovery (every admin device lost): approve a pending request with the key, from PowerShell:
```powershell
$api = "https://<host>/api"; $key = Read-Host -AsSecureString "AUTH_ADMIN_KEY"
$plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($key))
Invoke-RestMethod -Method Post -Uri "$api/auth/requests/<requestId>/approve" -Headers @{ "x-admin-key" = $plain } `
  -ContentType "application/json" -Body '{"role":"admin"}'
```

## Common failures
- Deploy auth/token error: secret missing or token reset → `secrets list` + `gh secret set` again (with OK).
- Every API call 500 `server-error`: `STORAGE_CONNECTION_STRING` missing/wrong (`az staticwebapp appsettings list`).
- Every call 401 although paired: the token header was stripped; the app must send `x-device-token`, never
  `Authorization` (the Static Web App reserves it for its own auth).
- Page without styles: `inlineCritical` turned back on.
- Functions missing after deploy: `api/dist` not built, or `api/package.json` `main` (`dist/functions/*.js`) changed.
- Bootstrap 403: an admin already exists → use an admin device, or the recovery above.

## Rollback
`git revert <bad-commit>` on a branch, PR, merge to `main` (with OK); the workflow redeploys. Deploys never restore
data: deleted items stay 7 days in the trash; Admin › Export a backup is the full JSON backup.
