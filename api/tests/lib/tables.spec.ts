import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'));

import { deviceRepo, findDevice, requestRepo, touchDevice } from '../../src/lib/tables.js';
import { failNext, resetStore, rows, seed, TableClient } from '../support/fake-tables.js';

import type { StoredDevice, StoredRequest } from '../../src/app/access/ports.js';

const REQUEST: StoredRequest = {
  secretHash: 'h1',
  requestId: 'r1',
  name: 'Guest A',
  deviceLabel: 'Tablet',
  code: 'ABCD2345',
  status: 'pending',
  createdAt: '2026-12-01T10:00:00.000Z',
  expiresAt: '2026-12-01T10:15:00.000Z',
  ip: '203.0.113.7',
};

const DEVICE: StoredDevice = {
  tokenHash: 't1',
  deviceId: 'd1',
  name: 'Guest A',
  label: 'Tablet',
  role: 'user',
  createdAt: '2026-12-01T10:00:00.000Z',
  approvedBy: 'Admin A',
};

describe('lib/tables (Auth)', () => {
  beforeEach(() => {
    process.env['STORAGE_CONNECTION_STRING'] = 'UseDevelopmentStorage=true';
    resetStore();
  });

  it('connects once per table, insecure only for the local emulator', async () => {
    await requestRepo().list();
    await deviceRepo().list();
    const auth = TableClient.created.filter(created => created.table === 'Auth');
    expect(auth).toHaveLength(1);
    expect(auth[0]?.options).toEqual({ allowInsecureConnection: true });
  });

  it('stores a request under the secret hash, refuses a duplicate, swaps on the version only', async () => {
    const repo = requestRepo();
    expect(await repo.create(REQUEST)).toBe(true);
    expect(await repo.create(REQUEST)).toBe(false);
    const stored = (await repo.findBySecretHash('h1'))!;
    expect(stored).toMatchObject({ ...REQUEST, version: expect.any(String) });
    expect(rows('Auth')[0]).toMatchObject({ partitionKey: 'request', rowKey: 'h1' });
    expect(rows('Auth')[0]).not.toHaveProperty('role');

    expect(await repo.replace({ ...stored, status: 'approved', role: 'admin' })).toBe(true);
    expect(await repo.replace({ ...stored, status: 'rejected' })).toBe(false);
    expect(await repo.findBySecretHash('h1')).toMatchObject({ status: 'approved', role: 'admin' });
    await repo.delete('h1');
    await repo.delete('h1');
    expect(await repo.findBySecretHash('h1')).toBeNull();
    expect(await repo.replace({ ...stored, status: 'rejected' })).toBe(false);
  });

  it('never reads an unknown stored status as approved', async () => {
    seed('Auth', { ...REQUEST, partitionKey: 'request', rowKey: 'h2', status: 'granted' });
    expect((await requestRepo().findBySecretHash('h2'))?.status).toBe('rejected');
  });

  it('stores devices under the token hash and deletes them once', async () => {
    const repo = deviceRepo();
    await repo.create(DEVICE);
    expect(await findDevice('t1')).toMatchObject(DEVICE);
    expect(await findDevice('t2')).toBeNull();
    const [listed] = await repo.list();
    expect(await repo.replace({ ...listed!, role: 'admin' })).toBe(true);
    expect((await findDevice('t1'))?.role).toBe('admin');
    expect(await repo.delete('t1')).toBe(true);
    expect(await repo.delete('t1')).toBe(false);
  });

  it('touches lastSeenAt only on a device that still exists', async () => {
    await deviceRepo().create(DEVICE);
    await touchDevice('t1', '2026-12-01T11:00:00.000Z');
    expect((await findDevice('t1'))?.lastSeenAt).toBe('2026-12-01T11:00:00.000Z');
    await touchDevice('gone', '2026-12-01T11:00:00.000Z');
    expect(rows('Auth')).toHaveLength(1);
  });

  it('lets unexpected storage errors through', async () => {
    failNext('Auth', 'getEntity');
    await expect(findDevice('t1')).rejects.toThrow('boom');
  });
});
