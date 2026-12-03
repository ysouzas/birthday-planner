import { TestBed } from '@angular/core/testing';

import { Announcer } from '@core/announcer';
import { LocalDb } from '@core/local-db';
import { MutationQueue } from '@core/mutation-queue';
import { Toasts } from '@core/toasts';
import { TrashState } from '@core/trash-state';
import { UNDO_WAIT_MS, Undo } from '@core/undo';

import { useDeviceLanguage } from '../helpers/language';
import { guest, T0, T1, until, useFakeIndexedDb } from '../helpers/sync';

import type { NewOp } from '@core/mutation-queue';

const REMOVE_A: NewOp = { target: 'guest', docId: 'a', action: 'delete', baseUpdatedAt: T0 };

async function setUp(language = 'en-US') {
  useDeviceLanguage(language);
  const trash = { restore: vi.fn<TrashState['restore']>().mockResolvedValue(true) };
  TestBed.configureTestingModule({ providers: [{ provide: TrashState, useValue: trash }] });
  const queue = TestBed.inject(MutationQueue);
  queue.restore(await TestBed.inject(LocalDb).open('device-1'));
  const toasts = TestBed.inject(Toasts);
  const announcer = TestBed.inject(Announcer);
  const announce = vi.spyOn(announcer, 'announce');
  return { queue, trash, toasts, announce, undo: TestBed.inject(Undo) };
}

/** Taps Undo on the newest toast. */
async function tapUndo(toasts: Toasts): Promise<void> {
  const toast = toasts.toasts().at(-1);
  if (toast) {
    await toasts.act(toast.id);
  }
}

describe('Undo', () => {
  useFakeIndexedDb();

  it('offers "moved to the trash" with Undo, in Portuguese and English', async () => {
    const { toasts, undo } = await setUp('pt-BR');
    undo.offerDelete('op-1', 'Guest A');
    const [toast] = toasts.toasts();
    expect(toast?.message).toBe('Guest A foi para a lixeira');
    expect(toast?.action?.label).toBe('Desfazer');

    TestBed.resetTestingModule();
    const english = await setUp('en-US');
    english.undo.offerDelete('op-1', 'Guest A');
    expect(english.toasts.toasts()[0]?.message).toBe('Guest A moved to the trash');
    expect(english.toasts.toasts()[0]?.action?.label).toBe('Undo');
  });

  it('without an opId (signed out meanwhile) the toast has no Undo', async () => {
    const { toasts, undo } = await setUp();
    undo.offerDelete(undefined, 'Guest A');
    expect(toasts.toasts()[0]?.action).toBeNull();
  });

  it('a delete not sent yet is withdrawn from the queue, never reaching the server', async () => {
    const { queue, trash, toasts, announce, undo } = await setUp();
    undo.offerDelete(await queue.enqueue(REMOVE_A), 'Guest A');
    await tapUndo(toasts);

    expect(queue.pendingCount()).toBe(0);
    expect(trash.restore).not.toHaveBeenCalled();
    expect(announce).toHaveBeenLastCalledWith('Guest A is back.');
    expect(toasts.toasts()).toEqual([]);
  });

  it("a delete the server applied comes back from the trash with the server's undoId", async () => {
    const { queue, trash, toasts, announce, undo } = await setUp();
    const opId = (await queue.enqueue(REMOVE_A)) ?? '';
    undo.offerDelete(opId, 'Guest A');
    await queue.take(1);
    await queue.settle([{ opId, status: 'applied', doc: guest('a', { deletedAt: T1 }), undoId: 'undo-a' }]);
    await tapUndo(toasts);

    expect(trash.restore).toHaveBeenCalledWith('undo-a');
    expect(announce).toHaveBeenLastCalledWith('Guest A is back.');
  });

  it('a delete on its way waits for its answer, then restores', async () => {
    const { queue, trash, toasts, undo } = await setUp();
    const opId = (await queue.enqueue(REMOVE_A)) ?? '';
    undo.offerDelete(opId, 'Guest A');
    await queue.take(1);
    const undoing = tapUndo(toasts);
    await until(() => toasts.toasts()[0]?.busy === true);
    await queue.settle([{ opId, status: 'applied', doc: guest('a', { deletedAt: T1 }), undoId: 'undo-a' }]);
    await undoing;
    expect(trash.restore).toHaveBeenCalledWith('undo-a');
  });

  it('sent but never answered (offline after sending): points to the trash instead of guessing', async () => {
    const { queue, trash, toasts, undo } = await setUp();
    const opId = (await queue.enqueue(REMOVE_A)) ?? '';
    undo.offerDelete(opId, 'Guest A');
    await queue.take(1);
    const answerOf = vi.spyOn(queue, 'answerOf').mockResolvedValue(undefined);
    await tapUndo(toasts);

    expect(answerOf).toHaveBeenCalledWith(opId, UNDO_WAIT_MS);
    expect(trash.restore).not.toHaveBeenCalled();
    expect(queue.pendingCount()).toBe(1);
    const [toast] = toasts.toasts();
    expect(toast?.message).toBe('Could not undo here. Restore Guest A from the Trash, under More.');
    expect(toast?.action).toBeNull();
  });

  it('a restore that fails (offline, already gone) also points to the trash', async () => {
    const { queue, trash, toasts, undo } = await setUp();
    trash.restore.mockResolvedValue(false);
    const opId = (await queue.enqueue(REMOVE_A)) ?? '';
    undo.offerDelete(opId, 'Guest A');
    await queue.take(1);
    await queue.settle([{ opId, status: 'applied', doc: guest('a', { deletedAt: T1 }), undoId: 'undo-a' }]);
    await tapUndo(toasts);
    expect(toasts.toasts()[0]?.message).toContain('Could not undo here');
  });
});
