/**
 * Device tokens and the admin key (docs/SPEC.md section 6). Tokens are opaque: 32 random bytes, stored only as their
 * SHA-256, so a revoked device stops at once (nothing self-contained to forge or to expire).
 */
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';

import {
  ACCESS_CODE_ALPHABET,
  ACCESS_CODE_LENGTH,
  ADMIN_KEY_HEADER,
  MAX_SECRET_LENGTH,
  SECRET_BYTES,
  TOKEN_HEADER,
} from '../shared/auth.js';
import { now, nowIso } from './clock.js';
import { findDevice, touchDevice } from './tables.js';

import type { AdminKey, Caller, Secrets, TokenCache } from '../app/access/ports.js';

import type { HttpRequest } from '@azure/functions';

/** The caller of the recovery route when it holds the admin key instead of a device token. */
export const ADMIN_KEY_CALLER: Caller = { name: 'Admin key', deviceId: '', label: ADMIN_KEY_HEADER, role: 'admin' };

/** The admin key must be long enough not to be guessed (an app setting, never in the repo). */
export const MIN_ADMIN_KEY_LENGTH = 32;
/** A checked token is trusted this long on one instance: a revoked device may keep working that long elsewhere. */
export const CACHE_MS = 60_000;
export const MAX_CACHED = 200;
/** `lastSeenAt` is written at most this often per device, so most calls cost one point read and no write. */
export const TOUCH_EVERY_MS = 60 * 60_000;

// ---------------------------------------------------------------------------
// Secrets
// ---------------------------------------------------------------------------

/** SHA-256 in hex: what Table Storage keeps instead of a token or a request secret. */
export const hashSecret = (secret: string): string => createHash('sha256').update(secret).digest('hex');

export const newToken = (): string => randomBytes(SECRET_BYTES).toString('base64url');

/** An access code of ACCESS_CODE_LENGTH look-alike-free characters, from a cryptographic source. */
export const newAccessCode = (): string =>
  Array.from({ length: ACCESS_CODE_LENGTH }, () => ACCESS_CODE_ALPHABET[randomInt(ACCESS_CODE_ALPHABET.length)]).join(
    ''
  );

export const secrets: Secrets = { newToken, hash: hashSecret, newCode: newAccessCode, newId: randomUUID };

// ---------------------------------------------------------------------------
// The caller of a request
// ---------------------------------------------------------------------------

const callers = new WeakMap<HttpRequest, Caller>();

/** Marks a request as coming from `caller` (the guard, or bootstrap once the new device exists). */
export function rememberCaller(request: HttpRequest, caller: Caller): void {
  callers.set(request, caller);
}

/** The checked caller, or undefined on a public route. */
export const maybeCallerOf = (request: HttpRequest): Caller | undefined => callers.get(request);

/** The checked caller of a guarded route; a handler reached without the guard is a bug, never a guest. */
export function callerOf(request: HttpRequest): Caller {
  const caller = callers.get(request);
  if (!caller) {
    throw new Error('callerOf: the request did not go through the guard');
  }
  return caller;
}

// ---------------------------------------------------------------------------
// Token lookup
// ---------------------------------------------------------------------------

interface Cached {
  caller: Caller;
  until: number;
}

const cache = new Map<string, Cached>();

function remember(hash: string, caller: Caller, at: number): void {
  if (cache.size >= MAX_CACHED) {
    const oldest = cache.keys().next();
    if (!oldest.done) {
      cache.delete(oldest.value);
    }
  }
  cache.set(hash, { caller, until: at + CACHE_MS });
}

/** The token header, or null when missing or too long to be one. */
function tokenOf(request: HttpRequest): string | null {
  const token = request.headers.get(TOKEN_HEADER)?.trim() ?? '';
  return token && token.length <= MAX_SECRET_LENGTH ? token : null;
}

/**
 * The device behind the request's token, or null (no token, an unknown one, a revoked device). One point read per
 * token per minute and instance; `lastSeenAt` is refreshed at most hourly and never blocks or fails the call.
 */
export async function authenticate(request: HttpRequest): Promise<Caller | null> {
  const token = tokenOf(request);
  if (!token) {
    return null;
  }
  const hash = hashSecret(token);
  const at = now();
  const cached = cache.get(hash);
  if (cached && cached.until > at) {
    return cached.caller;
  }
  cache.delete(hash);
  const device = await findDevice(hash);
  if (!device) {
    return null;
  }
  const caller: Caller = { name: device.name, deviceId: device.deviceId, label: device.label, role: device.role };
  remember(hash, caller, at);
  if (!device.lastSeenAt || at - Date.parse(device.lastSeenAt) >= TOUCH_EVERY_MS) {
    await touchDevice(hash, nowIso()).catch(() => undefined);
  }
  return caller;
}

/** Drops the cached tokens of a device on this instance (after it was revoked or changed role). */
export function forgetDevice(deviceId: string): void {
  for (const [hash, entry] of cache) {
    if (entry.caller.deviceId === deviceId) {
      cache.delete(hash);
    }
  }
}

export const tokenCache: TokenCache = { forget: forgetDevice };

/** Tests: start every case with an empty token cache. */
export function resetAuthCache(): void {
  cache.clear();
}

// ---------------------------------------------------------------------------
// Admin key
// ---------------------------------------------------------------------------

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * True when `given` is the AUTH_ADMIN_KEY app setting, compared in constant time over SHA-256 digests (equal
 * lengths, nothing learnt from timing). Off when the setting is missing or shorter than MIN_ADMIN_KEY_LENGTH.
 */
export function adminKeyMatches(given: string): boolean {
  const key = process.env['AUTH_ADMIN_KEY'] ?? '';
  if (key.length < MIN_ADMIN_KEY_LENGTH || !given) {
    return false;
  }
  return timingSafeEqual(digest(key), digest(given));
}

/** The request carries the admin key in `x-admin-key`. */
export const hasAdminKey = (request: HttpRequest): boolean =>
  adminKeyMatches(request.headers.get(ADMIN_KEY_HEADER) ?? '');

export const adminKey: AdminKey = { matches: adminKeyMatches };
