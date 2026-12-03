/** The service worker script Angular registers (app.config.ts). */
export const SERVICE_WORKER_SCRIPT = 'ngsw-worker.js';

/**
 * A Web Worker the build bundles (`new Worker(new URL('./x.worker', import.meta.url))` becomes `worker-<HASH>.js` at the
 * root of the app's own origin): the Affinity layout runs in one.
 */
const WORKER_CHUNK = /^\/worker-[A-Z0-9]+\.js$/;

/**
 * The only script URLs the default policy lets through: exactly the service worker script, or a bundled worker chunk
 * on this origin (no query, no fragment). `script-src` / `worker-src 'self'` already allow nothing else to run; this
 * keeps an injected string from reaching a script sink with any other URL.
 */
export function isAllowedScriptUrl(input: string, origin: string): boolean {
  if (input === SERVICE_WORKER_SCRIPT) {
    return true;
  }
  // "?" and "#" are refused even when empty (the parsed URL would drop them).
  if (input.includes('?') || input.includes('#')) {
    return false;
  }
  try {
    const url = new URL(input, origin);
    return url.origin === origin && WORKER_CHUNK.test(url.pathname);
  } catch {
    return false;
  }
}

/** The rules of our default policy: script URLs only. */
interface ScriptUrlRules {
  createScriptURL(input: string): string | null;
}

/**
 * The part of `window.trustedTypes` we use. It is not in TypeScript's DOM lib yet, and `@types/trusted-types` would
 * be a new dependency.
 */
interface TrustedTypesFactory {
  createPolicy(name: string, rules: ScriptUrlRules): unknown;
}

function isTrustedTypesFactory(value: unknown): value is TrustedTypesFactory {
  return (
    typeof value === 'object' && value !== null && 'createPolicy' in value && typeof value.createPolicy === 'function'
  );
}

/**
 * Creates the Trusted Types `default` policy before Angular starts. `@angular/service-worker` registers its worker
 * with a plain string, and `serviceWorker.register()` is a Trusted Types sink: under `require-trusted-types-for
 * 'script'` that string goes through this policy, which accepts exactly that script and the bundled worker chunks
 * (`new Worker()` is a sink too), nothing else. There is
 * no `createHTML` or `createScript`, so every other sink still rejects plain strings. Returns whether the policy was
 * created.
 */
export function installTrustedTypesPolicy(target: object = window, origin = location.origin): boolean {
  if (!('trustedTypes' in target) || !isTrustedTypesFactory(target.trustedTypes)) {
    return false; // no Trusted Types in this browser: the CSP and the no-sink rule still hold
  }
  try {
    target.trustedTypes.createPolicy('default', {
      createScriptURL: input => (isAllowedScriptUrl(input, origin) ? input : null),
    });
    return true;
  } catch {
    // A CSP that does not allow the name throws here: the app must still start (the worker then fails on its own).
    return false;
  }
}
