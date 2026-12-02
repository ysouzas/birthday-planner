import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'));

import {
  adminKeyMatches,
  authenticate,
  callerOf,
  forgetDevice,
  hasAdminKey,
  hashSecret,
  maybeCallerOf,
  newAccessCode,
  newToken,
  rememberCaller,
  resetAuthCache,
} from '../../src/lib/auth.js';
import { resetClock, setClock } from '../../src/lib/clock.js';
import { ACCESS_CODE_ALPHABET, ACCESS_CODE_LENGTH } from '../../src/shared/auth.js';
import { seedDevice, sha256, tokenHeaders } from '../support/devices.js';
import { request } from '../support/fake-functions.js';
import { failNext, resetStore, rows } from '../support/fake-tables.js';

const HOUR = 60 * 60_000;
const KEY = 'a-long-enough-admin-key-0123456789';

describe('lib/auth', () => {
  let clock = 0;
  const savedKey = process.env['AUTH_ADMIN_KEY'];

  beforeEach(() => {
    process.env['STORAGE_CONNECTION_STRING'] = 'UseDevelopmentStorage=true';
    clock = Date.parse('2026-12-01T10:00:00.000Z');
    setClock(() => clock);
    resetStore();
    resetAuthCache();
  });

  afterEach(() => {
    resetClock();
    if (savedKey === undefined) {
      delete process.env['AUTH_ADMIN_KEY'];
    } else {
      process.env['AUTH_ADMIN_KEY'] = savedKey;
    }
  });

  describe('secrets', () => {
    it('hashes with SHA-256 hex', () => {
      expect(hashSecret('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    });

    it('makes 32-byte base64url tokens, all different', () => {
      const tokens = new Set(Array.from({ length: 50 }, newToken));
      expect(tokens.size).toBe(50);
      for (const token of tokens) {
        expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      }
    });

    it('makes access codes from the look-alike-free alphabet', () => {
      for (let i = 0; i < 50; i++) {
        const code = newAccessCode();
        expect(code).toHaveLength(ACCESS_CODE_LENGTH);
        expect([...code].every(char => ACCESS_CODE_ALPHABET.includes(char))).toBe(true);
      }
    });
  });

  describe('authenticate', () => {
    it('finds the device behind the token, without the token or its hash in the caller', async () => {
      const device = seedDevice('Guest A', 'user');
      const caller = await authenticate(request({ headers: device.headers }));
      expect(caller).toEqual({ name: 'Guest A', deviceId: device.deviceId, label: 'Phone', role: 'user' });
    });

    it('refuses a missing, unknown or oversized token', async () => {
      expect(await authenticate(request())).toBeNull();
      expect(await authenticate(request({ headers: tokenHeaders('nope') }))).toBeNull();
      expect(await authenticate(request({ headers: tokenHeaders('x'.repeat(201)) }))).toBeNull();
    });

    it('never trusts an unknown stored role', async () => {
      const device = seedDevice('Guest A', 'user', { role: 'owner' });
      expect((await authenticate(request({ headers: device.headers })))?.role).toBe('user');
    });

    it('caches a token for a minute, until the device is forgotten', async () => {
      const device = seedDevice('Guest A', 'user');
      await authenticate(request({ headers: device.headers }));
      resetStore(); // revoked in storage, still cached on this instance
      expect(await authenticate(request({ headers: device.headers }))).not.toBeNull();
      clock += 60_000;
      expect(await authenticate(request({ headers: device.headers }))).toBeNull();

      seedDevice('Guest A', 'user');
      await authenticate(request({ headers: device.headers }));
      resetStore();
      forgetDevice(device.deviceId);
      expect(await authenticate(request({ headers: device.headers }))).toBeNull();
    });

    it('writes lastSeenAt at most hourly and never fails the call for it', async () => {
      const device = seedDevice('Guest A', 'user');
      const lastSeen = () => rows('Auth').find(row => row.rowKey === sha256(device.token))?.['lastSeenAt'];
      await authenticate(request({ headers: device.headers }));
      expect(lastSeen()).toBe('2026-12-01T10:00:00.000Z');
      resetAuthCache();
      clock += HOUR - 1;
      await authenticate(request({ headers: device.headers }));
      expect(lastSeen()).toBe('2026-12-01T10:00:00.000Z');
      resetAuthCache();
      clock += 1;
      failNext('Auth', 'updateEntity');
      expect(await authenticate(request({ headers: device.headers }))).not.toBeNull();
      resetAuthCache();
      await authenticate(request({ headers: device.headers }));
      expect(lastSeen()).toBe('2026-12-01T11:00:00.000Z');
    });
  });

  describe('caller of a request', () => {
    it('is set by the guard and required by guarded handlers', () => {
      const req = request();
      expect(maybeCallerOf(req)).toBeUndefined();
      expect(() => callerOf(req)).toThrow();
      const caller = { name: 'Admin A', deviceId: 'd', label: 'Phone', role: 'admin' as const };
      rememberCaller(req, caller);
      expect(callerOf(req)).toBe(caller);
    });
  });

  describe('admin key', () => {
    it('matches the app setting only', () => {
      process.env['AUTH_ADMIN_KEY'] = KEY;
      expect(adminKeyMatches(KEY)).toBe(true);
      expect(adminKeyMatches(`${KEY}x`)).toBe(false);
      expect(adminKeyMatches('')).toBe(false);
      expect(hasAdminKey(request({ headers: { 'x-admin-key': KEY } }))).toBe(true);
      expect(hasAdminKey(request())).toBe(false);
    });

    it('is off when the setting is missing or shorter than 32', () => {
      delete process.env['AUTH_ADMIN_KEY'];
      expect(adminKeyMatches('')).toBe(false);
      process.env['AUTH_ADMIN_KEY'] = 'short-key';
      expect(adminKeyMatches('short-key')).toBe(false);
    });
  });
});
