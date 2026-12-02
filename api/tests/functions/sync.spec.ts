import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'));
vi.mock('@azure/functions', () => import('../support/fake-functions.js'));

import '../../src/functions/sync.js';

import { resetAuthCache } from '../../src/lib/auth.js';
import { resetClock, setClock } from '../../src/lib/clock.js';
import { seedDevice } from '../support/devices.js';
import { eventDoc, guest, IMPORTED_AT, seedEvent, seedGuest } from '../support/docs.js';
import { call } from '../support/fake-functions.js';
import { resetStore, rows } from '../support/fake-tables.js';

describe('functions/sync', () => {
  beforeEach(() => {
    process.env['STORAGE_CONNECTION_STRING'] = 'UseDevelopmentStorage=true';
    resetStore();
    resetAuthCache();
    setClock(() => Date.parse('2026-12-02T10:00:00.000Z'));
  });

  afterEach(() => resetClock());

  it('answers 401 without a token', async () => {
    const res = await call('getSync');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('unauthorized');
  });

  it('gives any device the full copy, then only what changed after the cursor', async () => {
    const user = seedDevice('Guest A', 'user');
    seedEvent(eventDoc());
    seedGuest(guest('g01'));

    const full = await call('getSync', { headers: user.headers });
    expect(full.status).toBe(200);
    expect(full.headers['cache-control']).toBe('no-store');
    expect(full.body).toMatchObject({ full: true, cursor: IMPORTED_AT, event: { id: 'event' } });
    expect(full.body.docs.guest).toHaveLength(1);

    const next = await call('getSync', { headers: user.headers, query: { since: full.body.cursor } });
    expect(next.body).toEqual({
      cursor: IMPORTED_AT,
      full: false,
      event: null,
      docs: { guest: [], budget: [], task: [], table: [], group: [] },
    });
  });

  describe('applyMutations', () => {
    const patch = (opId: string, fields: Record<string, unknown>) => ({
      opId,
      target: 'guest',
      docId: 'g01',
      action: 'patch',
      baseUpdatedAt: IMPORTED_AT,
      fields,
    });

    it('answers 401 without a token', async () => {
      expect((await call('applyMutations', { method: 'POST', body: { ops: [] } })).status).toBe(401);
    });

    it('applies the ops in order with one result each, the author from the token', async () => {
      const user = seedDevice('Guest A', 'user');
      seedGuest(guest('g01'));
      const res = await call('applyMutations', {
        method: 'POST',
        headers: user.headers,
        body: { ops: [patch('op-1', { rsvp: 'confirmed', updatedBy: 'Guest Z' }), patch('op-2', { rsvp: 'nope' })] },
      });
      expect(res.status).toBe(200);
      expect(res.body.now).toBe('2026-12-02T10:00:00.000Z');
      expect(res.body.results.map((result: { status: string }) => result.status)).toEqual(['applied', 'refused']);
      expect(res.body.results[0].doc).toMatchObject({ rsvp: 'confirmed', updatedBy: 'Guest A' });
    });

    it('refuses a body over the op limit or without an op list, before applying anything', async () => {
      const user = seedDevice('Guest A', 'user');
      seedGuest(guest('g01'));
      const ops = Array.from({ length: 201 }, (_, i) => patch(`op-${i}`, { order: i }));
      const tooMany = await call('applyMutations', { method: 'POST', headers: user.headers, body: { ops } });
      expect([tooMany.status, tooMany.body.code, tooMany.body.params]).toEqual([
        400,
        'field-too-many',
        { field: 'ops', max: 200 },
      ]);
      const missing = await call('applyMutations', { method: 'POST', headers: user.headers, body: {} });
      expect([missing.status, missing.body.code]).toEqual([400, 'field-invalid']);
    });

    it("lets only an admin token change the event, whatever the body claims, and still applies a user's other ops", async () => {
      const user = seedDevice('Guest A', 'user');
      const admin = seedDevice('Admin A', 'admin');
      seedEvent(eventDoc());
      seedGuest(guest('g01'));
      const event = (opId: string) => ({
        opId,
        target: 'event',
        docId: 'event',
        action: 'patch',
        baseUpdatedAt: IMPORTED_AT,
        fields: { defaultTableCapacity: 8 },
        role: 'admin',
      });
      const mixed = await call('applyMutations', {
        method: 'POST',
        headers: { ...user.headers, 'x-device-role': 'admin' },
        body: { ops: [event('op-1'), patch('op-2', { rsvp: 'confirmed' })], role: 'admin' },
      });
      expect(mixed.status).toBe(200);
      expect(mixed.body.results).toEqual([
        { opId: 'op-1', status: 'refused', error: { code: 'event-admin-only' } },
        expect.objectContaining({ opId: 'op-2', status: 'applied' }),
      ]);
      expect(JSON.parse(String(rows('Meta')[0]?.['doc'])).defaultTableCapacity).toBe(10);

      const allowed = await call('applyMutations', {
        method: 'POST',
        headers: admin.headers,
        body: { ops: [event('op-3')] },
      });
      expect(allowed.body.results[0]).toMatchObject({
        status: 'applied',
        doc: { defaultTableCapacity: 8, updatedBy: 'Admin A' },
      });
    });

    it('logs a call only when it deletes something', async () => {
      const user = seedDevice('Guest A', 'user');
      seedGuest(guest('g01'));
      await call('applyMutations', {
        method: 'POST',
        headers: user.headers,
        body: { ops: [patch('op-1', { order: 2 })] },
      });
      await call('applyMutations', {
        method: 'POST',
        headers: user.headers,
        body: { ops: [{ opId: 'op-2', target: 'guest', docId: 'g01', action: 'delete' }] },
      });
      const lines = rows('Auth').filter(row => row.partitionKey === 'log');
      expect(lines.map(line => [line['action'], line['status'], line['name']])).toEqual([
        ['applyMutations', 200, 'Guest A'],
      ]);
    });
  });
});
