import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'));
vi.mock('@azure/functions', () => import('../support/fake-functions.js'));

import '../../src/functions/auth.js';
import '../../src/functions/activity.js';

import { resetAuthCache } from '../../src/lib/auth.js';
import { resetClock, setClock } from '../../src/lib/clock.js';
import { resetThrottle } from '../../src/lib/rate-limit.js';
import { seedDevice, sha256, tokenHeaders } from '../support/devices.js';
import { call } from '../support/fake-functions.js';
import { rows, resetStore } from '../support/fake-tables.js';

import type { FakeRequest } from '../support/fake-functions.js';

const ADMIN_KEY = 'a-long-enough-admin-key-0123456789';
const MINUTE = 60_000;
const SECOND = 1000;
const PUBLIC_HEADERS = { 'x-forwarded-for': '198.51.100.9', 'user-agent': 'Spec agent' };

describe('functions/auth', () => {
  let clock = 0;
  let secretCount = 0;

  beforeEach(() => {
    process.env['STORAGE_CONNECTION_STRING'] = 'UseDevelopmentStorage=true';
    process.env['AUTH_ADMIN_KEY'] = ADMIN_KEY;
    clock = Date.parse('2026-12-01T10:00:00.000Z');
    setClock(() => clock);
    resetStore();
    resetAuthCache();
    resetThrottle();
  });

  afterEach(() => resetClock());

  const newSecret = () => `secret-${++secretCount}-`.padEnd(43, 'q');

  async function ask(secret: string, ip = '198.51.100.9') {
    return call('createAccessRequest', {
      method: 'POST',
      headers: { ...PUBLIC_HEADERS, 'x-forwarded-for': ip },
      body: { name: 'Guest A', deviceLabel: 'Tablet', requestSecretHash: sha256(secret) },
    });
  }

  async function status(secret: string) {
    clock += SECOND; // the app polls every few seconds
    return call('accessRequestStatus', { method: 'POST', headers: PUBLIC_HEADERS, body: { requestSecret: secret } });
  }

  const as = (headers: Record<string, string>, req: FakeRequest) => ({
    ...req,
    headers: { ...req.headers, ...headers },
  });

  it('request → approve → token once → consumed → works → revoke → 401', async () => {
    const admin = seedDevice('Admin A', 'admin');
    const secret = newSecret();

    const created = await ask(secret);
    expect(created.status).toBe(201);
    expect(created.body).toEqual({
      requestId: expect.any(String),
      code: expect.stringMatching(/^[A-Z2-9]{8}$/),
      expiresAt: '2026-12-01T10:15:00.000Z',
    });
    expect((await status(secret)).body).toEqual({ status: 'pending' });

    const pending = await call('listAccessRequests', { headers: admin.headers });
    expect(pending.body).toEqual([
      expect.objectContaining({ requestId: created.body.requestId, code: created.body.code, ip: '198.51.100.9' }),
    ]);
    expect(JSON.stringify(pending.body)).not.toContain(sha256(secret));

    const approved = await call(
      'approveAccessRequest',
      as(admin.headers, { method: 'POST', params: { id: created.body.requestId }, body: { role: 'user' } })
    );
    expect(approved.status).toBe(204);

    const delivered = await status(secret);
    expect(delivered.body).toEqual({
      status: 'approved',
      granted: {
        token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        name: 'Guest A',
        deviceId: expect.any(String),
        label: 'Tablet',
        role: 'user',
      },
    });
    const { token, deviceId } = delivered.body.granted;
    expect((await status(secret)).body).toEqual({ status: 'consumed' });
    expect(JSON.stringify(rows('Auth'))).not.toContain(token);

    const me = await call('getMe', { headers: tokenHeaders(token) });
    expect(me.body).toEqual({ name: 'Guest A', deviceId, label: 'Tablet', role: 'user' });

    const devices = await call('listDevices', { headers: admin.headers });
    expect(devices.body.map((device: { name: string }) => device.name)).toEqual(['Admin A', 'Guest A']);
    expect(devices.body[0]).toMatchObject({ current: true, role: 'admin' });

    const revoked = await call('revokeDevice', as(admin.headers, { method: 'DELETE', params: { deviceId } }));
    expect(revoked.status).toBe(204);
    expect((await call('getMe', { headers: tokenHeaders(token) })).status).toBe(401);
  });

  it('never delivers a token once the request expired', async () => {
    const admin = seedDevice('Admin A', 'admin');
    const secret = newSecret();
    const { body } = await ask(secret);
    clock += 15 * MINUTE;
    expect((await status(secret)).body).toEqual({ status: 'expired' });
    const late = await call(
      'approveAccessRequest',
      as(admin.headers, { method: 'POST', params: { id: body.requestId } })
    );
    expect([late.status, late.body.code]).toEqual([409, 'request-not-pending']);
    expect((await call('listAccessRequests', { headers: admin.headers })).body).toEqual([]);
    expect(rows('Auth').filter(row => row.partitionKey === 'request')).toEqual([]);
    expect((await status(secret)).status).toBe(404);
  });

  it('rejects: the device sees it and gets no token', async () => {
    const admin = seedDevice('Admin A', 'admin');
    const secret = newSecret();
    const { body } = await ask(secret);
    const rejected = await call(
      'rejectAccessRequest',
      as(admin.headers, { method: 'POST', params: { id: body.requestId } })
    );
    expect(rejected.status).toBe(204);
    expect((await status(secret)).body).toEqual({ status: 'rejected' });
    expect(rows('Auth').filter(row => row.partitionKey === 'device')).toHaveLength(1);
  });

  it('validates the request body and ids', async () => {
    const admin = seedDevice('Admin A', 'admin');
    const bad = await call('createAccessRequest', { method: 'POST', body: '{not json' });
    expect([bad.status, bad.body.code]).toEqual([400, 'invalid-json-body']);
    const missing = await call('createAccessRequest', { method: 'POST', body: { deviceLabel: 'T' } });
    expect(missing.body.code).toBe('invalid-request-secret');
    const large = await call('createAccessRequest', {
      method: 'POST',
      headers: { 'content-length': '3000000' },
      body: {},
    });
    expect([large.status, large.body.code]).toEqual([413, 'body-too-large']);
    const shortSecret = await call('accessRequestStatus', { method: 'POST', body: { requestSecret: 'abc' } });
    expect([shortSecret.status, shortSecret.body.code]).toEqual([400, 'invalid-request-secret']);
    const badId = await call('revokeDevice', as(admin.headers, { method: 'DELETE', params: { deviceId: 'a b' } }));
    expect([badId.status, badId.body.code]).toEqual([400, 'invalid-id']);
    const badRole = await call(
      'changeDeviceRole',
      as(admin.headers, { method: 'PATCH', params: { deviceId: admin.deviceId }, body: { role: 'owner' } })
    );
    expect([badRole.status, badRole.body.code]).toEqual([400, 'field-invalid']);
  });

  describe('rate limits', () => {
    it('allows 5 requests per address per 15 minutes', async () => {
      for (let i = 0; i < 5; i++) {
        expect((await ask(newSecret())).status).toBe(201);
      }
      const limited = await ask(newSecret());
      expect([limited.status, limited.body.code]).toEqual([429, 'rate-limited']);
      expect(Number(limited.headers['Retry-After'])).toBeGreaterThan(0);
      expect((await ask(newSecret(), '198.51.100.10')).status).toBe(201);
    });

    it('allows 20 requests per hour overall', async () => {
      for (let i = 0; i < 20; i++) {
        expect((await ask(newSecret(), `192.0.2.${i}`)).status).toBe(201);
      }
      expect((await ask(newSecret(), '192.0.2.200')).status).toBe(429);
    });

    it('allows one status check per second per request', async () => {
      const secret = newSecret();
      await ask(secret);
      const body = { requestSecret: secret };
      expect((await call('accessRequestStatus', { method: 'POST', body })).status).toBe(200);
      expect((await call('accessRequestStatus', { method: 'POST', body })).status).toBe(429);
    });

    it('allows 5 bootstrap attempts per address per hour', async () => {
      seedDevice('Admin A', 'admin');
      const attempt = () =>
        call('bootstrapAdmin', {
          method: 'POST',
          headers: PUBLIC_HEADERS,
          body: { name: 'X', deviceLabel: 'Phone', adminKey: 'wrong' },
        });
      for (let i = 0; i < 5; i++) {
        expect((await attempt()).status).toBe(403);
      }
      expect((await attempt()).status).toBe(429);
    });
  });

  describe('bootstrap', () => {
    const bootstrap = (adminKey: string) =>
      call('bootstrapAdmin', {
        method: 'POST',
        headers: PUBLIC_HEADERS,
        body: { name: 'Admin A', deviceLabel: 'Phone', adminKey },
      });

    it('makes the first admin with the right key, once', async () => {
      expect((await call('bootstrapState')).body).toEqual({ open: true });
      const wrong = await bootstrap('wrong-key');
      expect([wrong.status, wrong.body.code]).toEqual([403, 'invalid-admin-key']);
      expect(rows('Auth').filter(row => row.partitionKey === 'device')).toEqual([]);

      const granted = await bootstrap(ADMIN_KEY);
      expect(granted.status).toBe(201);
      expect(granted.body).toMatchObject({ name: 'Admin A', label: 'Phone', role: 'admin', token: expect.any(String) });
      expect((await call('getMe', { headers: tokenHeaders(granted.body.token) })).body.role).toBe('admin');
      expect((await call('bootstrapState')).body).toEqual({ open: false });

      const again = await bootstrap(ADMIN_KEY);
      expect([again.status, again.body.code]).toEqual([403, 'bootstrap-closed']);
    });

    it('is refused when the admin key setting is missing or short', async () => {
      process.env['AUTH_ADMIN_KEY'] = 'short';
      expect((await bootstrap('short')).body.code).toBe('invalid-admin-key');
      delete process.env['AUTH_ADMIN_KEY'];
      expect((await bootstrap('')).body.code).toBe('invalid-admin-key');
    });

    it('logs attempts with the new device as the caller when it works', async () => {
      const admin = await bootstrap(ADMIN_KEY);
      clock += SECOND;
      await bootstrap('wrong-key');
      const log = await call('listActivity', { headers: tokenHeaders(admin.body.token) });
      expect(
        log.body.map((entry: { action: string; status: number; name: string }) => [entry.status, entry.name])
      ).toEqual([
        [403, ''],
        [201, 'Admin A'],
      ]);
      expect(JSON.stringify(log.body)).not.toContain(ADMIN_KEY);
    });
  });

  describe('recovery with x-admin-key', () => {
    it('approves a request as admin without any admin device', async () => {
      const secret = newSecret();
      const { body } = await ask(secret);
      const approved = await call('approveAccessRequest', {
        method: 'POST',
        headers: { 'x-admin-key': ADMIN_KEY },
        params: { id: body.requestId },
        body: { role: 'admin' },
      });
      expect(approved.status).toBe(204);
      const delivered = await status(secret);
      expect(delivered.body.granted).toMatchObject({ role: 'admin' });
      const devices = await call('listDevices', { headers: tokenHeaders(delivered.body.granted.token) });
      expect(devices.body[0]).toMatchObject({ approvedBy: 'Admin key', current: true });
    });

    it('refuses a wrong key', async () => {
      const { body } = await ask(newSecret());
      const res = await call('approveAccessRequest', {
        method: 'POST',
        headers: { 'x-admin-key': 'wrong' },
        params: { id: body.requestId },
        body: { role: 'admin' },
      });
      expect(res.status).toBe(401);
    });
  });

  describe('devices', () => {
    it('protects the last admin from demotion and revocation', async () => {
      const admin = seedDevice('Admin A', 'admin');
      const user = seedDevice('Guest B', 'user');
      const demote = await call(
        'changeDeviceRole',
        as(admin.headers, { method: 'PATCH', params: { deviceId: admin.deviceId }, body: { role: 'user' } })
      );
      expect([demote.status, demote.body.code]).toEqual([409, 'last-admin']);
      const revoke = await call(
        'revokeDevice',
        as(admin.headers, { method: 'DELETE', params: { deviceId: admin.deviceId } })
      );
      expect([revoke.status, revoke.body.code]).toEqual([409, 'last-admin']);

      const promote = await call(
        'changeDeviceRole',
        as(admin.headers, { method: 'PATCH', params: { deviceId: user.deviceId }, body: { role: 'admin' } })
      );
      expect(promote.body).toMatchObject({ deviceId: user.deviceId, role: 'admin' });
      expect((await call('listDevices', { headers: user.headers })).status).toBe(200);

      const selfDemote = await call(
        'changeDeviceRole',
        as(admin.headers, { method: 'PATCH', params: { deviceId: admin.deviceId }, body: { role: 'user' } })
      );
      expect(selfDemote.body).toMatchObject({ role: 'user', current: true });
      expect((await call('listDevices', { headers: admin.headers })).status).toBe(403);
    });

    it('answers 404 for an unknown device', async () => {
      const admin = seedDevice('Admin A', 'admin');
      const res = await call('revokeDevice', as(admin.headers, { method: 'DELETE', params: { deviceId: 'nope' } }));
      expect([res.status, res.body.code]).toEqual([404, 'device-not-found']);
    });
  });

  describe('activity', () => {
    it('logs access changes and refused calls, newest first, with ?limit=', async () => {
      const admin = seedDevice('Admin A', 'admin');
      const user = seedDevice('Guest B', 'user');
      const { body } = await ask(newSecret());
      clock += SECOND;
      await call('approveAccessRequest', as(user.headers, { method: 'POST', params: { id: body.requestId } }));
      clock += SECOND;
      await call('rejectAccessRequest', { method: 'POST', params: { id: body.requestId } });
      clock += SECOND;
      await call('rejectAccessRequest', as(admin.headers, { method: 'POST', params: { id: body.requestId } }));
      clock += SECOND;
      await call('revokeDevice', as(admin.headers, { method: 'DELETE', params: { deviceId: user.deviceId } }));

      const log = await call('listActivity', { headers: admin.headers });
      expect(
        log.body.map((entry: { action: string; status: number; name: string }) => [
          entry.action,
          entry.status,
          entry.name,
        ])
      ).toEqual([
        ['revokeDevice', 204, 'Admin A'],
        ['rejectAccessRequest', 204, 'Admin A'],
        ['rejectAccessRequest', 401, ''],
        ['approveAccessRequest', 403, 'Guest B'],
        ['createAccessRequest', 201, ''],
      ]);
      expect(log.body[0]).toMatchObject({ method: 'DELETE', path: `/api/auth/devices/${user.deviceId}` });

      const limited = await call('listActivity', { headers: admin.headers, query: { limit: '2' } });
      expect(limited.body).toHaveLength(2);
    });
  });
});
