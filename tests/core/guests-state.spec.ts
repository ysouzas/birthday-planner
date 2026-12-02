import { TestBed } from '@angular/core/testing';

import { GuestsState } from '@core/guests-state';
import { MutationQueue } from '@core/mutation-queue';

import { seedGuests } from '../helpers/guests';
import { useFakeIndexedDb } from '../helpers/sync';

/** The ops waiting in the queue, as `docId action fields`. */
function queued() {
  return TestBed.inject(MutationQueue)
    .ops()
    .map(({ op }) => ({ docId: op.docId, action: op.action, fields: op.fields }));
}

describe('GuestsState', () => {
  useFakeIndexedDb();

  beforeEach(async () => {
    await seedGuests();
  });

  it('puts a new guest at the end of the list', () => {
    expect(TestBed.inject(GuestsState).nextOrder()).toBe(9);
  });

  it('sets the RSVP with a one-field patch', async () => {
    await TestBed.inject(GuestsState).setRsvp('g', 'confirmed');
    expect(queued()).toEqual([{ docId: 'g', action: 'patch', fields: { rsvp: 'confirmed' } }]);
  });

  it('clears an optional field with null', async () => {
    const state = TestBed.inject(GuestsState);
    await state.update('a', { dietary: null });
    expect(queued()).toEqual([{ docId: 'a', action: 'patch', fields: { dietary: null } }]);
  });

  it('pairs two adults on both sides and unpairs their former partners', async () => {
    const state = TestBed.inject(GuestsState);
    expect(await state.setPartner('a', 'd')).toEqual([]);
    expect(queued()).toEqual([
      { docId: 'a', action: 'patch', fields: { partnerId: 'd' } },
      { docId: 'd', action: 'patch', fields: { partnerId: 'a' } },
      { docId: 'b', action: 'patch', fields: { partnerId: null } },
      { docId: 'e', action: 'patch', fields: { partnerId: null } },
    ]);
    expect(state.get('a')?.partnerId).toBe('d');
    expect(state.get('d')?.partnerId).toBe('a');
  });

  it('refuses a couple the rules do not allow, writing nothing', async () => {
    const state = TestBed.inject(GuestsState);
    expect(await state.setPartner('a', 'c')).toEqual([{ code: 'guest-partner-invalid' }]);
    expect(queued()).toEqual([]);
  });

  it('unpairs both sides', async () => {
    await TestBed.inject(GuestsState).clearPartner('a');
    expect(queued()).toEqual([
      { docId: 'a', action: 'patch', fields: { partnerId: null } },
      { docId: 'b', action: 'patch', fields: { partnerId: null } },
    ]);
  });

  it('a pairing after an unpairing reads the cleared links', async () => {
    const state = TestBed.inject(GuestsState);
    await state.clearPartner('a');
    await state.setPartner('a', 'g');
    expect(state.get('a')?.partnerId).toBe('g');
    expect(state.get('g')?.partnerId).toBe('a');
  });

  it('deletes a guest after clearing the links that point at it', async () => {
    const state = TestBed.inject(GuestsState);
    await state.removeGuest('a');
    expect(queued()).toEqual([
      { docId: 'b', action: 'patch', fields: { partnerId: null } },
      { docId: 'c', action: 'patch', fields: { parentIds: ['b'] } },
      { docId: 'a', action: 'delete', fields: undefined },
    ]);
    expect(state.get('a')).toBeUndefined();
  });
});
