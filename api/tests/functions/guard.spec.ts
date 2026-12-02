import { readdirSync } from 'node:fs';

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'));
vi.mock('@azure/functions', () => import('../support/fake-functions.js'));

import { ADMIN_KEY_OK, ADMIN_ONLY, DEVICE, guarded, LOGGED, PUBLIC } from '../../src/functions/guard.js';
import { listActivity } from '../../src/lib/activity.js';
import { resetAuthCache } from '../../src/lib/auth.js';
import { resetThrottle } from '../../src/lib/rate-limit.js';
import { seedDevice } from '../support/devices.js';
import { call, context, preInvocationHooks, registrations, request } from '../support/fake-functions.js';
import { resetStore } from '../support/fake-tables.js';

import type { HttpHandler } from '@azure/functions';

const ADMIN_KEY = 'a-long-enough-admin-key-0123456789';

/** Every function file, as the host loads them (`main: dist/functions/*.js`). */
async function loadAllFunctions(): Promise<void> {
  const dir = new URL('../../src/functions/', import.meta.url);
  for (const file of readdirSync(dir).filter(name => name.endsWith('.ts'))) {
    await import(new URL(file, dir).href);
  }
}

describe('functions/guard', () => {
  beforeEach(async () => {
    process.env['STORAGE_CONNECTION_STRING'] = 'UseDevelopmentStorage=true';
    process.env['AUTH_ADMIN_KEY'] = ADMIN_KEY;
    resetStore();
    resetAuthCache();
    resetThrottle();
    await loadAllFunctions();
  });

  it('classifies every registered function in exactly one access level', () => {
    const names = [...registrations.keys()];
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      const levels = [PUBLIC, DEVICE, ADMIN_ONLY].filter(level => level.has(name));
      expect(levels, `${name} must be in exactly one of PUBLIC / DEVICE / ADMIN_ONLY`).toHaveLength(1);
    }
    for (const name of [...PUBLIC, ...DEVICE, ...ADMIN_ONLY, ...LOGGED, ...ADMIN_KEY_OK]) {
      expect(registrations.has(name), `${name} is listed in guard.ts but not registered`).toBe(true);
    }
    for (const name of ADMIN_KEY_OK) {
      expect(ADMIN_ONLY.has(name)).toBe(true);
    }
  });

  it('registers one hook for all function files and lets other triggers through', () => {
    expect(preInvocationHooks).toHaveLength(1);
    const original = vi.fn();
    const timer = {
      invocationContext: { functionName: 'x', options: { trigger: { type: 'timerTrigger' } } },
      functionHandler: original,
      inputs: [],
    };
    void preInvocationHooks[0]?.(timer);
    expect(timer.functionHandler).toBe(original);
  });

  it('answers 401 with WWW-Authenticate to every non-public route without a valid token', async () => {
    for (const [name, options] of registrations) {
      if (PUBLIC.has(name)) {
        continue;
      }
      for (const headers of [{}, { 'x-device-token': 'unknown-token' }] as Record<string, string>[]) {
        const res = await call(name, { method: options.methods?.[0], headers, params: { id: 'a', deviceId: 'b' } });
        expect(res.status, name).toBe(401);
        expect(res.headers['WWW-Authenticate']).toBe('DeviceToken');
        expect(res.body.code).toBe('unauthorized');
      }
    }
  });

  it('answers 403 admin-only to a user device on admin routes, lets it reach device routes', async () => {
    const user = seedDevice('Guest A', 'user');
    for (const name of ADMIN_ONLY) {
      const method = registrations.get(name)?.methods?.[0];
      const res = await call(name, { method, headers: user.headers, params: { id: 'a', deviceId: 'b' } });
      expect([name, res.status, res.body.code]).toEqual([name, 403, 'admin-only']);
    }
    expect((await call('getMe', { headers: user.headers })).status).toBe(200);
  });

  it('lets an admin device through admin routes', async () => {
    const admin = seedDevice('Admin A', 'admin');
    expect((await call('listDevices', { headers: admin.headers })).status).toBe(200);
    expect((await call('listActivity', { headers: admin.headers })).status).toBe(200);
  });

  it('takes the admin key only where allowed', async () => {
    const key = { 'x-admin-key': ADMIN_KEY };
    expect((await call('approveAccessRequest', { method: 'POST', headers: key, params: { id: 'r' } })).status).toBe(
      404
    );
    expect((await call('listDevices', { headers: key })).status).toBe(401);
    const wrong = { 'x-admin-key': `${ADMIN_KEY}-wrong` };
    expect((await call('approveAccessRequest', { method: 'POST', headers: wrong, params: { id: 'r' } })).status).toBe(
      401
    );
  });

  it('logs LOGGED calls with their status, refused ones included, and not the others', async () => {
    const user = seedDevice('Guest A', 'user');
    await call('revokeDevice', { method: 'DELETE', params: { deviceId: 'x' } });
    await call('revokeDevice', { method: 'DELETE', headers: user.headers, params: { deviceId: 'x' } });
    await call('listDevices', { headers: user.headers });
    await call('getMe', { headers: user.headers });
    const entries = await listActivity(10);
    const lines = entries.map(entry => [entry.action, entry.status, entry.name]);
    expect(lines).toHaveLength(2);
    expect(lines).toEqual(
      expect.arrayContaining([
        ['revokeDevice', 403, 'Guest A'],
        ['revokeDevice', 401, ''],
      ])
    );
  });

  it('caps the lines written for calls without a valid token, and never logs throttled calls', async () => {
    const anonymous = (ip: string) =>
      call('revokeDevice', { method: 'DELETE', headers: { 'x-forwarded-for': ip }, params: { deviceId: 'x' } });
    for (let i = 0; i < 25; i++) {
      expect((await anonymous('192.0.2.1')).status).toBe(401);
    }
    expect(await listActivity(200)).toHaveLength(20);
    for (let i = 0; i < 100; i++) {
      await anonymous(`192.0.2.${i + 10}`);
    }
    expect(await listActivity(200)).toHaveLength(100);

    const admin = seedDevice('Admin A', 'admin');
    await call('revokeDevice', { method: 'DELETE', headers: admin.headers, params: { deviceId: 'x' } });
    expect((await listActivity(1))[0]).toMatchObject({ name: 'Admin A', status: 404 });

    resetThrottle();
    resetStore();
    for (let i = 0; i < 7; i++) {
      await call('bootstrapAdmin', { method: 'POST', body: { name: 'X', deviceLabel: 'P', adminKey: 'wrong' } });
    }
    expect((await listActivity(200)).map(entry => entry.status)).toEqual([403, 403, 403, 403, 403]);
  });

  it('turns a storage failure while checking the token into a bare 500', async () => {
    const ctx = context();
    const handler = vi.fn<HttpHandler>();
    const { failNext } = await import('../support/fake-tables.js');
    failNext('Auth', 'getEntity');
    const res = await guarded('getMe', handler, request({ headers: { 'x-device-token': 'tok' } }), ctx);
    expect(res.status).toBe(500);
    expect(handler).not.toHaveBeenCalled();
    expect(ctx.error).toHaveBeenCalled();
  });

  it('treats a name in no set as admin-only', async () => {
    const user = seedDevice('Guest A', 'user');
    const res = await guarded('somethingNew', vi.fn<HttpHandler>(), request({ headers: user.headers }), context());
    expect(res.status).toBe(403);
  });
});
