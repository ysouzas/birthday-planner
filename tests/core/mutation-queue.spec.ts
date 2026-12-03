import { TestBed } from '@angular/core/testing';

import { emptySnapshot, LocalDb } from '@core/local-db';
import { MutationQueue } from '@core/mutation-queue';
import { EVENT_DOC_ID } from '@shared/sync';

import { guest, T0, T1, T2, useFakeIndexedDb } from '../helpers/sync';

import type { NewOp } from '@core/mutation-queue';
import type { FieldConflict } from '@shared/sync';

const patch = (docId: string, fields: Record<string, unknown>, baseUpdatedAt = T0): NewOp => ({
  target: 'guest',
  docId,
  action: 'patch',
  fields,
  baseUpdatedAt,
});

const clash = (field: string, mine: unknown, server: unknown): FieldConflict => ({
  field,
  mine,
  server,
  serverBy: 'Guest B',
  serverAt: T1,
});

async function setup() {
  const db = TestBed.inject(LocalDb);
  const queue = TestBed.inject(MutationQueue);
  queue.restore(await db.open('device-1'));
  return { db, queue };
}

describe('MutationQueue', () => {
  useFakeIndexedDb();

  it('persists a change before the screen sees it, with a fresh opId', async () => {
    const { db, queue } = await setup();
    const seenWhenWriting: number[] = [];
    const addOp = db.addOp.bind(db);
    vi.spyOn(db, 'addOp').mockImplementation(entry => {
      seenWhenWriting.push(queue.ops().length);
      return addOp(entry);
    });

    await queue.enqueue(patch('g1', { rsvp: 'confirmed' }), T0);

    expect(seenWhenWriting).toEqual([0]);
    expect(queue.pendingCount()).toBe(1);
    expect(queue.ops()[0].op.opId).toMatch(/^[0-9a-f-]{36}$/);
    expect((await db.open('device-1')).queue).toEqual(queue.ops());
  });

  it('waits for the copy to load before queueing', async () => {
    const queue = TestBed.inject(MutationQueue);
    const pending = queue.enqueue(patch('g1', { rsvp: 'confirmed' }));
    await Promise.resolve();
    expect(queue.pendingCount()).toBe(0);
    queue.restore(emptySnapshot());
    await pending;
    expect(queue.pendingCount()).toBe(1);
  });

  it('tells listeners about every new change', async () => {
    const { queue } = await setup();
    const listener = vi.fn();
    const unsubscribe = queue.onEnqueue(listener);
    await queue.enqueue(patch('g1', { rsvp: 'confirmed' }));
    unsubscribe();
    await queue.enqueue(patch('g2', { rsvp: 'confirmed' }));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('coalesces consecutive patches to the same doc and field, keeping the first base', async () => {
    const { db, queue } = await setup();
    await queue.enqueue(patch('g1', { rsvp: 'confirmed' }, T0));
    await queue.enqueue(patch('g1', { rsvp: 'declined' }, T1));

    expect(queue.ops()).toHaveLength(1);
    expect(queue.ops()[0].op).toMatchObject({ fields: { rsvp: 'declined' }, baseUpdatedAt: T0 });
    expect((await db.open('device-1')).queue[0].op.fields).toEqual({ rsvp: 'declined' });
  });

  it('does not coalesce other fields, other docs, or an op already sent', async () => {
    const { queue } = await setup();
    await queue.enqueue(patch('g1', { rsvp: 'confirmed' }));
    await queue.enqueue(patch('g1', { phone: '000' }));
    await queue.enqueue(patch('g2', { phone: '000' }));
    await queue.take(10);
    await queue.enqueue(patch('g2', { phone: '111' }));

    expect(queue.ops().map(e => [e.op.docId, e.op.fields])).toEqual([
      ['g1', { rsvp: 'confirmed' }],
      ['g1', { phone: '000' }],
      ['g2', { phone: '000' }],
      ['g2', { phone: '111' }],
    ]);
  });

  it('never merges two lines drawn on the same box: each pair is its own change', async () => {
    const { queue } = await setup();
    const line = (groupId: string): NewOp => ({
      target: 'group',
      docId: 'f1',
      action: 'patch',
      fields: { link: { groupId, kind: 'friends' } },
    });
    await queue.enqueue(line('f2'));
    await queue.enqueue(line('f3'));
    expect(queue.ops().map(e => e.op.fields)).toEqual([
      { link: { groupId: 'f2', kind: 'friends' } },
      { link: { groupId: 'f3', kind: 'friends' } },
    ]);
  });

  it('takes chunks in order and marks them sent', async () => {
    const { db, queue } = await setup();
    for (const id of ['a', 'b', 'c']) {
      await queue.enqueue(patch(id, { rsvp: 'confirmed' }));
    }
    const chunk = await queue.take(2);
    expect(chunk.map(e => e.op.docId)).toEqual(['a', 'b']);
    expect(queue.ops().map(e => e.sent)).toEqual([true, true, false]);
    expect((await db.open('device-1')).queue.map(e => e.sent)).toEqual([true, true, false]);
  });

  it('settles applied, conflict and refused answers, and keeps ops without one', async () => {
    const { db, queue } = await setup();
    for (const id of ['a', 'b', 'c', 'd']) {
      await queue.enqueue(patch(id, { dietary: 'Vegetarian' }));
    }
    const [a, b, c] = (await queue.take(4)).map(e => e.op.opId);

    const settled = await queue.settle([
      { opId: a, status: 'applied', doc: guest('a', { updatedAt: T2 }) },
      {
        opId: b,
        status: 'conflict',
        doc: guest('b', { updatedAt: T1 }),
        conflicts: [clash('dietary', 'Vegetarian', 'Gluten free')],
      },
      { opId: c, status: 'refused', error: { code: 'doc-not-found' } },
    ]);

    expect(settled.settled).toBe(3);
    expect(settled.docs.map(d => d.doc.id)).toEqual(['a', 'b']);
    expect(queue.ops().map(e => e.op.docId)).toEqual(['d']);
    expect(queue.conflicts()).toMatchObject([{ opId: b, docId: 'b', fields: { dietary: 'Vegetarian' }, choices: {} }]);
    expect(queue.refused()).toEqual([{ opId: c, target: 'guest', docId: 'c', issue: { code: 'doc-not-found' } }]);

    const stored = await db.open('device-1');
    expect(stored.queue.map(e => e.op.docId)).toEqual(['d']);
    expect(stored.conflicts.map(r => r.opId)).toEqual([b]);

    queue.dismissRefused(c);
    expect(queue.refused()).toEqual([]);
  });

  it('keeps an op the server refused as busy and sends it again', async () => {
    const { queue } = await setup();
    await queue.enqueue(patch('a', { rsvp: 'confirmed' }));
    const [sent] = await queue.take(1);

    const settled = await queue.settle([{ opId: sent.op.opId, status: 'refused', error: { code: 'doc-busy' } }]);

    expect(settled.settled).toBe(0);
    expect(queue.refused()).toEqual([]);
    expect((await queue.take(1)).map(e => e.op.opId)).toEqual([sent.op.opId]);
  });

  it('drops an event change refused as admin only, for good, and keeps the rest of the queue', async () => {
    const { db, queue } = await setup();
    await queue.enqueue({
      target: 'event',
      docId: EVENT_DOC_ID,
      action: 'patch',
      fields: { tableLayout: 'rows' },
      baseUpdatedAt: T0,
    });
    await queue.enqueue(patch('a', { rsvp: 'confirmed' }));
    const [sent] = await queue.take(1);

    const settled = await queue.settle([
      { opId: sent.op.opId, status: 'refused', error: { code: 'event-admin-only' } },
    ]);

    expect(settled.settled).toBe(1);
    expect(queue.refused()).toEqual([
      { opId: sent.op.opId, target: 'event', docId: EVENT_DOC_ID, issue: { code: 'event-admin-only' } },
    ]);
    expect((await queue.take(5)).map(e => e.op.docId)).toEqual(['a']);
    expect((await db.open('device-1')).queue.map(e => e.op.target)).toEqual(['guest']);
  });

  it('rebases later ops on the same doc onto the version the server just stored', async () => {
    const { queue } = await setup();
    await queue.enqueue(patch('g1', { rsvp: 'confirmed' }, T0));
    const [sent] = await queue.take(1);
    await queue.enqueue(patch('g1', { phone: '000' }, T0));

    await queue.settle([{ opId: sent.op.opId, status: 'applied', doc: guest('g1', { updatedAt: T2 }) }]);

    expect(queue.ops().map(e => e.op.baseUpdatedAt)).toEqual([T2]);
  });

  describe('undo of a delete', () => {
    const remove = (docId: string): NewOp => ({ target: 'guest', docId, action: 'delete', baseUpdatedAt: T0 });

    it('returns the opId that carries a change (the merged one when patches coalesce)', async () => {
      const { queue } = await setup();
      const first = await queue.enqueue(patch('g1', { rsvp: 'confirmed' }));
      const merged = await queue.enqueue(patch('g1', { rsvp: 'declined' }));
      expect(first).toBe(queue.ops()[0]?.op.opId);
      expect(merged).toBe(first);
    });

    it('withdraws a delete never sent, from memory and from disk, and leaves the rest', async () => {
      const { db, queue } = await setup();
      await queue.enqueue(patch('g1', { rsvp: 'confirmed' }));
      const opId = (await queue.enqueue(remove('g2'))) ?? '';

      expect(await queue.withdrawDelete(opId)).toBe(true);
      expect(queue.ops().map(entry => entry.op.docId)).toEqual(['g1']);
      expect((await db.open('device-1')).queue).toEqual(queue.ops());
      expect(await queue.withdrawDelete(opId)).toBe(false);
    });

    it('never withdraws a delete already sent, nor another kind of op', async () => {
      const { queue } = await setup();
      const patchId = (await queue.enqueue(patch('g1', { rsvp: 'confirmed' }))) ?? '';
      const deleteId = (await queue.enqueue(remove('g2'))) ?? '';
      expect(await queue.withdrawDelete(patchId)).toBe(false);

      await queue.take(2);
      expect(await queue.withdrawDelete(deleteId)).toBe(false);
      expect(queue.pendingCount()).toBe(2);
    });

    it("keeps the server's undoId of an applied delete", async () => {
      const { queue } = await setup();
      const opId = (await queue.enqueue(remove('g2'))) ?? '';
      await queue.take(1);
      await queue.settle([{ opId, status: 'applied', doc: guest('g2', { deletedAt: T1 }), undoId: 'undo-1' }]);
      expect(await queue.answerOf(opId, 0)).toBe('undo-1');
      expect(await queue.answerOf('unknown', 0)).toBeUndefined();
    });

    it('waits for the answer to a delete on its way, up to the wait given', async () => {
      const { queue } = await setup();
      const opId = (await queue.enqueue(remove('g2'))) ?? '';
      const lost = (await queue.enqueue(remove('g3'))) ?? '';
      await queue.take(2);

      const answer = queue.answerOf(opId, 60_000);
      await queue.settle([{ opId, status: 'applied', doc: guest('g2', { deletedAt: T1 }), undoId: 'undo-2' }]);
      expect(await answer).toBe('undo-2');

      // Never answered (offline after sending): no undoId, the caller points to the trash.
      expect(await queue.answerOf(lost, 10)).toBeUndefined();
    });

    it('forgets the undoIds on reset', async () => {
      const { queue } = await setup();
      const opId = (await queue.enqueue(remove('g2'))) ?? '';
      await queue.take(1);
      await queue.settle([{ opId, status: 'applied', doc: guest('g2', { deletedAt: T1 }), undoId: 'undo-1' }]);
      queue.reset();
      expect(await queue.answerOf(opId, 0)).toBeUndefined();
    });
  });

  describe('conflict resolution', () => {
    async function withConflict(fields: Record<string, unknown>, conflicts: FieldConflict[]) {
      const ctx = await setup();
      await ctx.queue.enqueue(patch('g1', fields, T0));
      const [sent] = await ctx.queue.take(1);
      await ctx.queue.settle([
        { opId: sent.op.opId, status: 'conflict', doc: guest('g1', { updatedAt: T1 }), conflicts },
      ]);
      return { ...ctx, opId: sent.op.opId };
    }

    it('"keep mine" queues the patch again on top of the server version', async () => {
      const { queue, opId } = await withConflict({ dietary: 'Vegetarian' }, [
        clash('dietary', 'Vegetarian', 'Gluten free'),
      ]);
      await queue.resolve(opId, 'dietary', 'mine');

      expect(queue.conflicts()).toEqual([]);
      expect(queue.ops()).toHaveLength(1);
      expect(queue.ops()[0].op).toMatchObject({
        action: 'patch',
        fields: { dietary: 'Vegetarian' },
        baseUpdatedAt: T1,
      });
      expect(queue.ops()[0].op.opId).not.toBe(opId);
    });

    it('"use the other version" drops mine', async () => {
      const { db, queue, opId } = await withConflict({ dietary: 'Vegetarian' }, [
        clash('dietary', 'Vegetarian', 'Gluten free'),
      ]);
      await queue.resolve(opId, 'dietary', 'theirs');

      expect(queue.conflicts()).toEqual([]);
      expect(queue.ops()).toEqual([]);
      expect((await db.open('device-1')).conflicts).toEqual([]);
    });

    it('waits for every clashing field, then resends the kept ones with the fields that did not clash', async () => {
      const { queue, opId } = await withConflict({ dietary: 'Vegetarian', phone: '000', notes: 'Window seat' }, [
        clash('dietary', 'Vegetarian', 'Gluten free'),
        clash('phone', '000', '111'),
      ]);

      await queue.resolve(opId, 'dietary', 'theirs');
      expect(queue.conflicts()[0].choices).toEqual({ dietary: 'theirs' });
      expect(queue.ops()).toEqual([]);

      await queue.resolve(opId, 'phone', 'mine');
      expect(queue.conflicts()).toEqual([]);
      expect(queue.ops()[0].op.fields).toEqual({ phone: '000', notes: 'Window seat' });
    });

    it('ignores a field that is not in the conflict', async () => {
      const { queue, opId } = await withConflict({ dietary: 'Vegetarian' }, [
        clash('dietary', 'Vegetarian', 'Gluten free'),
      ]);
      await queue.resolve(opId, 'phone', 'mine');
      expect(queue.conflicts()).toHaveLength(1);
    });
  });

  it('forgets everything on reset, and work queued before it does not land', async () => {
    const { queue } = await setup();
    await queue.enqueue(patch('g1', { rsvp: 'confirmed' }));
    const late = queue.take(10);
    queue.reset();
    await late;
    expect(queue.ops()).toEqual([]);
    expect(queue.conflicts()).toEqual([]);
  });
});
