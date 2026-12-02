import { TestBed } from '@angular/core/testing';

import { GuestsState } from '@core/guests-state';
import { MutationQueue } from '@core/mutation-queue';

import { guestList, seedGuests } from '../helpers/guests';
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

  it('pairs with one op on the edited guest and shows both sides, former partners unpaired', async () => {
    const state = TestBed.inject(GuestsState);
    expect(await state.setPartner('a', 'd')).toEqual([]);
    expect(queued()).toEqual([
      { docId: 'a', action: 'patch', fields: { partnerId: 'd' } },
      // The new family goes to the box of its first member in one (Guest A's); the others already follow it.
      { docId: 'd', action: 'patch', fields: { groupId: 'f1' } },
    ]);
    expect(state.get('a')?.partnerId).toBe('d');
    expect(state.get('d')?.partnerId).toBe('a');
    expect(state.get('b')?.partnerId).toBeUndefined();
    expect(state.get('e')?.partnerId).toBeUndefined();
  });

  it('refuses a couple the rules do not allow, writing nothing', async () => {
    const state = TestBed.inject(GuestsState);
    expect(await state.setPartner('a', 'c')).toEqual([{ code: 'guest-partner-invalid' }]);
    expect(queued()).toEqual([]);
  });

  it('unpairs with null on the edited guest; the other side shows unpaired too', async () => {
    const state = TestBed.inject(GuestsState);
    await state.clearPartner('a');
    await state.clearPartner('g');
    expect(queued()).toEqual([{ docId: 'a', action: 'patch', fields: { partnerId: null } }]);
    expect(state.get('b')?.partnerId).toBeUndefined();
  });

  it('a pairing after an unpairing reads the cleared links', async () => {
    const state = TestBed.inject(GuestsState);
    await state.clearPartner('a');
    expect(await state.setPartner('a', 'g')).toEqual([]);
    expect(state.get('a')?.partnerId).toBe('g');
    expect(state.get('g')?.partnerId).toBe('a');
  });

  it('a delete is one op; the links to the deleted guest disappear on screen', async () => {
    const state = TestBed.inject(GuestsState);
    await state.remove('a');
    expect(queued()).toEqual([{ docId: 'a', action: 'delete', fields: undefined }]);
    expect(state.get('a')).toBeUndefined();
    expect(state.get('b')?.partnerId).toBeUndefined();
    expect(state.get('c')?.parentIds).toEqual(['b']);
  });

  it('an adult who becomes a child leaves the couple and stops being a parent', async () => {
    const state = TestBed.inject(GuestsState);
    await state.changeAgeGroup('a', 'child');
    expect(queued()).toEqual([
      { docId: 'c', action: 'patch', fields: { parentIds: ['b'] } },
      { docId: 'a', action: 'patch', fields: { ageGroup: 'child', partnerId: null } },
    ]);
    expect(state.get('b')?.partnerId).toBeUndefined();
  });

  it('a child who grows into an adult keeps the parents', async () => {
    await TestBed.inject(GuestsState).changeAgeGroup('c', 'adult');
    expect(queued()).toEqual([{ docId: 'c', action: 'patch', fields: { ageGroup: 'adult' } }]);
  });

  it('someone who joins the crew loses the parents', async () => {
    await TestBed.inject(GuestsState).changeAgeGroup('c', 'staff');
    expect(queued()).toEqual([{ docId: 'c', action: 'patch', fields: { ageGroup: 'staff', parentIds: [] } }]);
  });

  it('a change to the same age group writes nothing', async () => {
    await TestBed.inject(GuestsState).changeAgeGroup('c', 'child');
    expect(queued()).toEqual([]);
  });

  it('a family box applies to the whole family unit, one op per doc, skipping who is already there', async () => {
    const state = TestBed.inject(GuestsState);
    await state.setGroup('c', 'f2');
    expect(queued()).toEqual([
      { docId: 'a', action: 'patch', fields: { groupId: 'f2' } },
      { docId: 'b', action: 'patch', fields: { groupId: 'f2' } },
      { docId: 'c', action: 'patch', fields: { groupId: 'f2' } },
    ]);
  });

  it('leaving the box clears it on everyone who had it; someone in no box writes nothing', async () => {
    const state = TestBed.inject(GuestsState);
    await state.setGroup('g', null);
    await state.setGroup('a', null);
    expect(queued()).toEqual([
      { docId: 'a', action: 'patch', fields: { groupId: null } },
      { docId: 'b', action: 'patch', fields: { groupId: null } },
    ]);
  });

  it('aligns who points at another box to the box of the first member in one; a family in no box stays', async () => {
    await seedGuests(guestList().map(g => (g.id === 'e' ? { ...g, groupId: 'f1' } : g)));
    const state = TestBed.inject(GuestsState);
    await state.alignGroup('f');
    await state.alignGroup('g');
    expect(queued()).toEqual([{ docId: 'e', action: 'patch', fields: { groupId: 'f2' } }]);
  });

  it('the host mark goes on and off for both sides of a couple', async () => {
    const state = TestBed.inject(GuestsState);
    await state.setHost('a', true);
    expect(state.get('b')?.host).toBe(true);
    await state.setHost('b', false);
    expect(queued()).toEqual([
      { docId: 'a', action: 'patch', fields: { host: true } },
      // Unmarking from the partner's side: the waiting patch of the same field coalesces.
      { docId: 'b', action: 'patch', fields: { host: null } },
      { docId: 'a', action: 'patch', fields: { host: null } },
    ]);
  });

  it('pairing gives both the host mark', async () => {
    const state = TestBed.inject(GuestsState);
    await state.setHost('g', true);
    await state.clearPartner('e');
    await state.setPartner('e', 'g');
    expect(queued().slice(1)).toEqual([
      { docId: 'e', action: 'patch', fields: { partnerId: 'g' } },
      { docId: 'e', action: 'patch', fields: { host: true } },
    ]);
  });
});
