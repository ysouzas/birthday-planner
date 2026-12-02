import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'));
vi.mock('@azure/functions', () => import('../support/fake-functions.js'));

import '../../src/functions/sync.js';

import { resetAuthCache } from '../../src/lib/auth.js';
import { resetClock, setClock } from '../../src/lib/clock.js';
import { seedDevice } from '../support/devices.js';
import { eventDoc, guest, IMPORTED_AT, seedEvent, seedGuest } from '../support/docs.js';
import { call } from '../support/fake-functions.js';
import { resetStore } from '../support/fake-tables.js';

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
      docs: { guest: [], budget: [], task: [], table: [] },
    });
  });
});
