import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'));

import { activityLimit, listActivity, recordActivity } from '../../src/lib/activity.js';
import { resetClock, setClock } from '../../src/lib/clock.js';
import { request } from '../support/fake-functions.js';
import { resetStore, rows } from '../support/fake-tables.js';

const DAY = 24 * 60 * 60_000;
const CALLER = { name: 'Admin A', deviceId: 'dev-a', label: 'Phone', role: 'admin' as const };

describe('lib/activity', () => {
  let clock = 0;

  beforeEach(() => {
    process.env['STORAGE_CONNECTION_STRING'] = 'UseDevelopmentStorage=true';
    clock = Date.parse('2026-06-01T10:00:00.000Z');
    setClock(() => clock);
    resetStore();
  });

  afterEach(() => resetClock());

  const req = () =>
    request({
      method: 'DELETE',
      url: 'http://localhost/api/auth/devices/dev-b?x=1',
      headers: { 'x-forwarded-for': '203.0.113.7', 'user-agent': 'U'.repeat(300) },
    });

  it('records who, what and where, with the user agent clipped', async () => {
    await recordActivity('revokeDevice', req(), 204, CALLER);
    clock += 1000;
    await recordActivity('createAccessRequest', req(), 401, undefined);
    const [refused, done] = await listActivity(10);
    expect(done).toMatchObject({
      action: 'revokeDevice',
      method: 'DELETE',
      path: '/api/auth/devices/dev-b',
      status: 204,
      name: 'Admin A',
      deviceId: 'dev-a',
      label: 'Phone',
      ip: '203.0.113.7',
      at: '2026-06-01T10:00:00.000Z',
    });
    expect(done?.userAgent).toHaveLength(200);
    expect(refused).toMatchObject({ status: 401, name: '', deviceId: '' });
    expect(done).not.toHaveProperty('expiresAt');
  });

  it('lists newest first up to the limit', async () => {
    for (let i = 0; i < 5; i++) {
      await recordActivity(`action-${i}`, req(), 200, CALLER);
      clock += 1000;
    }
    expect((await listActivity(3)).map(entry => entry.action)).toEqual(['action-4', 'action-3', 'action-2']);
  });

  it('deletes lines older than 180 days when the log is read', async () => {
    await recordActivity('old', req(), 200, CALLER);
    clock += 100 * DAY;
    await recordActivity('recent', req(), 200, CALLER);
    clock += 80 * DAY;
    expect((await listActivity(10)).map(entry => entry.action)).toEqual(['recent']);
    expect(rows('Auth').filter(row => row.partitionKey === 'log')).toHaveLength(1);
  });

  it('reads ?limit= as 1 to 200, default 100', () => {
    expect(activityLimit(null)).toBe(100);
    expect(activityLimit('5')).toBe(5);
    expect(activityLimit('500')).toBe(200);
    expect(activityLimit('0')).toBe(100);
    expect(activityLimit('abc')).toBe(100);
    expect(activityLimit('2.5')).toBe(100);
  });
});
