import { beforeEach, describe, expect, it } from 'vitest';

import { bootstrapAdmin, bootstrapState } from '../../src/app/access/bootstrap.js';
import { changeRole, listDevices, me, revokeDevice } from '../../src/app/access/devices.js';
import {
  parseAccessRequest,
  parseApprove,
  parseBootstrap,
  parseRequestSecret,
  parseRole,
} from '../../src/app/access/input.js';
import {
  approveRequest,
  createRequest,
  listPendingRequests,
  rejectRequest,
  requestStatus,
} from '../../src/app/access/requests.js';
import { Refusal } from '../../src/app/errors.js';
import { ADMIN_KEY, memoryAccess } from '../support/memory-access.js';

import type { Caller } from '../../src/app/access/ports.js';
import type { MemoryAccess } from '../support/memory-access.js';

const MINUTE = 60_000;
const SECRET = 's'.repeat(43);
const ADMIN: Caller = { name: 'Admin A', deviceId: 'dev-admin', label: 'Phone', role: 'admin' };

/** The refusal a promise ends with. */
async function refusalOf(promise: Promise<unknown>): Promise<Refusal> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof Refusal) {
      return err;
    }
    throw err;
  }
  throw new Error('expected a refusal');
}

const syncRefusal = (fn: () => unknown): Refusal => {
  try {
    fn();
  } catch (err) {
    if (err instanceof Refusal) {
      return err;
    }
    throw err;
  }
  throw new Error('expected a refusal');
};

describe('access use cases', () => {
  let deps: MemoryAccess;
  const secretHash = () => deps.secrets.hash(SECRET);
  const ask = () =>
    createRequest(deps, { name: 'Guest A', deviceLabel: 'Tablet', requestSecretHash: secretHash() }, '203.0.113.7');

  beforeEach(() => {
    deps = memoryAccess();
  });

  describe('request → approve → token once', () => {
    it('creates a pending request with a code that expires in 15 minutes', async () => {
      const created = await ask();
      expect(created).toEqual({ requestId: 'id-1', code: 'ABCD2345', expiresAt: '2026-12-01T10:15:00.000Z' });
      expect(await requestStatus(deps, secretHash())).toEqual({ status: 'pending' });
      expect(await listPendingRequests(deps)).toEqual([
        {
          requestId: 'id-1',
          name: 'Guest A',
          deviceLabel: 'Tablet',
          code: 'ABCD2345',
          createdAt: '2026-12-01T10:00:00.000Z',
          expiresAt: '2026-12-01T10:15:00.000Z',
          ip: '203.0.113.7',
        },
      ]);
    });

    it('answers the same request to a retry with the same secret, refuses it once handled', async () => {
      const first = await ask();
      expect(await ask()).toEqual(first);
      await rejectRequest(deps, first.requestId, ADMIN);
      expect((await refusalOf(ask())).code).toBe('invalid-request-secret');
    });

    it('delivers the token once, then reports consumed', async () => {
      const { requestId } = await ask();
      await approveRequest(deps, requestId, 'user', ADMIN);
      const state = await requestStatus(deps, secretHash());
      expect(state).toEqual({
        status: 'approved',
        granted: { token: 'token-2', name: 'Guest A', deviceId: 'id-3', label: 'Tablet', role: 'user' },
      });
      expect(await requestStatus(deps, secretHash())).toEqual({ status: 'consumed' });
      const [device] = deps.deviceRows.all();
      expect(device).toMatchObject({ tokenHash: deps.secrets.hash('token-2'), approvedBy: 'Admin A', role: 'user' });
      expect(JSON.stringify(device)).not.toContain('"token-2"');
    });

    it('never gives a token to two concurrent status calls', async () => {
      const { requestId } = await ask();
      await approveRequest(deps, requestId, 'admin', ADMIN);
      const states = await Promise.all([requestStatus(deps, secretHash()), requestStatus(deps, secretHash())]);
      expect(states.filter(state => state.status === 'approved')).toHaveLength(1);
      expect(deps.deviceRows.all()).toHaveLength(1);
    });

    it('refuses an unknown secret', async () => {
      expect((await refusalOf(requestStatus(deps, secretHash()))).reason).toBe('not-found');
    });
  });

  describe('expiry and lazy cleanup', () => {
    it('expires a pending request after 15 minutes and deletes it when the admin lists', async () => {
      const { requestId } = await ask();
      deps.advance(15 * MINUTE);
      expect(await requestStatus(deps, secretHash())).toEqual({ status: 'expired' });
      expect((await refusalOf(approveRequest(deps, requestId, 'user', ADMIN))).code).toBe('request-not-pending');
      expect(await listPendingRequests(deps)).toEqual([]);
      expect(deps.requestRows.all()).toEqual([]);
    });

    it('gives an approval the full pickup window again', async () => {
      const { requestId } = await ask();
      deps.advance(10 * MINUTE);
      await approveRequest(deps, requestId, 'user', ADMIN);
      deps.advance(14 * MINUTE);
      expect((await requestStatus(deps, secretHash())).status).toBe('approved');
    });

    it('does not deliver an approval after its pickup window', async () => {
      const { requestId } = await ask();
      await approveRequest(deps, requestId, 'user', ADMIN);
      deps.advance(15 * MINUTE);
      expect(await requestStatus(deps, secretHash())).toEqual({ status: 'expired' });
      expect(deps.deviceRows.all()).toEqual([]);
    });
  });

  describe('reject and decisions', () => {
    it('rejects: the device sees it, never a token, and it leaves the pending list', async () => {
      const { requestId } = await ask();
      await rejectRequest(deps, requestId, ADMIN);
      expect(await requestStatus(deps, secretHash())).toEqual({ status: 'rejected' });
      expect(await listPendingRequests(deps)).toEqual([]);
      expect((await refusalOf(approveRequest(deps, requestId, 'user', ADMIN))).code).toBe('request-not-pending');
    });

    it('refuses an unknown request id', async () => {
      const refusal = await refusalOf(approveRequest(deps, 'nope', 'user', ADMIN));
      expect([refusal.reason, refusal.code]).toEqual(['not-found', 'request-not-found']);
    });
  });

  describe('bootstrap', () => {
    it('is open without an admin, makes the first admin with the right key, then closes', async () => {
      expect(await bootstrapState(deps)).toEqual({ open: true });
      const granted = await bootstrapAdmin(deps, { name: 'Admin A', deviceLabel: 'Phone', adminKey: ADMIN_KEY });
      expect(granted).toMatchObject({ name: 'Admin A', label: 'Phone', role: 'admin' });
      expect(await bootstrapState(deps)).toEqual({ open: false });
      const again = await refusalOf(bootstrapAdmin(deps, { name: 'B', deviceLabel: 'Phone', adminKey: ADMIN_KEY }));
      expect([again.reason, again.code]).toEqual(['forbidden', 'bootstrap-closed']);
    });

    it('refuses a wrong key and creates nothing', async () => {
      const refusal = await refusalOf(bootstrapAdmin(deps, { name: 'X', deviceLabel: 'Phone', adminKey: 'wrong' }));
      expect([refusal.reason, refusal.code]).toEqual(['forbidden', 'invalid-admin-key']);
      expect(deps.deviceRows.all()).toEqual([]);
    });

    it('stays open while only user devices exist', async () => {
      deps.deviceRows.put('h', {
        tokenHash: 'h',
        deviceId: 'd',
        name: 'Guest A',
        label: 'Phone',
        role: 'user',
        createdAt: '',
        approvedBy: '',
      });
      expect(await bootstrapState(deps)).toEqual({ open: true });
    });
  });

  describe('devices', () => {
    const addDevice = (name: string, role: 'admin' | 'user', deviceId = `dev-${name}`) =>
      deps.deviceRows.put(`hash-${deviceId}`, {
        tokenHash: `hash-${deviceId}`,
        deviceId,
        name,
        label: 'Phone',
        role,
        createdAt: '2026-11-01T00:00:00.000Z',
        approvedBy: 'admin key',
      });

    it('lists devices by name and marks the current one', async () => {
      addDevice('Guest B', 'user');
      addDevice('Admin A', 'admin', 'dev-admin');
      const list = await listDevices(deps, ADMIN);
      expect(list.map(device => [device.name, device.current ?? false])).toEqual([
        ['Admin A', true],
        ['Guest B', false],
      ]);
      expect(list[0]).not.toHaveProperty('tokenHash');
    });

    it('changes a role and forgets the cached token', async () => {
      addDevice('Admin A', 'admin', 'dev-admin');
      addDevice('Guest B', 'user');
      expect(await changeRole(deps, 'dev-Guest B', 'admin', ADMIN)).toMatchObject({ role: 'admin' });
      expect(deps.forgotten).toEqual(['dev-Guest B']);
      expect(await changeRole(deps, 'dev-admin', 'user', ADMIN)).toMatchObject({ role: 'user', current: true });
    });

    it('never demotes or revokes the last admin', async () => {
      addDevice('Admin A', 'admin', 'dev-admin');
      addDevice('Guest B', 'user');
      expect((await refusalOf(changeRole(deps, 'dev-admin', 'user', ADMIN))).code).toBe('last-admin');
      expect((await refusalOf(revokeDevice(deps, 'dev-admin'))).code).toBe('last-admin');
      await revokeDevice(deps, 'dev-Guest B');
      expect(deps.forgotten).toEqual(['dev-Guest B']);
      expect((await listDevices(deps, ADMIN)).map(device => device.name)).toEqual(['Admin A']);
    });

    it('refuses an unknown device', async () => {
      expect((await refusalOf(revokeDevice(deps, 'nope'))).code).toBe('device-not-found');
      expect((await refusalOf(changeRole(deps, 'nope', 'user', ADMIN))).code).toBe('device-not-found');
    });

    it('answers the caller identity only', () => {
      expect(me({ ...ADMIN, extra: 'x' } as Caller)).toEqual(ADMIN);
    });
  });

  describe('input', () => {
    const hash = 'A'.repeat(64);

    it('cleans names and lowercases the secret hash', () => {
      expect(parseAccessRequest({ name: '  Guest   A ', deviceLabel: 'Tablet', requestSecretHash: hash })).toEqual({
        name: 'Guest A',
        deviceLabel: 'Tablet',
        requestSecretHash: 'a'.repeat(64),
      });
    });

    it('drops control characters and bidi overrides from names', () => {
      const parsed = parseAccessRequest({
        name: 'Guest\u202e A\u0000',
        deviceLabel: '\u200bTab\nlet',
        requestSecretHash: hash,
      });
      expect([parsed.name, parsed.deviceLabel]).toEqual(['Guest A', 'Tab let']);
      const onlyHidden = () => parseAccessRequest({ name: '\u202e', deviceLabel: 'T', requestSecretHash: hash });
      expect(syncRefusal(onlyHidden).code).toBe('name-required');
    });

    it('refuses missing, long or malformed fields', () => {
      const codeOf = (body: Record<string, unknown>) => syncRefusal(() => parseAccessRequest(body)).code;
      expect(codeOf({ name: ' ', deviceLabel: 'T', requestSecretHash: hash })).toBe('name-required');
      expect(codeOf({ name: 'A', deviceLabel: 3, requestSecretHash: hash })).toBe('device-label-required');
      expect(codeOf({ name: 'A'.repeat(61), deviceLabel: 'T', requestSecretHash: hash })).toBe('field-too-long');
      expect(codeOf({ name: 'A', deviceLabel: 'T', requestSecretHash: 'xyz' })).toBe('invalid-request-secret');
    });

    it('checks the secret, the bootstrap key and roles', () => {
      expect(parseRequestSecret({ requestSecret: SECRET })).toBe(SECRET);
      expect(syncRefusal(() => parseRequestSecret({ requestSecret: 'short' })).code).toBe('invalid-request-secret');
      expect(syncRefusal(() => parseRequestSecret({ requestSecret: 'x'.repeat(201) })).code).toBe(
        'invalid-request-secret'
      );
      expect(syncRefusal(() => parseBootstrap({ name: 'A', deviceLabel: 'T' })).code).toBe('invalid-admin-key');
      expect(parseApprove({})).toEqual({ role: 'user' });
      expect(parseApprove({ role: 'admin' })).toEqual({ role: 'admin' });
      expect(syncRefusal(() => parseRole({ role: 'owner' })).params).toEqual({ field: 'role' });
    });
  });
});
