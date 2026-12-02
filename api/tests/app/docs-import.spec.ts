import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'));
vi.mock('@azure/functions', () => import('../support/fake-functions.js'));

import '../../src/functions/data.js';

import { exportAll, importFile, parseImportMode } from '../../src/app/docs/import.js';
import { Refusal } from '../../src/app/errors.js';
import { resetAuthCache } from '../../src/lib/auth.js';
import { resetClock, setClock } from '../../src/lib/clock.js';
import { docsDeps } from '../../src/lib/docs.js';
import { resetThrottle } from '../../src/lib/rate-limit.js';
import { validateImport } from '../../src/shared/import.js';
import { seedDevice } from '../support/devices.js';
import {
  ADMIN,
  affinityGroup,
  budget,
  eventDoc,
  guest,
  seedBudget,
  seedEvent,
  seedGroup,
  seedGuest,
} from '../support/docs.js';
import { call } from '../support/fake-functions.js';
import { resetStore, rows } from '../support/fake-tables.js';

const NOW = '2026-12-02T10:00:00.000Z';

/** A small fictitious import file (schemaVersion 1). */
const file = (fields: Record<string, unknown> = {}) => ({
  app: 'birthday-planner',
  schemaVersion: 1,
  event: { name: 'Festa de 1 ano', date: '2027-03-06' },
  guests: [
    { id: 'g01', order: 1, name: 'Convidado A', ageGroup: 'adult', rsvp: 'confirmed', partnerId: 'g02' },
    { id: 'g02', order: 2, name: 'Convidado B', ageGroup: 'adult', rsvp: 'pending', partnerId: 'g01' },
    { id: 'c01', order: 3, name: 'Criança C', ageGroup: 'child', rsvp: 'pending', parentIds: ['g01', 'g02'] },
  ],
  budgets: [
    {
      id: 'b01',
      category: 'venue',
      vendor: 'Espaço A',
      title: 'Proposta 1',
      status: 'chosen',
      pricingMode: 'perPerson',
      priceTiers: [{ fromAdults: 1, adultPrice: 30 }],
    },
  ],
  tasks: [{ id: 't01', title: 'Task A' }],
  tables: [],
  ...fields,
});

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

describe('app/docs import and export', () => {
  beforeEach(() => {
    process.env['STORAGE_CONNECTION_STRING'] = 'UseDevelopmentStorage=true';
    resetStore();
    resetAuthCache();
    resetThrottle();
    setClock(() => Date.parse(NOW));
  });

  afterEach(() => resetClock());

  it('merges into an empty event: everything created, the caller as author', async () => {
    const outcome = await importFile(docsDeps(), file(), 'merge', false, ADMIN);
    expect(outcome).toEqual({
      dryRun: false,
      mode: 'merge',
      summary: { guests: 3, staff: 0, budgets: 1, tasks: 1, tables: 0, groups: 0 },
      warnings: [],
      changes: { created: 5, updated: 0, unchanged: 0, deleted: 0 },
      event: 'created',
    });
    const stored = (await docsDeps().docs.guest.get('g01'))?.doc;
    expect(stored).toMatchObject({ name: 'Convidado A', partnerId: 'g02', updatedAt: NOW, updatedBy: 'Admin A' });
    expect((await docsDeps().event.get())?.doc).toMatchObject({ name: 'Festa de 1 ano', date: '2027-03-06' });
  });

  it('merges by id: unchanged docs are not rewritten, changed ones get a new updatedAt, others are kept', async () => {
    await importFile(docsDeps(), file(), 'merge', false, ADMIN);
    seedGuest(guest('x01', { partnerId: 'g01' }));
    seedBudget(budget('x02', { status: 'chosen' }));
    setClock(() => Date.parse('2026-12-02T11:00:00.000Z'));
    const changed = file();
    changed.guests[1] = { ...changed.guests[1], rsvp: 'confirmed' } as (typeof changed.guests)[number];
    const outcome = await importFile(docsDeps(), changed, 'merge', false, ADMIN);
    expect(outcome.changes).toEqual({ created: 0, updated: 3, unchanged: 4, deleted: 0 });
    expect(outcome.event).toBe('unchanged');
    const g01 = (await docsDeps().docs.guest.get('g01'))?.doc;
    expect(g01?.updatedAt).toBe(NOW);
    expect((await docsDeps().docs.guest.get('g02'))?.doc.updatedAt).toBe('2026-12-02T11:00:00.000Z');
    // Kept docs: a one-sided couple is dropped, a second chosen budget in the category is demoted.
    expect((await docsDeps().docs.guest.get('x01'))?.doc).not.toHaveProperty('partnerId');
    expect((await docsDeps().docs.budget.get('x02'))?.doc.status).toBe('received');
  });

  it('imports family boxes; a kept box loses a line the file no longer shows back', async () => {
    seedGroup(affinityGroup('x01', { order: 9, links: [{ groupId: 'f1', kind: 'friends' }] }));
    const groups = [
      { id: 'f1', name: 'Família A', links: [{ groupId: 'f2', kind: 'acquaintances' }] },
      { id: 'f2', name: 'Família B', links: [{ groupId: 'f1', kind: 'acquaintances' }] },
    ];
    const outcome = await importFile(docsDeps(), file({ groups }), 'merge', false, ADMIN);
    expect(outcome.summary.groups).toBe(2);
    expect((await docsDeps().docs.group.get('f2'))?.doc).toMatchObject({ name: 'Família B', order: 2 });
    expect((await docsDeps().docs.group.get('x01'))?.doc.links).toEqual([]);
    const exported = await exportAll(docsDeps());
    expect(exported.groups.map(group => group.id)).toEqual(['f1', 'f2', 'x01']);
  });

  it('replaces: what the file does not name goes to the trash; deleted docs named again come back', async () => {
    seedEvent(eventDoc({ name: 'Old name', plannedBudget: 5000 }));
    seedGuest(guest('x01'));
    seedGuest(guest('g01', { deletedAt: '2026-12-01T00:00:00.000Z' }));
    const outcome = await importFile(docsDeps(), file({ event: { date: '2027-03-06' } }), 'replace', false, ADMIN);
    expect(outcome.changes).toEqual({ created: 5, updated: 0, unchanged: 0, deleted: 1 });
    expect(rows('Guests').find(row => row.rowKey === 'x01')).toMatchObject({ deletedAt: NOW });
    expect(rows('Guests').find(row => row.rowKey === 'g01')).not.toHaveProperty('deletedAt');
    const trash = await docsDeps().trash.list();
    expect(trash.map(entry => [entry.docId, entry.deletedBy])).toEqual([['x01', 'Admin A']]);
    const event = (await docsDeps().event.get())?.doc;
    expect(event).toMatchObject({ name: 'Old name', date: '2027-03-06' });
    expect(event).not.toHaveProperty('plannedBudget');
  });

  it('counts a dry run without writing anything', async () => {
    seedGuest(guest('x01'));
    const outcome = await importFile(docsDeps(), file(), 'replace', true, ADMIN);
    expect(outcome).toMatchObject({ dryRun: true, changes: { created: 5, updated: 0, unchanged: 0, deleted: 1 } });
    expect(rows('Guests').map(row => row.rowKey)).toEqual(['x01']);
    expect(rows('Meta')).toEqual([]);
  });

  it('refuses a file with problems whole, with the issue list', async () => {
    const broken = file({ guests: [{ id: 'g01', name: 'Convidado A', ageGroup: 'adult', rsvp: 'yes' }] });
    const refusal = await refusalOf(importFile(docsDeps(), broken, 'merge', false, ADMIN));
    expect(refusal.code).toBe('import-invalid');
    expect(refusal.details).toEqual({
      issues: [{ code: 'field-invalid', params: { field: 'guests[0].rsvp' } }],
      warnings: [],
      summary: null,
    });
    expect(rows('Guests')).toEqual([]);
    const empty = await refusalOf(
      importFile(docsDeps(), file({ guests: [], budgets: [], tasks: [] }), 'replace', false, ADMIN)
    );
    expect(empty.code).toBe('import-replace-empty');
  });

  it('reads the mode, merge when left out', () => {
    expect(parseImportMode(null)).toBe('merge');
    expect(parseImportMode('replace')).toBe('replace');
    expect(() => parseImportMode('wipe')).toThrow(Refusal);
  });

  it('exports active docs in a file that validates and imports back unchanged', async () => {
    await importFile(docsDeps(), file(), 'merge', false, ADMIN);
    seedGuest(guest('gone', { deletedAt: NOW }));
    const exported = await exportAll(docsDeps());
    expect(exported).toMatchObject({ app: 'birthday-planner', schemaVersion: 1, exportedAt: NOW });
    expect(exported.guests.map(doc => doc.id)).toEqual(['g01', 'g02', 'c01']);
    expect(JSON.stringify(exported)).not.toContain('updatedAt');
    const checked = validateImport(JSON.parse(JSON.stringify(exported)));
    expect(checked.issues).toEqual([]);
    const again = await importFile(docsDeps(), exported, 'merge', true, ADMIN);
    expect(again.changes).toEqual({ created: 0, updated: 0, unchanged: 5, deleted: 0 });
    expect(again.event).toBe('unchanged');
  });

  describe('routes', () => {
    it('are admin only, logged, rate limited, and answer issues in a 400 body', async () => {
      const user = seedDevice('Guest A', 'user');
      const admin = seedDevice('Admin A', 'admin');
      expect((await call('importData', { method: 'POST', headers: user.headers, body: file() })).status).toBe(403);
      expect((await call('exportData', { headers: user.headers })).status).toBe(403);

      const preview = await call('importData', {
        method: 'POST',
        headers: admin.headers,
        query: { mode: 'merge', dryRun: '1' },
        body: file(),
      });
      expect([preview.status, preview.body.dryRun, preview.body.changes.created]).toEqual([200, true, 5]);

      const bad = await call('importData', { method: 'POST', headers: admin.headers, body: { schemaVersion: 2 } });
      expect(bad.status).toBe(400);
      expect(bad.body).toEqual({
        error: 'The file has problems: nothing was imported',
        code: 'import-invalid',
        issues: [{ code: 'import-schema-version', params: { version: 2 } }],
        warnings: [],
        summary: null,
      });
      expect(
        (await call('importData', { method: 'POST', headers: admin.headers, query: { mode: 'x' }, body: file() }))
          .status
      ).toBe(400);

      const exported = await call('exportData', { headers: admin.headers });
      expect(exported.status).toBe(200);
      expect(exported.headers['content-disposition']).toContain('attachment');

      // Five writing calls an hour: the bad file and the bad mode counted too.
      for (let i = 0; i < 3; i++) {
        expect((await call('importData', { method: 'POST', headers: admin.headers, body: file() })).status).toBe(200);
      }
      const limited = await call('importData', { method: 'POST', headers: admin.headers, body: file() });
      expect([limited.status, limited.body.code]).toEqual([429, 'rate-limited']);

      const actions = rows('Auth')
        .filter(row => row.partitionKey === 'log')
        .map(row => `${row['action']} ${row['status']}`)
        .sort();
      expect(actions).toEqual([
        'exportData 200',
        'exportData 403',
        'importData 200',
        'importData 200',
        'importData 200',
        'importData 200',
        'importData 400',
        'importData 400',
        'importData 403',
      ]);
    });
  });
});
