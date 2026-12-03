# Client security, PWA and platform JS

Client-side rules for Birthday Planner: how untrusted text reaches the DOM, how far the CSP can be tightened, what
we check on cross-context messages, what stays out of logs and URLs, how the app is installed on iOS and desktop,
and which platform JS (Intl, timestamps, global events) we use. Read it before touching `src/index.html`,
`public/staticwebapp.config.json`, `public/manifest.webmanifest`, `ngsw-config.json`, any `src/app/core` service that
listens to `window`/`document`, or any formatting of dates and money. The API is out of scope (see `festa-api`).

## Part 1 - Security and privacy

### Untrusted text in templates
- **Use:** Angular interpolation `{{ }}` and property bindings. Angular escapes interpolation and sanitizes URL
  bindings (`[href]`, `[src]`), so guest names, notes and vendor fields shown as text need nothing extra. Style
  bindings are not sanitized: never bind a style value that comes from data (use token classes instead).
- **Support:** Angular framework behaviour (not a platform feature); works everywhere the app runs.
- **Do / Don't:**
  - Show every user-typed value as text. We never render user HTML: notes and descriptions are plain text.
  - Never use these sinks anywhere in `src/`: `innerHTML` / `outerHTML` / `[innerHTML]`, `document.write`, `eval`,
    `new Function`, string `setTimeout`, and the `DomSanitizer.bypassSecurityTrust*` family. A grep for them must
    stay empty.
  - Build DOM only through templates; in the rare service that must create nodes (`core/file-save.ts` makes a
    download link) use `createElement` + `textContent`/properties, and `replaceChildren()` to clear.
  - Links from data: only `http:`/`https:` become links (`budget-view.ts` already filters); always
    `target="_blank" rel="noopener noreferrer"`.
- **Angular:**
  ```html
  @if (safeUrl(); as url) {
    <a [href]="url" target="_blank" rel="noopener noreferrer" class="text-accent underline">{{ t('website') }}</a>
  } @else {
    <span class="text-muted">{{ vendor().website }}</span>
  }
  ```
- **Fallback:** none needed. If rich text is ever requested, ask first: the only acceptable path is the native
  `Element.setHTML()` (Sanitizer API: limited availability, Chrome 146, Edge 146, Firefox 148, **unsupported in
  Safari**), so on the iPhone the content must stay plain text.

### Trusted Types
- **Use:** CSP `require-trusted-types-for 'script'` so any string written to a DOM XSS sink throws.
- **Support:** Baseline newly available since 2026-02-24. Chrome 83, Edge 83, Firefox 148, Safari 26 (Sep 2025).
- **Do / Don't:**
  - Angular supports it: its sanitizer goes through a policy named `angular`. List only that name in
    `trusted-types`. (The bundle also carries Angular's identity "bypass" policy for the resource-URL path; it stays
    unlisted, so it can never be created.)
  - The esbuild application builder loads lazy routes with native `import()`, which is not a sink, so the
    `angular#bundler` policy from older webpack setups is not needed.
  - Known blocker to check first: `@angular/service-worker` calls `navigator.serviceWorker.register('ngsw-worker.js')`
    with a plain string. Where `register()` is a Trusted Types sink this would throw and the app would lose
    offline support. Prove it in report-only before enforcing.
  - Rollout, step 1 (done): `globalHeaders` carries `Content-Security-Policy-Report-Only: require-trusted-types-for
    'script'; trusted-types angular default`. Step 2: open every screen on desktop Chrome and on the iPhone
    (Safari 26+) and read the console. Enforce only when it is clean, including after a service-worker update.
  - Our only policy is `default` (`core/trusted-types.ts`, created first in `main.ts`). It has `createScriptURL`
    alone and accepts exactly `SERVICE_WORKER_SCRIPT` (`ngsw-worker.js`, the same constant `provideServiceWorker`
    gets), `null` for anything else. Never give it `createHTML` or `createScript`.
- **Angular:** no code in components; the header in `public/staticwebapp.config.json` plus the default policy.
- **Fallback:** browsers without Trusted Types ignore the directive; the CSP and the no-sink rule above still hold.

### CSP: where we stand and what may be added
- **Use:** the enforced header in `public/staticwebapp.config.json` (`globalHeaders`).
- **Support:** CSP Level 2/3 directives below are widely supported; not stated per directive in the guides.
- **Current:** `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;
  font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none';
  base-uri 'self'; form-action 'self'; object-src 'none'`, plus `nosniff`, `Referrer-Policy: no-referrer`,
  `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`,
  a `Permissions-Policy` denying camera, microphone, geolocation, payment, usb, serial, hid, bluetooth, midi,
  accelerometer, gyroscope, magnetometer, display-capture and browsing-topics (`web-share` keeps its default:
  `core/file-save.ts` uses it), HSTS, and the Trusted Types report-only header above.
- **Do / Don't:**
  - `script-src 'self'` is right for us: the built `index.html` has one external module script and no inline
    script, and the origin serves no user-controlled JS (`/api` returns JSON with `nosniff`). Nonces need a
    per-response server render we do not have; hashes are not needed with zero inline scripts.
  - Keep `inlineCritical: false` in `angular.json`: critical-CSS inlining adds an inline handler the CSP blocks.
  - `base-uri 'self'` stays (the guide suggests `'none'`, but `index.html` has `<base href="/">`).
  - Added, each only tightening: `X-Frame-Options: DENY` (pairs with `frame-ancestors 'none'` for old clients),
    COOP `same-origin` (no OAuth/payment popups exist), CORP `same-origin`, and the wider `Permissions-Policy`
    (recognised names only; never deny `web-share`). Still to come: enforcing `require-trusted-types-for` as above.
  - Skip cross-origin isolation (COEP): we do not use `SharedArrayBuffer`.
  - Any header change: run `security-audit` first, test locally with `swa start`, deploy only with the owner's OK.
- **Fallback:** headers a browser does not know are ignored; nothing to degrade.

### Messages between contexts (storage, BroadcastChannel, postMessage)
- **Use:** the `storage` event (identity follows sign-in/out across tabs in `core/identity.ts`).
- **Support:** `storage` and `BroadcastChannel` are same-origin by construction. The `Origin` API is limited
  availability (Chrome 145, Edge 145, Safari 26.5; unsupported in Firefox).
- **Do / Don't:**
  - Same-origin channels need no origin check, but the payload is still untrusted: parse as `unknown` and
    validate the shape before use (as `readIdentity()` does). React only to our own keys; treat `key === null`
    (storage cleared) as "re-read everything".
  - We use no `window.postMessage`. If an embed or popup ever appears: compare `event.origin` with strict
    equality against a constant, reject `'null'`, never `startsWith`/`includes`/regex on origins, and always pass
    an explicit target origin when sending.
  - Service-worker messages are handled inside `@angular/service-worker` (`SwUpdate`); do not add raw listeners.
- **Fallback:** for any future URL check, `new URL(candidate).origin === location.origin` with `'null'` rejected
  works on every browser; the `Origin` API is optional sugar.

### Subresource integrity and outbound connections
- **Use:** nothing. SRI only matters for third-party files; we self-host every script, style, font and icon.
- **Support:** SRI on `<script>`/`<link>` is widely available. `Connection-Allowlist` header: limited availability
  (Chrome 152, Edge 152; unsupported in Firefox and Safari).
- **Do / Don't:**
  - Never add a third-party script, stylesheet, font or image. If one is ever approved, it must be a pinned,
    versioned file with `integrity="sha384-..."`, `crossorigin="anonymous"` and a hash computed at build time.
  - `connect-src 'self'` already limits `fetch` to our origin; the service worker is same-origin too.
  - Do not add `Connection-Allowlist` yet: it also blocks top-level navigations (vendor website links) and all
    redirects by default, and it does nothing on the iPhone.
- **Fallback:** CSP is the control on Safari.

### Privacy rules for the client
- **Use:** data minimisation by default; the repo is public and real data lives only in Table Storage.
- **Support:** not applicable.
- **Do / Don't:**
  - No third-party scripts, analytics, fonts, embeds or share SDKs. Sharing goes through `navigator.share`.
  - No fingerprinting: no canvas/audio/font probing, no device enumeration. The default device label
    (`core/device-label.ts`) is deliberately coarse ("iPhone", "Mac") and editable; keep it that way.
  - Prefer feature detection to user-agent parsing for capabilities; UA is used only for that coarse label and the
    iOS install tip, never sent anywhere else.
  - Keep out of URLs: tokens, request secrets, names, phones, emails. Routes carry opaque ids at most; the token
    travels only in `x-device-token`.
  - Keep out of logs: `console.*` may log error objects and codes, never a doc, a guest, a token or a request body.
  - The device token sits in `localStorage` by design (the SWA reserves `Authorization`, no cookies). That makes
    the CSP and the no-sink rule the real protection: any XSS could read it.
  - Sign-out clears the identity keys and the IndexedDB copy on the client. Do not send `Clear-Site-Data` from the
    API: `"storage"` would also wipe unsent queued changes and `"cache"` the offline shell.

## Part 2 - PWA

### Install flow: iOS vs desktop Chromium
- **Use:** iOS Safari: Share > Add to Home Screen (our dismissible tip, `core/install-hint.ts`). Desktop Chromium:
  the browser's own install button in the address bar.
- **Support:** Web app manifest: limited availability, Chrome 53, Edge 79, Safari 17, Safari iOS 15.4;
  unsupported in Firefox. `beforeinstallprompt`: Chrome 76, Edge 79; **unsupported in Firefox and Safari**.
  `navigator.install()` and `<install>`: not natively supported by any major browser yet.
- **Do / Don't:**
  - Never show an install button that cannot work. On iOS show the text tip; elsewhere show nothing unless a
    `beforeinstallprompt` was captured.
  - If a desktop button is added: capture `beforeinstallprompt`, `preventDefault()`, reveal the button, call
    `prompt()` directly in the click handler, clear the single-use event before awaiting `userChoice`, then hide.
  - Do not imitate a browser-owned install control; no step-by-step screenshots per browser.
  - Installation is an enhancement: every feature works in a plain tab.
- **Angular:**
  ```ts
  @Service()
  export class InstallPrompt {
    private readonly deferred = signal<BeforeInstallPromptLike | null>(null);
    readonly available = computed(() => this.deferred() !== null);
    constructor() {
      const capture = (event: Event): void => {
        if (!isInstallPrompt(event)) {
          return;
        }
        event.preventDefault();
        this.deferred.set(event);
      };
      const controller = new AbortController();
      window.addEventListener('beforeinstallprompt', capture, { signal: controller.signal });
      inject(DestroyRef).onDestroy(() => controller.abort());
    }
  }
  ```
  `BeforeInstallPromptLike` is our own interface (`prompt()`, `userChoice`) with a type guard `isInstallPrompt`
  (checks `'prompt' in event`), because the DOM typings do not include the event.
- **Fallback:** Safari and Firefox: no button; the iOS tip covers the main device.

### Manifest fields and theme colour
- **Use:** `public/manifest.webmanifest` with a stable `id: "/"`, `start_url`, `scope`, `display: "standalone"`,
  192/512 PNG icons plus a maskable 512, served as `application/manifest+json` with `no-cache`.
- **Support:** as above (Safari iOS 15.4+ reads the manifest; iOS still uses `apple-touch-icon` for the tile, which
  is why `index.html` keeps it).
- **Do / Don't:**
  - Never change `id`, `start_url` or the manifest URL: the `id` is the installed app's identity.
  - `theme-color` lives in `index.html` as two `<meta name="theme-color" media="(prefers-color-scheme: ...)">` tags
    so the status bar follows the device theme; the manifest `theme_color`/`background_color` match the dark
    canvas token. When a token changes in `src/styles.css`, update these static files in the same commit (they are
    the only place a colour literal is allowed, because the browser reads them before any CSS).
  - Keep `manifest-src 'self'` and the manifest in the service-worker `app` asset group.
- **Fallback:** without manifest support the app is a normal website.

### Display-mode detection
- **Use:** `matchMedia('(display-mode: standalone)')`, plus iOS's `navigator.standalone`.
- **Support:** not stated in the guides.
- **Do / Don't:**
  - Feature-detect the iOS property with `in` instead of a cast:
    ```ts
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      ('standalone' in navigator && navigator.standalone === true);
    ```
  - Use it only to hide the install tip; never to change features or layout (CSS safe areas handle the chrome).
- **Fallback:** both false means "in a tab": show the tip on iOS only.

### Keeping the origin stable
- **Use:** stay on the one Static Web App hostname.
- **Support:** Web app origin migration (`migrate_from` / `migrate_to`): limited availability, Chrome 149, Edge 149;
  **unsupported in Firefox and Safari**.
- **Do / Don't:**
  - A new origin means a new app on the iPhone: IndexedDB, `localStorage` (the device token) and the pending queue
    do not move. Every device would have to be re-approved, and unsynced changes on the old origin would be lost.
  - Migration needs same-site origins; the default `*.azurestaticapps.net` hostname and a custom domain are not
    same-site, and a custom domain is a new resource that needs the owner's OK.
  - If a move is ever approved: sync every device first, then show a banner on the old origin pointing to the new
    one; do not rely on `migrate_from` (it does nothing on iOS).
- **Fallback:** manual reinstall plus re-approval.

### Share sheet and clipboard
- **Use:** `navigator.share({ files })` for exports on touch devices, a download link elsewhere
  (`core/file-save.ts`); `navigator.clipboard.writeText()` for copy buttons.
- **Support:** Async Clipboard `writeText`: Baseline widely available since 2020-03-24 (Chrome 66, Edge 79,
  Firefox 63, Safari 13.1, Safari iOS 13.4); secure contexts only. Web Share: not stated in the guides.
- **Do / Don't:**
  - Detect with `typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })`; call `share()`
    inside the click handler with no network call before it (iOS drops the user activation).
  - `AbortError` from `share()` means the person closed the sheet: not an error, no toast.
  - Clipboard: `await navigator.clipboard.writeText(text)` in a `try`; show and announce both success and failure
    (an `aria-live="polite"` status with i18n text), because the write can be refused.
  - Never copy or share a token, a request secret or a full backup without the person's explicit action.
- **Fallback:** share unavailable: download. Clipboard refused: keep the value selectable as text.

## Part 3 - Platform JS

### Intl for dates, numbers, money, relative time and lists
- **Use:** `Intl.DateTimeFormat`, `Intl.NumberFormat` (`style: 'currency', currency: 'EUR'`; `style: 'unit'`),
  `Intl.RelativeTimeFormat` (`numeric: 'auto'`), `Intl.ListFormat` (`type: 'conjunction'`), always with
  `I18n.locale()` (`pt-BR` / `en-GB`).
- **Support:** not stated in the guides (all are long-standing Intl APIs supported by Safari).
- **Do / Don't:**
  - Never build a date, amount or list with string concatenation or manual padding for display.
  - Cache formatters per locale+options (as `budget-view.ts` does); build them in a `computed()` from
    `i18n.locale()` so a `languagechange` re-renders. Lists shown to people go through `listText(locale, items)`
    (`core/list-format.ts`), never `.join(', ')`; sorted names use `localeCompare(other, locale)`.
  - Money is euros everywhere; the `@shared` rules compute, Intl only formats.
  - Date-only values (`yyyy-MM-dd`) are calendar dates, not instants: format them with `timeZone: 'UTC'` on a
    UTC-built `Date`, and compute "today" from local fields (`todayIso` in `core/local-date.ts`, the only copy), so nobody west of UTC sees the day before.
- **Fallback:** none needed.

### Temporal and calendar systems
- **Use:** not yet. `Temporal` (`PlainDate`, `Instant`, `ZonedDateTime`) is the future replacement for the
  date-only and timestamp handling above.
- **Support:** Temporal: limited availability, Chrome 144, Edge 144, Firefox 139; **unsupported in Safari**.
- **Do / Don't:**
  - Do not use `Temporal` in shipped code until Safari supports it; our rules forbid shipping a substitute.
  - When it lands in Safari: `Temporal.PlainDate` for party, due and payment dates; compare with
    `PlainDate.compare()` / `.equals()`, never strings; `.add()` with `overflow: 'constrain'` for month steps.
  - Calendar systems: the party is in one place and both languages use the Gregorian calendar, so we format in
    the locale's default calendar only and never assume a different `-u-ca-` calendar.
- **Fallback:** the Safari path is the current one: ISO strings + `Date` + `Intl` as in the Intl section.

### Ordering events: sequence numbers, not clocks
- **Use:** the IndexedDB auto-increment `seq` orders the mutation queue (`core/mutation-queue.ts`); `at`
  (`new Date().toISOString()`) is only a display label; the server's `updatedAt` decides conflicts.
- **Support:** `performance.now()`/`timeOrigin`: not stated in the guides. The guide notes browsers clamp clock
  resolution (Spectre mitigation), so sub-millisecond wall-clock values are not available on the client.
- **Do / Don't:**
  - Never sort queue entries, conflicts or activity by `at` or `Date.now()`: two edits in the same millisecond
    collide, and the device clock can jump (manual change, NTP, time zone).
  - `performance.timeOrigin + performance.now()` is monotonic only within one page load; it restarts per tab,
    reload and worker and drifts from wall time, so it cannot order events across reloads or devices. Use it only
    to measure durations inside one session (backoff, timing).
  - Cross-device order is the server's job (ETag + `updatedAt`); the client never invents an order from its clock.
  - Elapsed-time labels ("2 min ago") use a `now` signal ticking on an interval, compared with server timestamps.
- **Fallback:** none needed.

### Global events with AbortController cleanup
- **Use:** one `@Service()` per concern owns each global listener (`online`/`offline`/`focus`/`visibilitychange` in
  `core/connectivity.ts`, `storage` in `core/identity.ts`, `languagechange` in `core/i18n.ts`, `matchMedia`
  `change` in `core/viewport.ts`) and exposes signals.
- **Support:** `addEventListener(..., { signal })` and `AbortSignal.timeout()`: not stated in the guides; both
  are in Safari.
- **Do / Don't:**
  - Register with one `AbortController` per service and abort it in `DestroyRef.onDestroy`, instead of pairing
    every `addEventListener` with a hand-written `removeEventListener`.
  - Components never touch `window`/`document` listeners; they read the service signals.
  - `navigator.onLine` is a hint only (iOS reports true on a dead Wi-Fi): trust failed calls, use `online`,
    `visible` and `focus` as reasons to retry now.
  - Use `visibilitychange` (hidden) to flush and pause polling; never `unload`/`beforeunload` (unreliable on iOS).
  - Bound network waits with `AbortSignal.timeout(ms)` (named constant), combined with a user cancel via
    `AbortSignal.any([...])`; `TimeoutError` and `AbortError` are different names.
- **Angular:**
  ```ts
  constructor() {
    const controller = new AbortController();
    const { signal } = controller;
    window.addEventListener('online', () => this.markOnline(), { signal });
    window.addEventListener('offline', () => this.onlineState.set(false), { signal });
    document.addEventListener('visibilitychange', () => this.followVisibility(), { signal });
    inject(DestroyRef).onDestroy(() => controller.abort());
  }
  ```
- **Fallback:** none needed.

## Sources
- security/security.md
- security/sanitize-untrusted-html.md
- security/trusted-types.md
- security/validate-origins.md
- security/secure-external-subresources.md
- security/restrict-outbound-connections.md
- privacy/privacy.md
- pwa/install-web-app.md
- pwa/migrate-web-app-origin.md
- ui-components/copy-button.md (clipboard part)
- js/js.md
- js/support-global-calendar-systems.md
- js/sort-high-precision-timestamps.md
- js/coordinate-global-events.md (note: it covers Temporal time zones, not DOM events)
- js/capture-location-agnostic-data.md
