import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'));
vi.mock('@azure/functions', () => import('../support/fake-functions.js'));

import '../../src/functions/trash.js';

import { Refusal } from '../../src/app/errors.js';
import { applyMutations } from '../../src/app/docs/mutations.js';
import { emptyTrash, listTrash, restoreFromTrash } from '../../src/app/docs/trash.js';
import { resetAuthCache } from '../../src/lib/auth.js';
import { resetClock, setClock } from '../../src/lib/clock.js';
import { docsDeps } from '../../src/lib/docs.js';
import { seedDevice } from '../support/devices.js';
import {
  affinityGroup,
  budget,
  DEVICE_A,
  DEVICE_B,
  guest,
  IMPORTED_AT,
  seedBudget,
  seedGroup,
  seedGuest,
} from '../support/docs.js';
import { call } from '../support/fake-functions.js';
import { resetStore, rows } from '../support/fake-tables.js';

import type { Caller } from '../../src/app/access/ports.js';
import type { MutationTarget } from '../../src/shared/sync.js';

const START = Date.parse('2026-12-02T10:00:00.000Z');
const DAY = 24 * 60 * 60_000;

describe('app/docs trash', () => {
  let clock = START;
  let ops = 0;

  beforeEach(() => {
    process.env['STORAGE_CONNECTION_STRING'] = 'UseDevelopmentStorage=true';
    resetStore();
    resetAuthCache();
    clock = START;
    ops = 0;
    setClock(() => clock);
  });

  afterEach(() => resetClock());

  async function remove(docId: string, target: MutationTarget = 'guest', caller: Caller = DEVICE_A) {
    clock += 1000;
    const [result] = (
      await applyMutations(docsDeps(), [{ opId: `op-${++ops}`, target, docId, action: 'delete' }], caller)
    ).results;
    return result?.undoId ?? '';
  }

  async function patch(docId: string, fields: Record<string, unknown>, target: MutationTarget = 'guest') {
    clock += 1000;
    const op = {
      opId: `op-${++ops}`,
      target,
      docId,
      action: 'patch',
      baseUpdatedAt: new Date(clock).toISOString(),
      fields,
    };
    return (await applyMutations(docsDeps(), [op], DEVICE_B)).results[0];
  }

  const stored = async (id: string) => (await docsDeps().docs.guest.get(id))?.doc;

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

  it('delete → listed in the trash → restore brings the doc back with a new updatedAt', async () => {
    seedGuest(guest('g01'));
    const undoId = await remove('g01');
    expect(await listTrash(docsDeps())).toEqual([
      {
        undoId,
        target: 'guest',
        docId: 'g01',
        label: 'Guest g01',
        deletedAt: '2026-12-02T10:00:01.000Z',
        deletedBy: 'Guest A',
        expiresAt: '2026-12-09T10:00:01.000Z',
      },
    ]);
    clock += 1000;
    const restored = await restoreFromTrash(docsDeps(), undoId, DEVICE_B);
    expect(restored).toEqual({
      target: 'guest',
      doc: { ...guest('g01'), updatedAt: '2026-12-02T10:00:02.000Z', updatedBy: 'Guest B' },
    });
    expect(rows('Guests')[0]).not.toHaveProperty('deletedAt');
    expect(await listTrash(docsDeps())).toEqual([]);
    expect((await refusalOf(restoreFromTrash(docsDeps(), undoId, DEVICE_B))).code).toBe('trash-not-found');
  });

  it('gives back the couple and the children links when they are still valid', async () => {
    seedGuest(guest('g01', { partnerId: 'g02' }));
    seedGuest(guest('g02', { partnerId: 'g01' }));
    seedGuest(guest('c01', { ageGroup: 'child', parentIds: ['g01'] }));
    const undoId = await remove('g01');
    expect((await stored('c01'))?.parentIds).toEqual([]);
    await restoreFromTrash(docsDeps(), undoId, DEVICE_A);
    expect((await stored('g01'))?.partnerId).toBe('g02');
    expect((await stored('g02'))?.partnerId).toBe('g01');
    expect((await stored('c01'))?.parentIds).toEqual(['g01']);
  });

  it('drops links that are no longer valid', async () => {
    seedGuest(guest('g01', { partnerId: 'g02' }));
    seedGuest(guest('g02', { partnerId: 'g01' }));
    seedGuest(guest('g03'));
    const undoId = await remove('g01');
    await patch('g02', { partnerId: 'g03' });
    await restoreFromTrash(docsDeps(), undoId, DEVICE_A);
    expect(await stored('g01')).not.toHaveProperty('partnerId');
    expect((await stored('g02'))?.partnerId).toBe('g03');
  });

  it('an adult child gets her parent back, and keeps her own parents on restore', async () => {
    seedGuest(guest('g01'));
    seedGuest(guest('a01', { parentIds: ['g01'] }));
    const undoParent = await remove('g01');
    expect((await stored('a01'))?.parentIds).toEqual([]);
    await restoreFromTrash(docsDeps(), undoParent, DEVICE_A);
    expect((await stored('a01'))?.parentIds).toEqual(['g01']);
    const undoChild = await remove('a01');
    await restoreFromTrash(docsDeps(), undoChild, DEVICE_A);
    expect((await stored('a01'))?.parentIds).toEqual(['g01']);
  });

  it('a restored parent is not linked back to someone now on the crew', async () => {
    seedGuest(guest('g01'));
    seedGuest(guest('a01', { parentIds: ['g01'] }));
    const undoId = await remove('g01');
    await patch('a01', { ageGroup: 'staff', parentIds: [] });
    await restoreFromTrash(docsDeps(), undoId, DEVICE_A);
    expect((await stored('a01'))?.parentIds).toEqual([]);
  });

  it('restores a chosen budget as received when another was chosen meanwhile', async () => {
    seedBudget(budget('b01', { status: 'chosen' }));
    seedBudget(budget('b02'));
    const undoId = await remove('b01', 'budget');
    await patch('b02', { status: 'chosen' }, 'budget');
    const restored = await restoreFromTrash(docsDeps(), undoId, DEVICE_A);
    expect(restored.doc).toMatchObject({ status: 'received' });
  });

  it('a restored family box draws its lines again to the boxes that still exist', async () => {
    seedGroup(
      affinityGroup('f1', {
        links: [
          { groupId: 'f2', kind: 'friends' },
          { groupId: 'f3', kind: 'acquaintances' },
        ],
      })
    );
    seedGroup(affinityGroup('f2', { links: [{ groupId: 'f1', kind: 'friends' }] }));
    seedGroup(affinityGroup('f3', { links: [{ groupId: 'f1', kind: 'acquaintances' }] }));
    const undoId = await remove('f1', 'group');
    await remove('f3', 'group');
    const restored = await restoreFromTrash(docsDeps(), undoId, DEVICE_A);
    expect(restored.doc).toMatchObject({ links: [{ groupId: 'f2', kind: 'friends' }] });
    expect(restored.doc).not.toHaveProperty('deletedAt');
    expect((await docsDeps().docs.group.get('f2'))?.doc.links).toEqual([{ groupId: 'f1', kind: 'friends' }]);
  });

  it('cleans expired entries lazily: the entry and its tombstone go, a later delete of the same doc stays', async () => {
    seedGuest(guest('g01'));
    seedGuest(guest('g02'));
    const first = await remove('g01');
    await restoreFromTrash(docsDeps(), first, DEVICE_A);
    await remove('g02');
    clock += 3 * DAY;
    const second = await remove('g01');
    clock += 5 * DAY;
    const left = await listTrash(docsDeps());
    expect(left.map(item => item.undoId)).toEqual([second]);
    expect(
      rows('Guests')
        .map(row => row.rowKey)
        .sort()
    ).toEqual(['g01']);
    expect(rows('Meta')).toHaveLength(1);
    expect((await refusalOf(restoreFromTrash(docsDeps(), first, DEVICE_A))).code).toBe('trash-not-found');
  });

  it('empties the trash: nothing restorable, young tombstones kept, old ones hard-deleted', async () => {
    seedGuest(guest('old', { deletedAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' }));
    seedGuest(guest('g01'));
    const undoId = await remove('g01');
    expect(await emptyTrash(docsDeps())).toEqual({ deleted: 1 });
    expect(await listTrash(docsDeps())).toEqual([]);
    expect(rows('Guests').map(row => [row.rowKey, row['deletedAt']])).toEqual([['g01', '2026-12-02T10:00:01.000Z']]);
    expect((await refusalOf(restoreFromTrash(docsDeps(), undoId, DEVICE_A))).code).toBe('trash-not-found');
  });

  it('answers the restored doc again when it is already back', async () => {
    seedGuest(guest('g01', { updatedAt: IMPORTED_AT }));
    const undoId = await remove('g01');
    const entry = await docsDeps().trash.get(undoId);
    await restoreFromTrash(docsDeps(), undoId, DEVICE_A);
    if (entry) {
      await docsDeps().trash.create([entry]);
    }
    expect((await restoreFromTrash(docsDeps(), undoId, DEVICE_A)).doc).toMatchObject({ id: 'g01' });
    expect(await docsDeps().trash.list()).toEqual([]);
  });

  describe('routes', () => {
    it('lists and restores for any device; empties for an admin only; logs restore and empty', async () => {
      const user = seedDevice('Guest A', 'user');
      const admin = seedDevice('Admin A', 'admin');
      seedGuest(guest('g01'));
      const undoId = await remove('g01');
      expect((await call('listTrash')).status).toBe(401);
      const listed = await call('listTrash', { headers: user.headers });
      expect(listed.body.map((item: { undoId: string }) => item.undoId)).toEqual([undoId]);

      const restored = await call('restoreTrash', { method: 'POST', headers: user.headers, params: { undoId } });
      expect([restored.status, restored.body.doc.id, restored.body.doc.updatedBy]).toEqual([200, 'g01', 'Guest A']);
      const missing = await call('restoreTrash', { method: 'POST', headers: user.headers, params: { undoId } });
      expect([missing.status, missing.body.code]).toEqual([404, 'trash-not-found']);
      const bad = await call('restoreTrash', { method: 'POST', headers: user.headers, params: { undoId: '../x' } });
      expect([bad.status, bad.body.code]).toEqual([400, 'invalid-id']);

      expect((await call('emptyTrash', { method: 'DELETE', headers: user.headers })).status).toBe(403);
      expect((await call('emptyTrash', { method: 'DELETE', headers: admin.headers })).body).toEqual({ deleted: 0 });

      const lines = rows('Auth')
        .filter(row => row.partitionKey === 'log')
        .map(row => [row['action'], row['status']])
        .sort();
      expect(lines).toEqual([
        ['emptyTrash', 200],
        ['emptyTrash', 403],
        ['restoreTrash', 200],
        ['restoreTrash', 400],
        ['restoreTrash', 404],
      ]);
    });
  });
});
