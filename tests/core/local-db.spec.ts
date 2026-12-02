import { TestBed } from '@angular/core/testing';

import { CURSOR_KINDS, LocalDb } from '@core/local-db';

import { guest, T0, T1, useFakeIndexedDb } from '../helpers/sync';

import type { ConflictRecord } from '@core/local-db';

const OP = { opId: 'op-1', target: 'guest', docId: 'g1', action: 'patch', fields: { rsvp: 'confirmed' } } as const;

const CONFLICT: ConflictRecord = {
  opId: 'op-9',
  target: 'guest',
  docId: 'g1',
  action: 'patch',
  fields: { dietary: 'Vegetarian' },
  conflicts: [{ field: 'dietary', mine: 'Vegetarian', server: 'Gluten free', serverBy: 'Guest B', serverAt: T1 }],
  serverDoc: guest('g1'),
  choices: {},
  at: T0,
};

describe('LocalDb', () => {
  useFakeIndexedDb();

  it('drops a cursor saved by a version that synced fewer kinds: the next sync is a full one', async () => {
    const db = TestBed.inject(LocalDb);
    await db.open('device-1');
    await db.apply({ docs: [{ kind: 'guest', doc: guest('g1') }], meta: { cursor: T1, syncedAt: T1 } });
    TestBed.resetTestingModule();
    const old = await TestBed.inject(LocalDb).open('device-1');
    expect(old.cursor).toBeNull();
    // The copy itself stays (it shows until the full answer replaces it).
    expect(old.docs).toEqual([{ kind: 'guest', doc: guest('g1') }]);
    await TestBed.inject(LocalDb).apply({ meta: { cursor: T1, cursorKinds: 'guest,budget,task,table' } });
    TestBed.resetTestingModule();
    expect((await TestBed.inject(LocalDb).open('device-1')).cursor).toBeNull();
  });

  it('keeps docs, meta, queue and conflicts across a reload', async () => {
    const db = TestBed.inject(LocalDb);
    await db.open('device-1');
    await db.apply({
      docs: [{ kind: 'guest', doc: guest('g1') }],
      meta: { cursor: T1, cursorKinds: CURSOR_KINDS, syncedAt: T1 },
      putConflicts: [CONFLICT],
    });
    const seq = await db.addOp({ op: OP, at: T0, sent: false });

    TestBed.resetTestingModule();
    const snapshot = await TestBed.inject(LocalDb).open('device-1');

    expect(snapshot.docs).toEqual([{ kind: 'guest', doc: guest('g1') }]);
    expect(snapshot.cursor).toBe(T1);
    expect(snapshot.syncedAt).toBe(T1);
    expect(snapshot.queue).toEqual([{ seq, op: OP, at: T0, sent: false }]);
    expect(snapshot.conflicts).toEqual([CONFLICT]);
  });

  it('keeps queue order and removes ops by seq', async () => {
    const db = TestBed.inject(LocalDb);
    await db.open('device-1');
    const first = await db.addOp({ op: { ...OP, opId: 'a' }, at: T0, sent: false });
    const second = await db.addOp({ op: { ...OP, opId: 'b' }, at: T0, sent: false });
    await db.apply({ removeOps: [first] });

    const snapshot = await db.open('device-1');
    expect(second).toBeGreaterThan(first);
    expect(snapshot.queue.map(entry => entry.op.opId)).toEqual(['b']);
  });

  it('a full sync replaces the docs', async () => {
    const db = TestBed.inject(LocalDb);
    await db.open('device-1');
    await db.apply({ docs: [{ kind: 'guest', doc: guest('g1') }] });
    await db.apply({ clearDocs: true, docs: [{ kind: 'guest', doc: guest('g2') }] });
    expect((await db.open('device-1')).docs.map(d => d.doc.id)).toEqual(['g2']);
  });

  it('never shows a copy to another identity: it is wiped on open', async () => {
    const db = TestBed.inject(LocalDb);
    await db.open('device-1');
    await db.apply({ docs: [{ kind: 'guest', doc: guest('g1') }], meta: { cursor: T1 } });
    await db.addOp({ op: OP, at: T0, sent: false });

    const other = await db.open('device-2');
    expect(other).toEqual({ docs: [], queue: [], conflicts: [], cursor: null, syncedAt: null, event: null });
    expect((await db.open('device-1')).docs).toEqual([]);
  });

  it('clears everything on sign-out', async () => {
    const db = TestBed.inject(LocalDb);
    await db.open('device-1');
    await db.apply({ docs: [{ kind: 'guest', doc: guest('g1') }], putConflicts: [CONFLICT] });
    await db.addOp({ op: OP, at: T0, sent: false });
    await db.clear();

    const snapshot = await db.open('device-1');
    expect(snapshot.docs).toEqual([]);
    expect(snapshot.queue).toEqual([]);
    expect(snapshot.conflicts).toEqual([]);
  });

  it('falls back to memory only when IndexedDB throws, without failing any call', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('private mode', 'InvalidStateError');
    });
    const db = TestBed.inject(LocalDb);

    expect((await db.open('device-1')).docs).toEqual([]);
    await expect(db.apply({ docs: [{ kind: 'guest', doc: guest('g1') }] })).resolves.toBeUndefined();
    const first = await db.addOp({ op: OP, at: T0, sent: false });
    const second = await db.addOp({ op: OP, at: T0, sent: false });
    await expect(db.clear()).resolves.toBeUndefined();

    expect(db.persistent()).toBe(false);
    expect(second).toBe(first + 1);
  });

  it('falls back to memory only when there is no IndexedDB at all', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('indexedDB', undefined);
    const db = TestBed.inject(LocalDb);
    expect((await db.open('device-1')).queue).toEqual([]);
    expect(db.persistent()).toBe(false);
    vi.unstubAllGlobals();
  });
});
