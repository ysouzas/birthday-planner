/**
 * Throttle for the routes open without a token. Kept in memory, per instance: enough for a family app on one or two
 * instances, and free (no extra Azure resource). The overall limits are the real guard, as addresses can be faked.
 */
import { now } from './clock.js';
import { fail } from './http.js';

export interface Rule {
  /** Calls allowed per key inside the window. */
  limit: number;
  windowMs: number;
}

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;

export const RULES = {
  /** Access requests per client address. */
  requestPerIp: { limit: 5, windowMs: 15 * MINUTE_MS },
  /** Access requests from everyone together. */
  requestTotal: { limit: 20, windowMs: HOUR_MS },
  /** Status checks per request (the app polls every 3 s or slower). */
  requestStatus: { limit: 1, windowMs: SECOND_MS },
  /** Bootstrap attempts per client address. */
  bootstrapPerIp: { limit: 5, windowMs: HOUR_MS },
  /** Bootstrap attempts from everyone together (addresses can be faked). */
  bootstrapTotal: { limit: 30, windowMs: HOUR_MS },
  /**
   * Activity lines written for calls without a valid token (refused 401s, public routes): enough to see an attack,
   * never an unbounded stream of writes from anyone on the internet.
   */
  anonymousLogPerIp: { limit: 20, windowMs: HOUR_MS },
  anonymousLogTotal: { limit: 100, windowMs: HOUR_MS },
  /** Imports that write (each one reads and may rewrite the whole event). */
  importWrite: { limit: 5, windowMs: HOUR_MS },
  /** Dry runs, shown before each confirmed import: read only, so a looser limit. */
  importPreview: { limit: 30, windowMs: HOUR_MS },
} satisfies Record<string, Rule>;
export type RuleName = keyof typeof RULES;

/** Above this many keys, keys with no call left inside their window are dropped. */
const SWEEP_ABOVE = 5_000;
/** Keys are clipped so a client cannot grow the memory with long values. */
const MAX_KEY_LENGTH = 100;

/** Times of the calls still inside the window, by `rule|key`. */
const calls = new Map<string, { windowMs: number; times: number[] }>();

function recent(slot: string, rule: Rule, at: number): number[] {
  return (calls.get(slot)?.times ?? []).filter(time => at - time < rule.windowMs);
}

function sweep(at: number): void {
  if (calls.size <= SWEEP_ABOVE) {
    return;
  }
  for (const [slot, entry] of calls) {
    if (entry.times.every(time => at - time >= entry.windowMs)) {
      calls.delete(slot);
    }
  }
}

type Check = [RuleName, string];

/**
 * Counts one call against every `[rule, key]` given, unless one of them is used up: then nothing is counted and the
 * answer is the wait in ms until the oldest call leaves the fullest window. Null when the call was counted.
 */
function take(checks: Check[]): number | null {
  const at = now();
  sweep(at);
  const slots = checks.map(([name, key]) => {
    const rule: Rule = RULES[name];
    const slot = `${name}|${key.slice(0, MAX_KEY_LENGTH)}`;
    return { slot, rule, times: recent(slot, rule, at) };
  });
  const waits = slots
    .filter(({ rule, times }) => times.length >= rule.limit)
    .map(({ rule, times }) => (times[0] ?? at) + rule.windowMs - at);
  if (waits.length) {
    return Math.max(...waits);
  }
  for (const { slot, rule, times } of slots) {
    calls.set(slot, { windowMs: rule.windowMs, times: [...times, at] });
  }
  return null;
}

/** Counts the call, or ends it with 429 `rate-limited` and `Retry-After` when a limit is used up. */
export function throttle(...checks: Check[]): void {
  const wait = take(checks);
  if (wait !== null) {
    const seconds = Math.max(1, Math.ceil(wait / SECOND_MS));
    fail(429, 'rate-limited', { seconds }, { 'Retry-After': String(seconds) });
  }
}

/** Counts the call and answers true, or answers false when a limit is used up (for work that may be skipped). */
export const allow = (...checks: Check[]): boolean => take(checks) === null;

/** Tests only: forgets every call. */
export function resetThrottle(): void {
  calls.clear();
}
