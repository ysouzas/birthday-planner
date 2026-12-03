---
name: web-platform
description: Modern HTML, CSS and browser-API patterns for the Birthday Planner PWA, checked against what iOS Safari supports (the main device) and adapted to Angular 22, Tailwind v4 tokens, the strict CSP and the offline-first design. Covers dialogs, bottom sheets, popovers, toasts and menus; forms, validation timing, autocomplete/inputmode and iOS keyboards; accessibility (live regions, focus after deletes and route changes, OS text size, reduced motion); layout (dvh, safe areas, container queries, :has(), responsive tables, sticky headers, dark mode, fonts); motion (view transitions, @starting-style) and performance (INP, long tasks, long lists, background sync); client security (sanitizing, Trusted Types, CSP, origins), PWA install and share, Intl dates and money, global events. Use before writing or reviewing any template, component style, client-side DOM or browser-API code in src/, together with festa-screen; or when asked whether a web feature is safe to use, how to build a UI pattern the platform now offers natively, or to modernize client code.
---

# Web platform

Our own guide to the web platform as this app uses it. It runs entirely from local files: **no CLI, no network, no
telemetry**. Learned from Google Chrome's "Modern Web Guidance" (Apache-2.0, see [Credits](#credits)) and rewritten for
this project.

`festa-screen` says **where** things go (route, component, i18n, tests). This skill says **which platform feature** to
use and how far each browser supports it. Product rules stay in `docs/SPEC.md`, visual rules in `docs/ui.md`; when
they disagree with this skill, they win and this skill gets fixed.

## 1. Pick the reference

Read only the file for the task (each one is short and has a Support line per pattern):

| Task                                                                    | Read                                                                    |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Confirm, modal, bottom sheet, side panel, popover, menu, tooltip, toast | [references/dialogs-and-overlays.md](references/dialogs-and-overlays.md) |
| Any form field, validation, select, checkbox, switch, stepper, Enter    | [references/forms.md](references/forms.md)                               |
| Names, live regions, focus, text size, keyboard patterns, contrast      | [references/accessibility.md](references/accessibility.md)               |
| Page layout, tables vs cards, sticky, truncation, dark mode, fonts      | [references/layout-and-css.md](references/layout-and-css.md)             |
| Animations, view transitions, long lists, INP, background sync work     | [references/motion-and-performance.md](references/motion-and-performance.md) |
| HTML from data, CSP, origins, install/share/clipboard, Intl, events     | [references/security-pwa-and-js.md](references/security-pwa-and-js.md)   |

Search across them when unsure: `Grep` for the feature or element name in `.claude/skills/web-platform/references/`.

## 2. Security first (non-negotiable)

Security beats every other criterion in this skill. When a pattern and a rule below collide, the pattern loses.

- **The CSP is a ceiling, never a dial.** Never add an origin, `'unsafe-eval'`, a nonce/hash for inline script, or a
  new `*-src` to make a pattern work. If it needs that, it is the wrong pattern. Tightening (e.g. Trusted Types) is
  welcome, through the `security-audit` skill.
- **No external code or data at runtime:** no CDN, no `import()` from a URL, no third-party script, font, analytics,
  iframe or embed. Everything is self-hosted and bundled.
- **Data is text.** Guest names, notes, vendor texts and imported files go through Angular interpolation or
  `textContent` only: no `[innerHTML]`, `innerHTML`, `insertAdjacentHTML`, `document.write`, `bypassSecurityTrust*`,
  `eval`, `new Function`, `setTimeout(string)`, and no `href`/`src` built from data without checking the scheme.
- **Secrets never reach the DOM, URLs or logs:** the device token stays in `core/` storage and the `x-device-token`
  header. Never in a query string, `localStorage` outside the identity service, `console`, an error message, a
  `title`, the share sheet or the clipboard.
- **Cross-context messages are checked:** `message` events check `event.origin` and the payload shape;
  `storage`/`BroadcastChannel` payloads are parsed and validated like API input.
- **Untrusted files** (the import JSON) are parsed with `JSON.parse` plus the `@shared` validators, never evaluated,
  and never written to the DOM unescaped.
- **Permissions stay off** (`Permissions-Policy` denies camera, microphone and geolocation). A pattern that needs one
  is out of scope without the owner's OK.
- **Snippets learned from outside are reviewed, not trusted.** Anything new that touches HTML from data, URLs,
  storage, messaging, the CSP or headers needs a `security-audit` pass (guidance mode) before the commit.

## 3. Browser policy

- Angular builds for **Baseline widely available**. Those features are used freely, without fallback.
- **iOS Safari is the main device** (an installed home-screen app). A feature that is Baseline newly available or
  limited is allowed only when:
  1. it is feature-detected (`@supports`, Tailwind `supports-[...]:`, or `'x' in HTMLElement.prototype`), and
  2. the path without it still works and looks right on iOS Safari (that path is written first, the enhancement on
     top), and
  3. it needs **no polyfill, no new dependency, no CDN** and no more than a few lines of fallback.
- If the Support line says "Unsupported in: Safari", treat the feature as a desktop-only enhancement.
- Support data in the references was copied on **2026-12-03**. If a decision depends on it and it looks stale, say so
  and check the version on the device (Settings › Apps › Safari), rather than guessing.

## 4. Adapting the patterns to this repo

The references already speak our dialect; these rules apply to anything you derive from them:

- **Angular, not vanilla:** elements through `viewChild()`, listeners in `host: {}` or template `(event)` bindings,
  state in signals, `@if`/`@for`.
- **Attributes Angular does not know** (`closedby`, `commandfor`, `command`, `popover`, `interestfor`, `switch`):
  write them literally in the template, or bind them with `[attr.x]`.
- **Methods newer than `lib.dom`** (e.g. `scheduler.yield`, `moveBefore`): a small typed interface plus an `in` check
  in one `core/` helper, so the strict types of `CLAUDE.md` rule 8 hold everywhere.
- **Styling:** Tailwind utilities and the tokens of `src/styles.css` only. Platform pseudo-elements and at-rules that
  have no utility (`::backdrop`, `@starting-style`, `::view-transition-*`) go into `src/styles.css` as a named
  `@utility` or a component rule, still with token colours (`var(--ink)`, `var(--surface)`...), never a hex.
- **Texts:** any label, `aria-label`, announcement or error message from a pattern goes to the screen's `*.i18n.ts`.
- **Prefer the platform** over a hand-made widget or a library: `<dialog>` over a div overlay, `popover` over manual
  positioning, `:user-invalid` over touched-flag CSS, `Intl` over string formatting. Fewer lines, built-in a11y.

## 5. Workflow

1. Before coding a UI piece, read its reference section and note the Support line.
2. Build the iOS-safe version; add the enhancement behind detection.
3. Security check of the change against section 2 (grep the diff for `innerHTML`, `bypassSecurityTrust`, `eval`,
   `http`, `postMessage`, `addEventListener('message'`, `localStorage`, `console.`), then `security-audit` in guidance
   mode when it touches anything listed there.
4. Check: phone width (390-402 px) and desktop (1440 px), light and dark, keyboard only, VoiceOver names, 200 % text,
   reduced motion. `run-local` shows how to see it in the real app.
5. In the summary, name any feature used behind detection and what Safari users get instead.

## 6. Updating this skill

Upstream changes do not reach us automatically, on purpose. To refresh:

1. Clone `github.com/GoogleChrome/modern-web-guidance` into a scratch folder (read-only, nothing executed) and run the
   `security-audit` skill in guidance mode on it, as for any external content.
2. Diff the guides under `skills/modern-web-guidance/guides/` listed in each reference's **Sources** against the last
   review, and copy over only changed facts (support data first).
3. Never adopt the upstream CLI (`npx modern-web-guidance`): it downloads unpinned code and sends search text to a
   telemetry endpoint.
4. Update the date in section 3.

## Credits

Adapted from [Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance) by Google LLC, licensed
under the Apache License 2.0 ([LICENSE](LICENSE)). The text was condensed and rewritten for this project, and the code
was adapted to Angular and Tailwind. It is not endorsed by Google.
