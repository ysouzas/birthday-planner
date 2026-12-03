/** The service worker script Angular registers (app.config.ts): the only script URL the default policy lets through. */
export const SERVICE_WORKER_SCRIPT = 'ngsw-worker.js';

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
 * 'script'` that string goes through this policy, which accepts exactly the worker script and nothing else. There is
 * no `createHTML` or `createScript`, so every other sink still rejects plain strings. Returns whether the policy was
 * created.
 */
export function installTrustedTypesPolicy(target: object = window): boolean {
  if (!('trustedTypes' in target) || !isTrustedTypesFactory(target.trustedTypes)) {
    return false; // no Trusted Types in this browser: the CSP and the no-sink rule still hold
  }
  try {
    target.trustedTypes.createPolicy('default', {
      createScriptURL: input => (input === SERVICE_WORKER_SCRIPT ? input : null),
    });
    return true;
  } catch {
    // A CSP that does not allow the name throws here: the app must still start (the worker then fails on its own).
    return false;
  }
}
